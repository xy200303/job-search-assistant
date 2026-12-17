package assistant

import (
	"encoding/json"
	"net/http"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	assistantcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	store  *database.Store
	svc    assistantcontract.Service
	access *middleware.Access
	cfg    *config.Config
}

func NewHandler(store *database.Store, svc assistantcontract.Service, access *middleware.Access, cfg *config.Config) *Handler {
	return &Handler{store: store, svc: svc, access: access, cfg: cfg}
}

func (h *Handler) ListChannels(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	type chRow struct {
		ID          string `gorm:"column:id"`
		ChannelType string `gorm:"column:channel_type"`
		Name        string `gorm:"column:name"`
		ExternalID  string `gorm:"column:external_id"`
		ScopeLabel  string `gorm:"column:scope_label"`
		Status      string `gorm:"column:status"`
		TodayPushed int    `gorm:"column:today_pushed"`
		Cipher      []byte `gorm:"column:config_ciphertext"`
	}
	var rows []chRow
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, channel_type, name, external_id, scope_label, status, today_pushed, config_ciphertext
		FROM assistant_channels
		WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?)
		ORDER BY created_at ASC
	`, tid, p.UserID).Scan(&rows).Error

	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		hasWebhook := false
		if h.cfg != nil && len(r.Cipher) > 0 {
			if plain, decErr := crypto.DecryptAESGCM(h.cfg.CryptoMasterKey, r.Cipher); decErr == nil {
				var sec channelSecret
				if json.Unmarshal(plain, &sec) == nil && strings.HasPrefix(sec.WebhookURL, "http") {
					hasWebhook = true
				}
			}
		}
		out = append(out, map[string]any{
			"id":           r.ID,
			"channel_type": r.ChannelType,
			"name":         r.Name,
			"external_id":  r.ExternalID,
			"scope_label":  r.ScopeLabel,
			"status":       r.Status,
			"today_pushed": r.TodayPushed,
			"has_webhook":  hasWebhook,
		})
	}
	response.OK(c, out)
}

// CreateChannel binds a real Enterprise WeChat Group Bot (`wecom`) or Webhook channel encrypted via AES-256-GCM.
func (h *Handler) CreateChannel(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)

	var req struct {
		ChannelType string `json:"channel_type"`
		Name        string `json:"name" binding:"required"`
		WebhookURL  string `json:"webhook_url" binding:"required"`
		ScopeLabel  string `json:"scope_label"`
		VerifyNow   bool   `json:"verify_now"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	cleanWebhook, err := validateWebhookURL(req.WebhookURL)
	if err != nil {
		response.Fail(c, err)
		return
	}
	chType := strings.TrimSpace(req.ChannelType)
	if chType == "" {
		chType = "wecom"
	}
	scope := strings.TrimSpace(req.ScopeLabel)
	if scope == "" {
		scope = "接收定时经营简报与 7×24h 主动事件研判推送"
	}

	if req.VerifyNow && h.svc != nil {
		if vErr := h.svc.SendWebhookMarkdown(c.Request.Context(), cleanWebhook, "求职智能助手 · 新通道接入成功", "通道绑定", "已成功绑定企微机器人通道「**"+strings.TrimSpace(req.Name)+"**」。"); vErr != nil {
			response.Fail(c, errs.New(http.StatusBadGateway, 50202, "err.assistant.webhook_failed", vErr.Error(), nil))
			return
		}
	}

	rawSec, _ := json.Marshal(channelSecret{WebhookURL: cleanWebhook})
	cipherBytes, err := crypto.EncryptAESGCM(h.cfg.CryptoMasterKey, rawSec)
	if err != nil {
		response.Fail(c, err)
		return
	}

	id := uuid.NewString()
	extMask := maskWebhookURL(cleanWebhook)
	initialPushed := 0
	if req.VerifyNow {
		initialPushed = 1
	}
	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO assistant_channels (
			id, tenant_id, user_id, channel_type, external_id, config_ciphertext,
			push_events_enabled, status, name, scope_label, today_pushed
		) VALUES (?, ?, ?, ?, ?, ?, TRUE, 'connected', ?, ?, ?)
	`, id, tid, p.UserID, chType, extMask, cipherBytes, strings.TrimSpace(req.Name), scope, initialPushed).Error; err != nil {
		response.Fail(c, err)
		return
	}

	response.OK(c, gin.H{
		"id":           id,
		"channel_type": chType,
		"name":         strings.TrimSpace(req.Name),
		"external_id":  extMask,
		"scope_label":  scope,
		"status":       "connected",
		"today_pushed": initialPushed,
		"has_webhook":  true,
	})
}

func (h *Handler) ToggleChannel(c *gin.Context) {
	chID := c.Param("id")
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM assistant_channels WHERE id = ?`, chID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Status string `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (req.Status != "connected" && req.Status != "paused") {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "invalid status", nil))
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE assistant_channels SET status = ? WHERE id = ?`, req.Status, chID).Error
	response.OK(c, gin.H{"status": req.Status})
}

func (h *Handler) TestChannel(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	chID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM assistant_channels WHERE id = ?`, chID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	if h.svc == nil {
		response.Fail(c, errs.New(http.StatusServiceUnavailable, 50301, "err.unavailable", "推送服务未就绪", nil))
		return
	}
	simulated, count, tErr := h.svc.TestChannel(c.Request.Context(), tid, chID)
	if tErr != nil {
		response.Fail(c, errs.New(http.StatusBadGateway, 50202, "err.assistant.webhook_failed", tErr.Error(), nil))
		return
	}
	response.OK(c, gin.H{
		"ok":           true,
		"simulated":    simulated,
		"today_pushed": count,
	})
}

func (h *Handler) DeleteChannel(c *gin.Context) {
	chID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM assistant_channels WHERE id = ?`, chID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`DELETE FROM assistant_channels WHERE id = ? AND tenant_id = ?`, chID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) GetPolicies(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	if h.svc == nil {
		response.OK(c, assistantcontract.PushPolicy{AlertPush: true, ReportPush: true, QuietHours: true})
		return
	}
	response.OK(c, h.svc.GetPushPolicy(c.Request.Context(), tid))
}

func (h *Handler) UpdatePolicies(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req assistantcontract.PushPolicy
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if h.svc != nil {
		if err := h.svc.SavePushPolicy(c.Request.Context(), tid, req); err != nil {
			response.Fail(c, err)
			return
		}
	}
	response.OK(c, req)
}
