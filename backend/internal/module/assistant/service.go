package assistant

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	assistantcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
)

type channelSecret struct {
	WebhookURL string `json:"webhook_url"`
}

type Service struct {
	store      *database.Store
	cfg        *config.Config
	httpClient *http.Client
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
		tag = "物业中枢通知"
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

// Notify pushes a Markdown digest/alert to all connected channels of a tenant (matching user or tenant-wide).
func (s *Service) Notify(ctx context.Context, in assistantcontract.NotifyInput) (int, error) {
	if s.store == nil || s.store.DB == nil || in.TenantID == "" {
		return 0, nil
	}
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
		if err := s.SendWebhookMarkdown(ctx, wh, "物业智能体 · 通道连通测试", "通道验证", msg); err != nil {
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
