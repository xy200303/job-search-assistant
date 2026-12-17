package assistant

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	assistantcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
)

type channelSecret struct {
	WebhookURL string `json:"webhook_url"`
}

type Service struct {
	store      *database.Store
	cfg        *config.Config
	httpClient *http.Client
	startOnce  sync.Once
}

var _ assistantcontract.Service = (*Service)(nil)

func NewService(store *database.Store, cfg *config.Config) *Service {
	return &Service{
		store:      store,
		cfg:        cfg,
		httpClient: &http.Client{Timeout: 12 * time.Second},
	}
}

func validateWebhookURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", errs.New(http.StatusBadRequest, 40001, "err.param", "请输入合法的企微群机器人或自定义 Webhook 地址（http/https）", nil)
	}
	return u.String(), nil
}

func maskWebhookURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "webhook://***"
	}
	key := u.Query().Get("key")
	if len(key) >= 8 {
		return u.Host + " · key=" + key[:4] + "***" + key[len(key)-4:]
	}
	p := u.Path
	if len(p) > 16 {
		p = p[:10] + "***" + p[len(p)-4:]
	}
	return u.Host + p
}

func (s *Service) decryptWebhookURL(cipherBytes []byte) string {
	if len(cipherBytes) == 0 || s.cfg == nil {
		return ""
	}
	plain, err := crypto.DecryptAESGCM(s.cfg.CryptoMasterKey, cipherBytes)
	if err != nil {
		return ""
	}
	var sec channelSecret
	if json.Unmarshal(plain, &sec) == nil && strings.HasPrefix(sec.WebhookURL, "http") {
		return strings.TrimSpace(sec.WebhookURL)
	}
	raw := strings.TrimSpace(string(plain))
	if strings.HasPrefix(raw, "http://") || strings.HasPrefix(raw, "https://") {
		return raw
	}
	return ""
}

// SendWebhookMarkdown posts a Markdown card compatible with Enterprise WeChat (`qyapi.weixin.qq.com`) and generic bots.
func (s *Service) SendWebhookMarkdown(ctx context.Context, webhookURL, title, tag, markdownBody string) error {
	cleanURL, err := validateWebhookURL(webhookURL)
	if err != nil {
		return err
	}
	if tag == "" {
		tag = "求职助手通知"
	}
	content := fmt.Sprintf("### %s\n> **%s** · %s\n\n%s",
		strings.TrimSpace(title),
		strings.TrimSpace(tag),
		time.Now().Format("2006-01-02 15:04"),
		truncateRunes(strings.TrimSpace(markdownBody), 1800),
	)
	payload, _ := json.Marshal(map[string]any{
		"msgtype": "markdown",
		"markdown": map[string]any{
			"content": content,
			"title":   strings.TrimSpace(title),
			"text":    content,
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cleanURL, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("推送至企微 Webhook 失败: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if resp.StatusCode >= 400 {
		return fmt.Errorf("Webhook 返回 HTTP %d: %s", resp.StatusCode, truncateRunes(strings.TrimSpace(string(body)), 180))
	}
	var wxResp struct {
		ErrCode *int   `json:"errcode"`
		ErrMsg  string `json:"errmsg"`
	}
	if json.Unmarshal(body, &wxResp) == nil && wxResp.ErrCode != nil && *wxResp.ErrCode != 0 {
		return fmt.Errorf("企微机器人返回错误 (%d): %s", *wxResp.ErrCode, wxResp.ErrMsg)
	}
	return nil
}

// Notify pushes a Markdown digest/alert to all connected channels of a tenant (matching user or tenant-wide),
// honoring tenant push policies (`alert_push`, `report_push`, and `quiet_hours` 22:00-07:30 deferral for non-critical messages).
func (s *Service) Notify(ctx context.Context, in assistantcontract.NotifyInput) (int, error) {
	if s.store == nil || s.store.DB == nil || in.TenantID == "" {
		return 0, nil
	}

	pol := s.GetPushPolicy(ctx, in.TenantID)
	cat := strings.TrimSpace(in.Category)
	if cat == "" {
		if strings.Contains(in.Tag, "定时") || strings.Contains(in.Tag, "简报") {
			cat = "report"
		} else if strings.Contains(in.Tag, "告警") || strings.Contains(in.Tag, "事件") {
			cat = "alert"
		}
	}
	if cat == "alert" && !pol.AlertPush {
		return 0, nil
	}
	if cat == "report" && !pol.ReportPush {
		return 0, nil
	}
	if pol.QuietHours && in.Severity != "critical" && s.isWithinQuietHours(ctx, in.TenantID, time.Now()) {
		_ = s.store.DB.WithContext(ctx).Exec(`
			INSERT INTO assistant_deferred_pushes (id, tenant_id, user_id, title, tag, markdown_body)
			VALUES (?, ?, NULLIF(?, '')::uuid, ?, ?, ?)
		`, uuid.NewString(), in.TenantID, strings.TrimSpace(in.UserID), strings.TrimSpace(in.Title), strings.TrimSpace(in.Tag), strings.TrimSpace(in.MarkdownBody)).Error
		return 0, nil
	}

	return s.deliverImmediate(ctx, in)
}

func (s *Service) deliverImmediate(ctx context.Context, in assistantcontract.NotifyInput) (int, error) {
	type chRow struct {
		ID         string `gorm:"column:id"`
		Cipher     []byte `gorm:"column:config_ciphertext"`
		TodayCount int    `gorm:"column:today_pushed"`
	}
	var rows []chRow
	db := s.store.DB.WithContext(ctx)
	if strings.TrimSpace(in.UserID) != "" {
		_ = db.Raw(`
			SELECT id::text AS id, config_ciphertext, today_pushed
			FROM assistant_channels
			WHERE tenant_id = ? AND status = 'connected' AND push_events_enabled = TRUE
			  AND (user_id IS NULL OR user_id = ?)
		`, in.TenantID, in.UserID).Scan(&rows).Error
	} else {
		_ = db.Raw(`
			SELECT id::text AS id, config_ciphertext, today_pushed
			FROM assistant_channels
			WHERE tenant_id = ? AND status = 'connected' AND push_events_enabled = TRUE
		`, in.TenantID).Scan(&rows).Error
	}

	pushed := 0
	var lastErr error
	for _, r := range rows {
		wh := s.decryptWebhookURL(r.Cipher)
		if wh != "" {
			if err := s.SendWebhookMarkdown(ctx, wh, in.Title, in.Tag, in.MarkdownBody); err != nil {
				lastErr = err
				continue
			}
		}
		pushed++
		_ = db.Exec(`UPDATE assistant_channels SET today_pushed = today_pushed + 1 WHERE id = ? AND tenant_id = ?`, r.ID, in.TenantID).Error
	}
	return pushed, lastErr
}

func (s *Service) GetPushPolicy(ctx context.Context, tenantID string) assistantcontract.PushPolicy {
	pol := assistantcontract.PushPolicy{
		AlertPush:  true,
		ReportPush: true,
		QuietHours: true,
	}
	if s.store == nil || s.store.DB == nil || tenantID == "" {
		return pol
	}
	type row struct {
		Found      int  `gorm:"column:found"`
		AlertPush  bool `gorm:"column:alert_push"`
		ReportPush bool `gorm:"column:report_push"`
		QuietHours bool `gorm:"column:quiet_hours"`
	}
	var r row
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT 1 AS found, alert_push, report_push, quiet_hours
		FROM assistant_push_policies
		WHERE tenant_id = ?
	`, tenantID).Scan(&r).Error
	if r.Found == 1 {
		pol.AlertPush = r.AlertPush
		pol.ReportPush = r.ReportPush
		pol.QuietHours = r.QuietHours
	}
	return pol
}

func (s *Service) SavePushPolicy(ctx context.Context, tenantID string, pol assistantcontract.PushPolicy) error {
	if s.store == nil || s.store.DB == nil || tenantID == "" {
		return nil
	}
	err := s.store.DB.WithContext(ctx).Exec(`
		INSERT INTO assistant_push_policies (tenant_id, alert_push, report_push, quiet_hours, updated_at)
		VALUES (?, ?, ?, ?, NOW())
		ON CONFLICT (tenant_id) DO UPDATE
		SET alert_push = EXCLUDED.alert_push,
		    report_push = EXCLUDED.report_push,
		    quiet_hours = EXCLUDED.quiet_hours,
		    updated_at = NOW()
	`, tenantID, pol.AlertPush, pol.ReportPush, pol.QuietHours).Error
	if err == nil && !pol.QuietHours {
		s.FlushDeferredPushes(ctx)
	}
	return err
}

func (s *Service) isWithinQuietHours(ctx context.Context, tenantID string, now time.Time) bool {
	rangeText := "22:00-07:30"
	if s.store != nil && s.store.DB != nil {
		var val string
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT COALESCE(tc.value_text, sc.value_text)
			FROM sys_configs sc
			LEFT JOIN tenant_configs tc ON tc.key = sc.key AND tc.tenant_id = ?
			WHERE sc.key = 'event.quiet_hours_range'
		`, tenantID).Scan(&val).Error
		if strings.TrimSpace(val) != "" {
			rangeText = strings.TrimSpace(val)
		}
	}
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err == nil {
		now = now.In(loc)
	}
	parts := strings.Split(rangeText, "-")
	if len(parts) != 2 {
		return false
	}
	startMin, ok1 := parseHHMM(parts[0])
	endMin, ok2 := parseHHMM(parts[1])
	if !ok1 || !ok2 {
		return false
	}
	curMin := now.Hour()*60 + now.Minute()
	if startMin <= endMin {
		return curMin >= startMin && curMin < endMin
	}
	return curMin >= startMin || curMin < endMin
}

func parseHHMM(raw string) (int, bool) {
	hm := strings.Split(strings.TrimSpace(raw), ":")
	if len(hm) != 2 {
		return 0, false
	}
	h, e1 := strconv.Atoi(hm[0])
	m, e2 := strconv.Atoi(hm[1])
	if e1 != nil || e2 != nil || h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, false
	}
	return h*60 + m, true
}

// Start launches a 5-minute background sweep that merges & delivers deferred quiet-hour notifications once quiet hours end.
func (s *Service) Start(ctx context.Context) {
	if s == nil || s.store == nil || s.store.DB == nil {
		return
	}
	s.startOnce.Do(func() {
		async.Go(ctx, "assistant.deferredFlushLoop", func(loopCtx context.Context) {
			ticker := time.NewTicker(5 * time.Minute)
			defer ticker.Stop()
			for {
				select {
				case <-loopCtx.Done():
					return
				case <-ticker.C:
					s.FlushDeferredPushes(loopCtx)
				}
			}
		})
	})
}

func (s *Service) FlushDeferredPushes(ctx context.Context) {
	if s.store == nil || s.store.DB == nil {
		return
	}
	var tenantIDs []string
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT DISTINCT tenant_id::text FROM assistant_deferred_pushes WHERE delivered_at IS NULL
	`).Scan(&tenantIDs).Error

	now := time.Now()
	for _, tid := range tenantIDs {
		pol := s.GetPushPolicy(ctx, tid)
		if pol.QuietHours && s.isWithinQuietHours(ctx, tid, now) {
			continue
		}
		type defRow struct {
			ID    string `gorm:"column:id"`
			Title string `gorm:"column:title"`
			Body  string `gorm:"column:markdown_body"`
		}
		var items []defRow
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT id::text AS id, title, markdown_body
			FROM assistant_deferred_pushes
			WHERE tenant_id = ? AND delivered_at IS NULL
			ORDER BY created_at ASC LIMIT 20
		`, tid).Scan(&items).Error
		if len(items) == 0 {
			continue
		}
		var sb strings.Builder
		ids := make([]string, 0, len(items))
		for i, it := range items {
			ids = append(ids, it.ID)
			fmt.Fprintf(&sb, "**%d. %s**\n%s\n\n", i+1, it.Title, truncateRunes(it.Body, 220))
		}
		_, _ = s.deliverImmediate(ctx, assistantcontract.NotifyInput{
			TenantID:     tid,
			Title:        fmt.Sprintf("夜间免打扰早报汇总（共 %d 条）", len(items)),
			Tag:          "早报合并推送",
			MarkdownBody: sb.String(),
		})
		_ = s.store.DB.WithContext(ctx).Exec(`
			UPDATE assistant_deferred_pushes SET delivered_at = NOW() WHERE id IN ?
		`, ids).Error
	}
}

// TestChannel sends a live verification card to a specific channel and increments `today_pushed`.
func (s *Service) TestChannel(ctx context.Context, tenantID, channelID string) (bool, int, error) {
	if s.store == nil || s.store.DB == nil {
		return false, 0, fmt.Errorf("database unavailable")
	}
	type chRow struct {
		ID          string `gorm:"column:id"`
		Name        string `gorm:"column:name"`
		Cipher      []byte `gorm:"column:config_ciphertext"`
		TodayPushed int    `gorm:"column:today_pushed"`
	}
	var row chRow
	db := s.store.DB.WithContext(ctx)
	_ = db.Raw(`
		SELECT id::text AS id, name, config_ciphertext, today_pushed
		FROM assistant_channels
		WHERE id = ? AND tenant_id = ?
		LIMIT 1
	`, channelID, tenantID).Scan(&row).Error
	if row.ID == "" {
		return false, 0, errs.New(http.StatusNotFound, 40401, "err.not_found", "助理通道不存在", nil)
	}

	wh := s.decryptWebhookURL(row.Cipher)
	simulated := wh == ""
	if !simulated {
		msg := fmt.Sprintf("通道「**%s**」连通性验证成功！\n- 定时经营简报与 7×24h 主动事件研判摘要将自动推送至本群。", row.Name)
		if err := s.SendWebhookMarkdown(ctx, wh, "求职智能助手 · 通道连通测试", "通道验证", msg); err != nil {
			return false, row.TodayPushed, err
		}
	}

	var updatedCount int
	_ = db.Raw(`
		UPDATE assistant_channels
		SET today_pushed = today_pushed + 1
		WHERE id = ? AND tenant_id = ?
		RETURNING today_pushed
	`, row.ID, tenantID).Scan(&updatedCount).Error
	if updatedCount == 0 {
		updatedCount = row.TodayPushed + 1
	}
	return simulated, updatedCount, nil
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return string(r[:maxLen]) + "…"
}
