package eventhub

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	assistantcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant/contract"
	billingcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/billing/contract"
	eventcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/eventhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/metrics"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Service implements the 5-layer proactive event anti-storm guard + 7x24 AI triage & WeChat notification:
// 1. HMAC-SHA256 verification  2. ±300s anti-replay  3. Idempotency-Key dedup
// 4. 60s coalescing window     5. Daily budget circuit breaker -> notify_only
type Service struct {
	store         *database.Store
	cfg           *config.Config
	billing       billingcontract.Service
	runner        agentcontract.AutomationRunner
	assistant     assistantcontract.Service
	mu            sync.Mutex
	dedupSeen     map[string]time.Time
	coalesceUntil map[string]time.Time
	nowFn         func() time.Time
}

var _ eventcontract.Service = (*Service)(nil)

func NewService(store *database.Store, cfg *config.Config, bill billingcontract.Service) *Service {
	return &Service{
		store:         store,
		cfg:           cfg,
		billing:       bill,
		dedupSeen:     make(map[string]time.Time),
		coalesceUntil: make(map[string]time.Time),
		nowFn:         time.Now,
	}
}

func (s *Service) WithAutomation(runner agentcontract.AutomationRunner, asst assistantcontract.Service) *Service {
	s.runner = runner
	s.assistant = asst
	return s
}

func (s *Service) VerifyAndIngestRaw(
	ctx context.Context,
	timestampHeader string,
	signatureHeader string,
	idempotencyHeader string,
	rawBody []byte,
	secretOverride []byte,
) (*eventcontract.IngestResult, error) {
	tsUnix, err := strconv.ParseInt(strings.TrimSpace(timestampHeader), 10, 64)
	if err != nil {
		return nil, errs.ErrInvalidSignature
	}

	var env sse.HubProactiveEventEnvelope
	if err := json.Unmarshal(rawBody, &env); err != nil || env.TenantID == "" || env.Source == "" {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "invalid event envelope", nil)
	}
	if idempotencyHeader != "" && env.IdempotencyKey == "" {
		env.IdempotencyKey = strings.TrimSpace(idempotencyHeader)
	}
	if env.IdempotencyKey == "" {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "missing idempotency_key", nil)
	}

	secret := secretOverride
	if len(secret) == 0 {
		secret = s.resolveSourceSecret(ctx, env.TenantID, env.Source)
	}
	now := s.nowFn()
	if !crypto.VerifyWebhookSignature(secret, tsUnix, rawBody, strings.TrimSpace(signatureHeader), now) {
		return nil, errs.ErrInvalidSignature
	}

	return s.Ingest(ctx, env)
}

func (s *Service) Ingest(ctx context.Context, env sse.HubProactiveEventEnvelope) (*eventcontract.IngestResult, error) {
	now := s.nowFn()
	eventID := env.EventID
	if _, err := uuid.Parse(eventID); err != nil {
		eventID = uuid.NewString()
	}

	windowSec, actionMode := s.resolveRule(ctx, env.TenantID, env.Source, env.Type)

	s.mu.Lock()
	dedupKey := env.TenantID + "|" + env.Source + "|" + env.IdempotencyKey
	if exp, dup := s.dedupSeen[dedupKey]; dup && now.Before(exp) {
		s.mu.Unlock()
		return &eventcontract.IngestResult{
			EventID:    eventID,
			Status:     "duplicate_ignored",
			ActionMode: actionMode,
		}, nil
	}
	s.dedupSeen[dedupKey] = now.Add(24 * time.Hour)

	coalKey := env.TenantID + "|" + env.Source + "|" + env.Type + "|" + env.Subject.EntityID
	coalesced := false
	if until, active := s.coalesceUntil[coalKey]; active && now.Before(until) {
		coalesced = true
	} else {
		s.coalesceUntil[coalKey] = now.Add(time.Duration(windowSec) * time.Second)
	}
	s.mu.Unlock()

	if coalesced {
		metrics.Default.IncEventCoalesced()
		s.persistEventLog(ctx, eventID, env, "coalesced", now)
		return &eventcontract.IngestResult{
			EventID:    eventID,
			Status:     "coalesced",
			ActionMode: actionMode,
		}, nil
	}

	status := "accepted"
	metrics.Default.IncEventIngested()
	if s.billing != nil && (actionMode == "agent_triage" || actionMode == "auto_workflow") {
		within, bErr := s.billing.CheckDailyAutomationBudget(ctx, env.TenantID)
		if bErr == nil && !within {
			actionMode = "notify_only"
			status = "degraded_notify_only"
			metrics.Default.IncEventCircuitBroken()
		}
	}

	if status == "accepted" && (actionMode == "agent_triage" || actionMode == "auto_workflow") && s.runner != nil {
		status = "triaging"
	}

	s.persistEventLog(ctx, eventID, env, status, now)

	// Dispatch non-blocking AI triage or WeChat notification in background when wired to DB/Agent
	if s.store != nil && s.store.DB != nil {
		if status == "triaging" && s.runner != nil {
			evCopy := env
			eid := eventID
			async.Go(context.WithoutCancel(ctx), "eventhub.triage", func(bgCtx context.Context) {
				s.executeEventTriage(bgCtx, eid, evCopy)
			})
		} else if actionMode == "notify_only" && s.assistant != nil {
			evCopy := env
			async.Go(context.WithoutCancel(ctx), "eventhub.notifyOnly", func(bgCtx context.Context) {
				title := "主动事件提醒 · " + strings.TrimSpace(evCopy.Summary)
				body := fmt.Sprintf("- **事件来源**：`%s`\n- **事件类型**：`%s`（级别：%s）\n- **关联对象**：%s\n- **摘要**：%s",
					evCopy.Source, evCopy.Type, evCopy.Severity, evCopy.Subject.EntityName, evCopy.Summary)
				_, _ = s.assistant.Notify(bgCtx, assistantcontract.NotifyInput{
					TenantID:     evCopy.TenantID,
					Title:        title,
					Tag:          "主动事件通知",
					Category:     "alert",
					Severity:     evCopy.Severity,
					MarkdownBody: body,
				})
			})
		}
	}

	return &eventcontract.IngestResult{
		EventID:    eventID,
		Status:     status,
		ActionMode: actionMode,
	}, nil
}

func (s *Service) executeEventTriage(ctx context.Context, eventID string, env sse.HubProactiveEventEnvelope) {
	payloadBytes, _ := json.MarshalIndent(env.Payload, "", "  ")
	entityLabel := strings.TrimSpace(env.Subject.EntityName)
	if entityLabel == "" {
		entityLabel = strings.TrimSpace(env.Subject.EntityID)
	}
	title := "[告警研判] " + strings.TrimSpace(env.Summary)
	if entityLabel != "" && !strings.Contains(title, entityLabel) {
		title = "[告警研判] " + entityLabel + " · " + strings.TrimSpace(env.Summary)
	}

	prompt := fmt.Sprintf(
		"系统收到一条外部业务系统的 7×24h 主动异常事件推送，请立即给出简明研判结论、可能原因分析与项目现场处置建议（无需调用 assistant_ask_user 追问）：\n\n"+
			"- **事件来源**：`%s`\n"+
			"- **事件类型**：`%s`\n"+
			"- **告警级别**：`%s`\n"+
			"- **关联对象**：%s (`%s`)\n"+
			"- **事件摘要**：%s\n"+
			"- **载荷明细**：\n```json\n%s\n```",
		env.Source, env.Type, env.Severity, entityLabel, env.Subject.EntityID, env.Summary, string(payloadBytes),
	)

	res, err := s.runner.RunAutomatedTurn(ctx, agentcontract.AutomatedTurnInput{
		TraceID:       env.TraceID,
		TenantID:      env.TenantID,
		SourceKind:    "event",
		Title:         title,
		Prompt:        prompt,
		SaveToDossier: false,
	})
	db := s.store.DB.WithContext(context.WithoutCancel(ctx))
	if err != nil || res == nil {
		_ = db.Exec(`
			UPDATE event_logs SET status = 'triage_failed'
			WHERE tenant_id = ? AND id = ?
		`, env.TenantID, eventID).Error
		return
	}

	newStatus := "triaged"
	if res.Status == "failed" {
		newStatus = "triage_failed"
	}
	_ = db.Exec(`
		UPDATE event_logs
		SET status = ?, triage_session_id = NULLIF(?, '')::uuid
		WHERE tenant_id = ? AND id = ?
	`, newStatus, res.SessionID, env.TenantID, eventID).Error

	if newStatus == "triaged" && s.assistant != nil && strings.TrimSpace(res.ReplyText) != "" {
		_, _ = s.assistant.Notify(ctx, assistantcontract.NotifyInput{
			TenantID:     env.TenantID,
			Title:        title,
			Tag:          "AI 主动告警研判",
			Category:     "alert",
			Severity:     env.Severity,
			MarkdownBody: res.ReplyText,
		})
	}
}

func (s *Service) resolveSourceSecret(ctx context.Context, tenantID, sourceCode string) []byte {
	if s.store != nil && s.store.DB != nil {
		var cipherBytes []byte
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT hmac_secret_ciphertext FROM event_sources
			WHERE tenant_id = ? AND code = ? AND enabled = TRUE LIMIT 1
		`, tenantID, sourceCode).Scan(&cipherBytes).Error
		if len(cipherBytes) > 0 {
			if plain, err := crypto.DecryptAESGCM(s.cfg.CryptoMasterKey, cipherBytes); err == nil && len(plain) > 0 {
				return plain
			}
		}
	}
	return []byte("dev-webhook-secret-" + sourceCode)
}

func (s *Service) resolveRule(ctx context.Context, tenantID, sourceCode, eventType string) (int, string) {
	windowSec := 60
	actionMode := "agent_triage"
	if s.store != nil && s.store.DB != nil {
		type rRow struct {
			ActionMode string `gorm:"column:action_mode"`
			WindowSec  int    `gorm:"column:coalesce_window_sec"`
		}
		var rr rRow
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT action_mode, coalesce_window_sec FROM event_rules
			WHERE tenant_id = ? AND source_code = ? AND (event_type_pattern = ? OR event_type_pattern = '*') AND enabled = TRUE
			LIMIT 1
		`, tenantID, sourceCode, eventType).Scan(&rr).Error
		if rr.ActionMode != "" {
			actionMode = rr.ActionMode
		}
		if rr.WindowSec > 0 {
			windowSec = rr.WindowSec
		}
	}
	return windowSec, actionMode
}

func (s *Service) persistEventLog(ctx context.Context, id string, env sse.HubProactiveEventEnvelope, status string, now time.Time) {
	if s.store == nil || s.store.DB == nil {
		return
	}
	subj, _ := json.Marshal(env.Subject)
	payload, _ := json.Marshal(env.Payload)
	occ := now
	if parsed, err := time.Parse(time.RFC3339, env.OccurredAt); err == nil {
		occ = parsed
	}
	uid := id
	if _, err := uuid.Parse(uid); err != nil {
		uid = uuid.NewString()
	}
	_ = s.store.DB.WithContext(ctx).Exec(`
		INSERT INTO event_logs (id, tenant_id, source_code, idempotency_key, event_type, severity, subject_json, summary, payload_json, status, occurred_at)
		VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?, ?)
		ON CONFLICT DO NOTHING
	`, uid, env.TenantID, env.Source, env.IdempotencyKey, env.Type, env.Severity, string(subj), env.Summary, string(payload), status, occ).Error
}

type Handler struct {
	svc    *Service
	access *middleware.Access
}

func NewHandler(svc *Service, access *middleware.Access) *Handler {
	return &Handler{svc: svc, access: access}
}

func (h *Handler) IngestWebhook(c *gin.Context) {
	raw, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "read body failed", nil))
		return
	}
	ts := c.GetHeader("X-Hub-Timestamp")
	sig := c.GetHeader("X-Hub-Signature")
	idem := c.GetHeader("Idempotency-Key")

	res, err := h.svc.VerifyAndIngestRaw(c.Request.Context(), ts, sig, idem, raw, nil)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

// ListInbox returns recent proactive alerts & AI triage links for the workspace top-right bell inbox.
func (h *Handler) ListInbox(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	if h.svc == nil || h.svc.store == nil || h.svc.store.DB == nil {
		response.OK(c, []any{})
		return
	}
	type inboxRow struct {
		ID              string    `gorm:"column:id"`
		SourceCode      string    `gorm:"column:source_code"`
		EventType       string    `gorm:"column:event_type"`
		Severity        string    `gorm:"column:severity"`
		SubjectRaw      string    `gorm:"column:subject_raw"`
		Summary         string    `gorm:"column:summary"`
		Status          string    `gorm:"column:status"`
		TriageSessionID *string   `gorm:"column:triage_session_id"`
		OccurredAt      time.Time `gorm:"column:occurred_at"`
	}
	var rows []inboxRow
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, source_code, event_type, severity,
		       COALESCE(subject_json::text, '{}') AS subject_raw,
		       summary, status, triage_session_id::text AS triage_session_id, occurred_at
		FROM event_logs
		WHERE tenant_id = ?
		ORDER BY occurred_at DESC
		LIMIT 25
	`, tid).Scan(&rows).Error

	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		var subj sse.EventSubject
		_ = json.Unmarshal([]byte(r.SubjectRaw), &subj)
		out = append(out, map[string]any{
			"id":                r.ID,
			"source_code":       r.SourceCode,
			"event_type":        r.EventType,
			"severity":          r.Severity,
			"entity_name":       subj.EntityName,
			"summary":           r.Summary,
			"status":            r.Status,
			"triage_session_id": r.TriageSessionID,
			"occurred_at":       r.OccurredAt.Format("01-02 15:04:05"),
		})
	}
	response.OK(c, out)
}

// SimulateEvent triggers a real end-to-end proactive event through the 5-layer guard + AI triage pipeline.
func (h *Handler) SimulateEvent(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		SourceCode string         `json:"source_code"`
		EventType  string         `json:"event_type"`
		Severity   string         `json:"severity"`
		EntityID   string         `json:"entity_id"`
		EntityName string         `json:"entity_name"`
		Summary    string         `json:"summary"`
		Payload    map[string]any `json:"payload"`
	}
	_ = c.ShouldBindJSON(&req)
	if strings.TrimSpace(req.SourceCode) == "" {
		req.SourceCode = "epinxing-connector"
	}
	if strings.TrimSpace(req.EventType) == "" {
		req.EventType = "property.fee.arrears_alert"
	}
	if strings.TrimSpace(req.Severity) == "" {
		req.Severity = "warning"
	}
	if strings.TrimSpace(req.EntityID) == "" {
		req.EntityID = "PRJ_" + uuid.NewString()[:6]
	}
	if strings.TrimSpace(req.EntityName) == "" {
		req.EntityName = "戎安华府一期"
	}
	if strings.TrimSpace(req.Summary) == "" {
		req.Summary = "求职工作台事件投递测试"
	}
	if req.Payload == nil {
		req.Payload = map[string]any{
			"current_collect_rate": "78.4%",
			"prev_month_rate":      "85.2%",
			"overdue_households":   43,
			"top_arrears_zone":     "临街底商 B 区",
		}
	}

	now := time.Now()
	res, ingestErr := h.svc.Ingest(c.Request.Context(), sse.HubProactiveEventEnvelope{
		SpecVersion:    "1.0",
		EventID:        uuid.NewString(),
		TraceID:        "trc_sim_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:10],
		IdempotencyKey: "sim_" + uuid.NewString(),
		Source:         strings.TrimSpace(req.SourceCode),
		Type:           strings.TrimSpace(req.EventType),
		OccurredAt:     now.Format(time.RFC3339),
		TenantID:       tid,
		Severity:       strings.TrimSpace(req.Severity),
		Subject: sse.EventSubject{
			EntityType: "project",
			EntityID:   strings.TrimSpace(req.EntityID),
			EntityName: strings.TrimSpace(req.EntityName),
		},
		Summary: strings.TrimSpace(req.Summary),
		Payload: req.Payload,
	})
	if ingestErr != nil {
		response.Fail(c, ingestErr)
		return
	}
	response.OK(c, res)
}

func (h *Handler) ListEventLogs(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	var total int64
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`SELECT COUNT(1) FROM event_logs WHERE tenant_id = ?`, tid).Scan(&total).Error

	type logDTO struct {
		ID              string    `json:"id" gorm:"column:id"`
		SourceCode      string    `json:"source_code" gorm:"column:source_code"`
		EventType       string    `json:"event_type" gorm:"column:event_type"`
		Severity        string    `json:"severity" gorm:"column:severity"`
		Summary         string    `json:"summary" gorm:"column:summary"`
		Status          string    `json:"status" gorm:"column:status"`
		TriageSessionID *string   `json:"triage_session_id,omitempty" gorm:"column:triage_session_id"`
		OccurredAt      time.Time `json:"-" gorm:"column:occurred_at"`
		Occurred        string    `json:"occurred_at" gorm:"-"`
	}
	var list []logDTO
	_ = db.Raw(`
		SELECT id::text AS id, source_code, event_type, severity, summary, status,
		       triage_session_id::text AS triage_session_id, occurred_at
		FROM event_logs WHERE tenant_id = ?
		ORDER BY occurred_at DESC LIMIT ? OFFSET ?
	`, tid, q.PageSize, q.Offset()).Scan(&list).Error
	if list == nil {
		list = []logDTO{}
	}
	for i := range list {
		list[i].Occurred = list[i].OccurredAt.Format("2006-01-02 15:04:05")
	}
	response.OK(c, response.PageOf(q, list, total))
}
