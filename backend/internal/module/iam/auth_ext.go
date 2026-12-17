package iam

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/jwt"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/opregistry"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

var phonePattern = regexp.MustCompile(`^1\d{10}$`)

type PublicAuthConfigDTO struct {
	MultiTenant        bool   `json:"multi_tenant"`
	RegisterEnabled    bool   `json:"register_enabled"`
	AllowCreateTenant  bool   `json:"allow_create_tenant"`
	SMSLoginEnabled    bool   `json:"sms_login_enabled"`
	WeChatEnabled      bool   `json:"wechat_login_enabled"`
	WeChatWebEnabled   bool   `json:"wechat_web_enabled"`
	WeChatAppEnabled   bool   `json:"wechat_app_enabled"`
	WeChatConfigured   bool   `json:"wechat_configured"`
	WeChatAppConfigured bool  `json:"wechat_app_configured"`
	WeChatAppID        string `json:"wechat_app_id"`
	WeChatRedirectURI  string `json:"wechat_redirect_uri"`
}

type AdminAuthSettingsDTO struct {
	RegisterEnabled      bool   `json:"register_enabled"`
	AllowCreateTenant    bool   `json:"allow_create_tenant"`
	SMSLoginEnabled      bool   `json:"sms_login_enabled"`
	SMSEnvConfigured     bool   `json:"sms_env_configured"`
	WeChatEnabled        bool   `json:"wechat_login_enabled"`
	WeChatConfigured     bool   `json:"wechat_configured"`
	WeChatAppIDMasked    string `json:"wechat_app_id_masked"`
	WeChatAppConfigured  bool   `json:"wechat_app_configured"`
	WeChatAppAppIDMasked string `json:"wechat_app_app_id_masked"`
	WeChatRedirectURI    string `json:"wechat_redirect_uri"`
}

type UpdateAdminAuthSettingsInput struct {
	RegisterEnabled   *bool `json:"register_enabled"`
	AllowCreateTenant *bool `json:"allow_create_tenant"`
	SMSLoginEnabled   *bool `json:"sms_login_enabled"`
	WeChatEnabled     *bool `json:"wechat_login_enabled"`
}

type RegisterRequest struct {
	Phone            string `json:"phone"`
	Name             string `json:"name"`
	Password         string `json:"password"`
	CompanyName      string `json:"company_name"`
	Channel          string `json:"channel"`
	WeChatBindTicket string `json:"wechat_bind_ticket"`
}

type WeChatQRCodeDTO struct {
	Enabled      bool   `json:"enabled"`
	Configured   bool   `json:"configured"`
	State        string `json:"state"`
	AppID        string `json:"app_id"`
	RedirectURI  string `json:"redirect_uri"`
	AuthorizeURL string `json:"authorize_url"`
}

type WeChatCallbackResult struct {
	Bound      bool         `json:"bound"`
	BindTicket string       `json:"bind_ticket,omitempty"`
	Nickname   string       `json:"nickname,omitempty"`
	Login      *LoginResult `json:"login,omitempty"`
}

type wechatBindPayload struct {
	OpenID   string `json:"open_id"`
	UnionID  string `json:"union_id"`
	Nickname string `json:"nickname"`
}

func (s *Service) readEffectiveSysConfigMap(ctx context.Context, tenantID string) map[string]string {
	out := map[string]string{
		"auth.register_enabled":             "true",
		"auth.register_allow_create_tenant": "true",
		"auth.sms_login_enabled":            "false",
		"auth.wechat_login_enabled":         "true",
		"auth.wechat_app_id":                "",
		"auth.wechat_redirect_uri":          "",
	}
	if s.store == nil || s.store.DB == nil {
		return out
	}
	type kv struct {
		Key string `gorm:"column:key"`
		Val string `gorm:"column:val"`
	}
	var rows []kv
	if tenantID != "" {
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT sc.key, COALESCE(tc.value_text, sc.value_text) AS val
			FROM sys_configs sc
			LEFT JOIN tenant_configs tc ON tc.key = sc.key AND tc.tenant_id::text = ?
			WHERE sc.key LIKE 'auth.%'
		`, tenantID).Scan(&rows).Error
	} else {
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT key, value_text AS val FROM sys_configs WHERE key LIKE 'auth.%'
		`).Scan(&rows).Error
	}
	for _, r := range rows {
		out[r.Key] = strings.TrimSpace(r.Val)
	}
	return out
}

func maskAppID(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if len(s) <= 8 {
		return s[:2] + "••••"
	}
	return s[:4] + "••••" + s[len(s)-4:]
}

func (s *Service) smsEnvReady() bool {
	if s.sms != nil {
		return s.sms.Enabled()
	}
	return s.cfg != nil &&
		s.cfg.SMS.Enabled &&
		s.cfg.SMS.SecretID != "" &&
		s.cfg.SMS.SecretKey != "" &&
		s.cfg.SMS.SdkAppID != "" &&
		s.cfg.SMS.SignName != "" &&
		s.cfg.SMS.TemplateID != ""
}

func (s *Service) GetPublicAuthConfig(ctx context.Context) *PublicAuthConfigDTO {
	kv := s.readEffectiveSysConfigMap(ctx, "")
	multi := s.cfg.DeploymentMode == config.ModeSaaS
	smsOn := strings.EqualFold(kv["auth.sms_login_enabled"], "true") && s.smsEnvReady()
	wechatToggle := strings.EqualFold(kv["auth.wechat_login_enabled"], "true")
	wechatWebOn := wechatToggle && s.cfg.WeChatWeb.Configured()
	wechatAppOn := wechatToggle && s.cfg.WeChatApp.Configured()

	return &PublicAuthConfigDTO{
		MultiTenant:         multi,
		RegisterEnabled:     strings.EqualFold(kv["auth.register_enabled"], "true"),
		AllowCreateTenant:   multi && strings.EqualFold(kv["auth.register_allow_create_tenant"], "true"),
		SMSLoginEnabled:     smsOn,
		WeChatEnabled:       wechatWebOn,
		WeChatWebEnabled:    wechatWebOn,
		WeChatAppEnabled:    wechatAppOn,
		WeChatConfigured:    s.cfg.WeChatWeb.Configured(),
		WeChatAppConfigured: s.cfg.WeChatApp.Configured(),
		WeChatAppID:         s.cfg.WeChatWeb.AppID,
		WeChatRedirectURI:   s.cfg.WeChatWeb.RedirectURI,
	}
}

func (s *Service) GetAdminAuthSettings(ctx context.Context, tenantID string) *AdminAuthSettingsDTO {
	kv := s.readEffectiveSysConfigMap(ctx, tenantID)

	return &AdminAuthSettingsDTO{
		RegisterEnabled:      strings.EqualFold(kv["auth.register_enabled"], "true"),
		AllowCreateTenant:    (s.cfg.DeploymentMode == config.ModeSaaS) && strings.EqualFold(kv["auth.register_allow_create_tenant"], "true"),
		SMSLoginEnabled:      strings.EqualFold(kv["auth.sms_login_enabled"], "true"),
		SMSEnvConfigured:     s.smsEnvReady(),
		WeChatEnabled:        strings.EqualFold(kv["auth.wechat_login_enabled"], "true"),
		WeChatConfigured:     s.cfg.WeChatWeb.Configured(),
		WeChatAppIDMasked:    maskAppID(s.cfg.WeChatWeb.AppID),
		WeChatAppConfigured:  s.cfg.WeChatApp.Configured(),
		WeChatAppAppIDMasked: maskAppID(s.cfg.WeChatApp.AppID),
		WeChatRedirectURI:    s.cfg.WeChatWeb.RedirectURI,
	}
}

func (s *Service) UpdateAdminAuthSettings(ctx context.Context, isSuperAdmin bool, tenantID, userID string, in UpdateAdminAuthSettingsInput) error {
	if s.store == nil || s.store.DB == nil {
		return errs.New(http.StatusServiceUnavailable, 50300, "err.internal", "database not ready", nil)
	}
	db := s.store.DB.WithContext(ctx)

	writeCfg := func(key, val string) {
		if isSuperAdmin {
			_ = db.Exec(`
				INSERT INTO sys_configs (key, config_group, value_text, value_type, allow_override, updated_at)
				VALUES (?, 'security', ?, 'bool', TRUE, NOW())
				ON CONFLICT (key) DO UPDATE SET value_text = EXCLUDED.value_text, updated_at = NOW()
			`, key, val).Error
			if tenantID != "" {
				_ = db.Exec(`DELETE FROM tenant_configs WHERE tenant_id = ? AND key = ?`, tenantID, key).Error
			}
		} else if tenantID != "" {
			_ = db.Exec(`
				INSERT INTO tenant_configs (tenant_id, key, value_text, updated_by, updated_at)
				VALUES (?, ?, ?, ?, NOW())
				ON CONFLICT (tenant_id, key) DO UPDATE SET value_text = EXCLUDED.value_text, updated_by = EXCLUDED.updated_by, updated_at = NOW()
			`, tenantID, key, val, userID).Error
		}
	}

	if in.RegisterEnabled != nil {
		writeCfg("auth.register_enabled", fmt.Sprintf("%t", *in.RegisterEnabled))
	}
	if in.AllowCreateTenant != nil && isSuperAdmin {
		writeCfg("auth.register_allow_create_tenant", fmt.Sprintf("%t", *in.AllowCreateTenant))
	}
	if in.SMSLoginEnabled != nil {
		writeCfg("auth.sms_login_enabled", fmt.Sprintf("%t", *in.SMSLoginEnabled))
	}
	if in.WeChatEnabled != nil {
		writeCfg("auth.wechat_login_enabled", fmt.Sprintf("%t", *in.WeChatEnabled))
	}
	return nil
}

func (s *Service) RegisterUser(ctx context.Context, req RegisterRequest) (*LoginResult, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, errs.New(http.StatusServiceUnavailable, 50300, "err.internal", "database not ready", nil)
	}
	pubCfg := s.GetPublicAuthConfig(ctx)
	if !pubCfg.RegisterEnabled {
		return nil, errs.New(http.StatusForbidden, 40320, "err.auth.register_disabled", "当前系统未开放自助注册，请联系管理员开通账号", nil)
	}

	phone := strings.TrimSpace(req.Phone)
	name := strings.TrimSpace(req.Name)
	companyName := strings.TrimSpace(req.CompanyName)
	if !phonePattern.MatchString(phone) {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入有效的 11 位手机号码", nil)
	}
	if name == "" {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入真实姓名", nil)
	}
	if len(req.Password) < 8 {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "登录密码长度不能少于 8 位", nil)
	}

	var existingID string
	_ = s.store.DB.WithContext(ctx).Raw(`SELECT id::text FROM users WHERE phone = ? LIMIT 1`, phone).Scan(&existingID).Error
	if existingID != "" {
		return nil, errs.New(http.StatusConflict, 40902, "err.auth.phone_exists", "该手机号已注册，请直接登录", nil)
	}

	var bindInfo wechatBindPayload
	if strings.TrimSpace(req.WeChatBindTicket) != "" {
		raw, err := s.sessions.PopEphemeral(ctx, "wechat_bind:"+strings.TrimSpace(req.WeChatBindTicket))
		if err == nil && raw != "" {
			_ = json.Unmarshal([]byte(raw), &bindInfo)
		}
	}

	pwdHash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	newUserID := uuid.NewString()
	err = s.store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var targetTenantID, targetOrgID, targetRoleID string

		if pubCfg.AllowCreateTenant && companyName != "" {
			targetTenantID = uuid.NewString()
			targetOrgID = uuid.NewString()
			targetRoleID = uuid.NewString()
			pmRoleID := uuid.NewString()
			tCode := "ten_" + strings.ReplaceAll(targetTenantID[:8], "-", "")

			if err := tx.Exec(`
				INSERT INTO tenants (id, code, name, status, plan_code, daily_automation_points_limit)
				VALUES (?, ?, ?, 'active', 'standard', 200.000000)
			`, targetTenantID, tCode, companyName).Error; err != nil {
				return err
			}
			if err := tx.Exec(`
				INSERT INTO org_units (id, tenant_id, parent_id, code, name, unit_type, sort_order)
				VALUES (?, ?, NULL, 'HQ', ?, 'group', 1)
			`, targetOrgID, targetTenantID, companyName).Error; err != nil {
				return err
			}
			if err := tx.Exec(`
				INSERT INTO tenant_wallets (tenant_id, balance_points, frozen_points, credit_limit_points, alert_threshold_points)
				VALUES (?, 0.000000, 0.000000, 0.000000, 50.000000)
			`, targetTenantID).Error; err != nil {
				return err
			}
			if err := tx.Exec(`
				INSERT INTO sys_roles (id, tenant_id, code, name, data_scope, level_rank, is_builtin, status)
				VALUES
					(?, ?, 'tenant_admin', '企业管理员', 'all', 2, TRUE, 'enabled'),
					(?, ?, 'project_manager', '求职者', 'self', 5, TRUE, 'enabled')
			`, targetRoleID, targetTenantID, pmRoleID, targetTenantID).Error; err != nil {
				return err
			}
			for _, op := range opregistry.Default.List() {
				if op.Scope != "platform_admin" {
					_ = tx.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES (?, ?) ON CONFLICT DO NOTHING`, targetRoleID, op.PermCode).Error
				}
				if op.Scope == "workspace" {
					_ = tx.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES (?, ?) ON CONFLICT DO NOTHING`, pmRoleID, op.PermCode).Error
				}
			}
			_ = tx.Exec(`
				INSERT INTO mcp_servers (id, tenant_id, code, name, endpoint_url, transport, auth_ciphertext, source_type, target_system_url, user_auth_mode, auth_scopes_json, has_mcp, has_event_stream, event_action_mode, event_window_sec, tools_count, avg_latency_ms, is_builtin, enabled)
				VALUES (?, ?, 'builtin-career', '求职助手工具', 'builtin://internal/module/career', 'Cloud Built-in', NULL, 'builtin', 'builtin://career', 'none', '[]', TRUE, FALSE, 'notify_only', 60, 4, 18, TRUE, TRUE)
				ON CONFLICT (tenant_id, code) DO NOTHING
			`, uuid.NewString(), targetTenantID).Error
		} else {
			defaultCode := s.cfg.DefaultTenantCode
			if defaultCode == "" {
				defaultCode = "default"
			}
			_ = tx.Raw(`SELECT id::text FROM tenants WHERE code = ? ORDER BY created_at ASC LIMIT 1`, defaultCode).Scan(&targetTenantID).Error
			if targetTenantID == "" {
				_ = tx.Raw(`SELECT id::text FROM tenants ORDER BY created_at ASC LIMIT 1`).Scan(&targetTenantID).Error
			}
			if targetTenantID == "" {
				return errs.New(http.StatusInternalServerError, 50010, "err.internal", "默认企业空间未初始化", nil)
			}
			_ = tx.Raw(`SELECT id::text FROM org_units WHERE tenant_id = ? ORDER BY sort_order ASC, created_at ASC LIMIT 1`, targetTenantID).Scan(&targetOrgID).Error
			_ = tx.Raw(`SELECT id::text FROM sys_roles WHERE tenant_id = ? AND code = 'project_manager' LIMIT 1`, targetTenantID).Scan(&targetRoleID).Error
		}

		if err := tx.Exec(`
			INSERT INTO users (id, tenant_id, phone, name, password_hash, primary_org_id, org_unit_ids, locale, status, wechat_open_id, wechat_union_id)
			VALUES (?, ?, ?, ?, ?, NULLIF(?, '')::uuid, CASE WHEN ? <> '' THEN ARRAY[?::uuid] ELSE '{}'::uuid[] END, 'zh-CN', 'active', NULLIF(?, ''), NULLIF(?, ''))
		`, newUserID, targetTenantID, phone, name, string(pwdHash), targetOrgID, targetOrgID, targetOrgID, bindInfo.OpenID, bindInfo.UnionID).Error; err != nil {
			return err
		}
		if targetRoleID != "" {
			if err := tx.Exec(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, newUserID, targetRoleID).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	return s.issueSessionForUserID(ctx, newUserID, req.Channel)
}

func (s *Service) BuildWeChatQRCode(ctx context.Context, fallbackRedirectURI string) (*WeChatQRCodeDTO, error) {
	pub := s.GetPublicAuthConfig(ctx)
	if !pub.WeChatEnabled {
		return nil, errs.New(http.StatusForbidden, 40321, "err.auth.wechat_disabled", "微信扫码登录未开启", nil)
	}
	redirectURI := pub.WeChatRedirectURI
	if redirectURI == "" {
		redirectURI = strings.TrimSpace(fallbackRedirectURI)
	}
	if !pub.WeChatConfigured || pub.WeChatAppID == "" {
		return &WeChatQRCodeDTO{
			Enabled:     true,
			Configured:  false,
			AppID:       pub.WeChatAppID,
			RedirectURI: redirectURI,
		}, nil
	}

	state := "wcs_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:20]
	if err := s.sessions.SetEphemeral(ctx, "wechat_oauth_state:"+state, "1", 5*time.Minute); err != nil {
		return nil, err
	}

	authURL := fmt.Sprintf(
		"https://open.weixin.qq.com/connect/qrconnect?appid=%s&redirect_uri=%s&response_type=code&scope=snsapi_login&state=%s#wechat_redirect",
		url.QueryEscape(pub.WeChatAppID),
		url.QueryEscape(redirectURI),
		url.QueryEscape(state),
	)
	return &WeChatQRCodeDTO{
		Enabled:      true,
		Configured:   true,
		State:        state,
		AppID:        pub.WeChatAppID,
		RedirectURI:  redirectURI,
		AuthorizeURL: authURL,
	}, nil
}

func (s *Service) HandleWeChatCallback(ctx context.Context, code, state, channel, loginType string) (*WeChatCallbackResult, error) {
	code = strings.TrimSpace(code)
	state = strings.TrimSpace(state)
	lt := strings.ToLower(strings.TrimSpace(loginType))
	if lt == "" {
		if strings.EqualFold(strings.TrimSpace(channel), "app") {
			lt = "app"
		} else {
			lt = "web"
		}
	}
	if code == "" {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "缺少微信授权参数 code", nil)
	}

	pub := s.GetPublicAuthConfig(ctx)
	var appID, appSecret string
	if lt == "app" {
		if !pub.WeChatAppEnabled || !s.cfg.WeChatApp.Configured() {
			return nil, errs.New(http.StatusBadRequest, 40029, "err.auth.wechat_unconfigured", "未在环境变量中配置 WECHAT_APP_APP_ID 与 WECHAT_APP_APP_SECRET", nil)
		}
		appID = s.cfg.WeChatApp.AppID
		appSecret = s.cfg.WeChatApp.AppSecret
	} else {
		if state == "" {
			return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "缺少微信授权参数 state", nil)
		}
		if _, err := s.sessions.PopEphemeral(ctx, "wechat_oauth_state:"+state); err != nil {
			return nil, errs.New(http.StatusBadRequest, 40028, "err.auth.wechat_state", "微信扫码会话已过期，请刷新二维码重试", nil)
		}
		if !pub.WeChatWebEnabled || !s.cfg.WeChatWeb.Configured() {
			return nil, errs.New(http.StatusBadRequest, 40029, "err.auth.wechat_unconfigured", "未在环境变量中配置 WECHAT_WEB_APP_ID 与 WECHAT_WEB_APP_SECRET", nil)
		}
		appID = s.cfg.WeChatWeb.AppID
		appSecret = s.cfg.WeChatWeb.AppSecret
	}

	tokenURL := fmt.Sprintf(
		"https://api.weixin.qq.com/sns/oauth2/access_token?appid=%s&secret=%s&code=%s&grant_type=authorization_code",
		url.QueryEscape(appID),
		url.QueryEscape(appSecret),
		url.QueryEscape(code),
	)
	httpClient := &http.Client{Timeout: 10 * time.Second}
	resp, err := httpClient.Get(tokenURL)
	if err != nil {
		return nil, errs.New(http.StatusBadGateway, 50210, "err.auth.wechat_upstream", "请求微信开放平台失败", nil)
	}
	defer resp.Body.Close()

	rawBody, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
	var wxTok struct {
		AccessToken string `json:"access_token"`
		OpenID      string `json:"openid"`
		UnionID     string `json:"unionid"`
		ErrCode     int    `json:"errcode"`
		ErrMsg      string `json:"errmsg"`
	}
	_ = json.Unmarshal(rawBody, &wxTok)
	if wxTok.ErrCode != 0 || wxTok.OpenID == "" {
		return nil, errs.New(http.StatusBadGateway, 50211, "err.auth.wechat_code", fmt.Sprintf("微信授权校验失败 (%d): %s", wxTok.ErrCode, wxTok.ErrMsg), nil)
	}

	var matchedUserID string
	if wxTok.UnionID != "" {
		_ = s.store.DB.WithContext(ctx).Raw(`SELECT id::text FROM users WHERE wechat_union_id = ? AND status = 'active' LIMIT 1`, wxTok.UnionID).Scan(&matchedUserID).Error
	}
	if matchedUserID == "" {
		_ = s.store.DB.WithContext(ctx).Raw(`SELECT id::text FROM users WHERE wechat_open_id = ? AND status = 'active' LIMIT 1`, wxTok.OpenID).Scan(&matchedUserID).Error
	}
	if matchedUserID != "" {
		loginRes, lErr := s.issueSessionForUserID(ctx, matchedUserID, channel)
		if lErr != nil {
			return nil, lErr
		}
		return &WeChatCallbackResult{Bound: true, Login: loginRes}, nil
	}

	// Fetch optional nickname for friendly binding prompt
	nickname := ""
	if wxTok.AccessToken != "" {
		infoURL := fmt.Sprintf(
			"https://api.weixin.qq.com/sns/userinfo?access_token=%s&openid=%s&lang=zh_CN",
			url.QueryEscape(wxTok.AccessToken),
			url.QueryEscape(wxTok.OpenID),
		)
		if infoResp, iErr := httpClient.Get(infoURL); iErr == nil {
			b, _ := io.ReadAll(io.LimitReader(infoResp.Body, 4096))
			_ = infoResp.Body.Close()
			var info struct {
				Nickname string `json:"nickname"`
			}
			_ = json.Unmarshal(b, &info)
			nickname = strings.TrimSpace(info.Nickname)
		}
	}

	ticket := "wbt_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:24]
	payloadBytes, _ := json.Marshal(wechatBindPayload{
		OpenID:   wxTok.OpenID,
		UnionID:  wxTok.UnionID,
		Nickname: nickname,
	})
	_ = s.sessions.SetEphemeral(ctx, "wechat_bind:"+ticket, string(payloadBytes), 10*time.Minute)

	return &WeChatCallbackResult{
		Bound:      false,
		BindTicket: ticket,
		Nickname:   nickname,
	}, nil
}

func (s *Service) BindWeChatExistingUser(ctx context.Context, ticket, phone, password, channel string) (*LoginResult, error) {
	raw, err := s.sessions.PopEphemeral(ctx, "wechat_bind:"+strings.TrimSpace(ticket))
	if err != nil || raw == "" {
		return nil, errs.New(http.StatusBadRequest, 40030, "err.auth.wechat_ticket_expired", "微信绑定凭证已过期，请重新扫码", nil)
	}
	var bindInfo wechatBindPayload
	if err := json.Unmarshal([]byte(raw), &bindInfo); err != nil || bindInfo.OpenID == "" {
		return nil, errs.New(http.StatusBadRequest, 40030, "err.auth.wechat_ticket_expired", "微信绑定凭证无效", nil)
	}

	res, err := s.LoginByPassword(ctx, phone, password, channel)
	if err != nil {
		return nil, err
	}
	_ = s.store.DB.WithContext(ctx).Exec(`
		UPDATE users SET wechat_open_id = ?, wechat_union_id = COALESCE(NULLIF(?, ''), wechat_union_id)
		WHERE id = ?
	`, bindInfo.OpenID, bindInfo.UnionID, res.User.ID).Error

	return res, nil
}

func (s *Service) issueSessionForUserID(ctx context.Context, userID, channel string) (*LoginResult, error) {
	if channel == "" {
		channel = "web"
	}
	boot, _, err := s.GetBootContext(ctx, userID, "")
	if err != nil {
		return nil, err
	}
	roleIDs, _, isSuper, minRank, perms, err := s.loadUserRBAC(ctx, userID)
	if err != nil {
		return nil, err
	}

	jti := uuid.NewString()
	now := time.Now()
	sessPayload := redisstore.SessionPayload{
		UserID:       boot.User.ID,
		TenantID:     boot.Tenant.ID,
		TenantCode:   boot.Tenant.Code,
		Channel:      channel,
		Name:         boot.User.Name,
		Locale:       boot.User.Locale,
		IsSuperAdmin: isSuper,
		LevelRank:    minRank,
		RoleIDs:      roleIDs,
		Permissions:  perms,
	}
	if err := s.sessions.SaveSession(ctx, channel, boot.User.ID, jti, sessPayload, SessionTTL); err != nil {
		return nil, err
	}
	token, err := jwt.Sign(s.cfg.JWTSecret, jwt.Claims{
		UserID:     boot.User.ID,
		TenantID:   boot.Tenant.ID,
		TenantCode: boot.Tenant.Code,
		Channel:    channel,
		JTI:        jti,
		IssuedAt:   now.Unix(),
		ExpiresAt:  now.Add(SessionTTL).Unix(),
	})
	if err != nil {
		return nil, err
	}
	boot.AccessToken = token
	boot.ExpiresIn = int(SessionTTL.Seconds())
	return boot, nil
}

// SendLoginSMSCode enforces 60s anti-spam cooldown, verifies registered active phone,
// generates a 6-digit crypto-random OTP in Redis (`5m`), and dispatches via Tencent Cloud SMS.
func (s *Service) SendLoginSMSCode(ctx context.Context, rawPhone string) (int, error) {
	phone := strings.TrimSpace(rawPhone)
	if !phonePattern.MatchString(phone) {
		return 0, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入有效的 11 位手机号码", nil)
	}
	pub := s.GetPublicAuthConfig(ctx)
	if !pub.SMSLoginEnabled || s.sms == nil || !s.sms.Enabled() {
		return 0, errs.New(http.StatusBadRequest, 40010, "err.auth.sms_disabled", "短信验证码登录未开放", nil)
	}
	if cooling, _ := s.sessions.ExistsEphemeral(ctx, sms.SendRedisKey(phone)); cooling {
		return 0, errs.New(http.StatusTooManyRequests, 42901, "err.auth.sms_cooldown", "验证码发送过于频繁，请 60 秒后重试", nil)
	}

	if s.store != nil && s.store.DB != nil {
		type uMeta struct {
			ID           string `gorm:"column:id"`
			UserStatus   string `gorm:"column:user_status"`
			TenantCode   string `gorm:"column:tenant_code"`
			TenantStatus string `gorm:"column:tenant_status"`
		}
		var um uMeta
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT u.id::text AS id, u.status AS user_status, t.code AS tenant_code, t.status AS tenant_status
			FROM users u JOIN tenants t ON t.id = u.tenant_id
			WHERE u.phone = ? LIMIT 1
		`, phone).Scan(&um).Error
		if um.ID == "" {
			return 0, errs.New(http.StatusNotFound, 40410, "err.auth.user_not_found", "该手机号尚未开通企业账号", nil)
		}
		if um.UserStatus != "active" || um.TenantStatus != "active" {
			return 0, errs.New(http.StatusForbidden, 40310, "err.auth.account_disabled", "账号或所属企业已停用", nil)
		}
		if s.cfg.DeploymentMode == config.ModeStandalone && um.TenantCode != s.cfg.DefaultTenantCode {
			return 0, errs.ErrTenantMismatch
		}
	}

	code, err := sms.GenerateSecureCode()
	if err != nil {
		return 0, errs.New(http.StatusInternalServerError, 50010, "err.internal", "验证码生成失败", nil)
	}
	if err := s.sms.SendCode(phone, code, int(sms.CodeTTL.Minutes())); err != nil {
		return 0, errs.New(http.StatusBadGateway, 50212, "err.auth.sms_upstream", "短信网关发送失败："+err.Error(), nil)
	}

	_ = s.sessions.SetEphemeral(ctx, sms.CodeRedisKey(phone), code, sms.CodeTTL)
	_ = s.sessions.SetEphemeral(ctx, sms.SendRedisKey(phone), "1", sms.SendCooldown)
	_ = s.sessions.DelEphemeral(ctx, sms.AttemptRedisKey(phone))
	return int(sms.SendCooldown.Seconds()), nil
}

// LoginBySMS verifies a 6-digit single-use OTP with max-5 brute-force lockout and issues a real session.
func (s *Service) LoginBySMS(ctx context.Context, rawPhone, rawCode, channel string) (*LoginResult, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, errs.New(http.StatusServiceUnavailable, 50300, "err.internal", "database not ready", nil)
	}
	phone := strings.TrimSpace(rawPhone)
	code := strings.TrimSpace(rawCode)
	if !phonePattern.MatchString(phone) || len(code) != sms.CodeDigits {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入正确的手机号与 6 位短信验证码", nil)
	}
	pub := s.GetPublicAuthConfig(ctx)
	if !pub.SMSLoginEnabled || s.sms == nil || !s.sms.Enabled() {
		return nil, errs.New(http.StatusBadRequest, 40010, "err.auth.sms_disabled", "短信验证码登录未开放", nil)
	}

	attempts, _ := s.sessions.IncrEphemeral(ctx, sms.AttemptRedisKey(phone), sms.CodeTTL)
	if attempts > sms.MaxVerifyAttempt {
		_ = s.sessions.DelEphemeral(ctx, sms.CodeRedisKey(phone))
		return nil, errs.New(http.StatusTooManyRequests, 42902, "err.auth.sms_locked", "验证码错误次数过多，请重新获取", nil)
	}

	expected, err := s.sessions.GetEphemeral(ctx, sms.CodeRedisKey(phone))
	if err != nil || expected == "" || subtle.ConstantTimeCompare([]byte(expected), []byte(code)) != 1 {
		return nil, errs.New(http.StatusUnauthorized, 40102, "err.auth.sms_invalid_code", "短信验证码错误或已过期", nil)
	}
	_ = s.sessions.DelEphemeral(ctx, sms.CodeRedisKey(phone), sms.AttemptRedisKey(phone))

	type uMeta struct {
		ID           string `gorm:"column:id"`
		UserStatus   string `gorm:"column:user_status"`
		TenantCode   string `gorm:"column:tenant_code"`
		TenantStatus string `gorm:"column:tenant_status"`
	}
	var um uMeta
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT u.id::text AS id, u.status AS user_status, t.code AS tenant_code, t.status AS tenant_status
		FROM users u JOIN tenants t ON t.id = u.tenant_id
		WHERE u.phone = ? LIMIT 1
	`, phone).Scan(&um).Error
	if um.ID == "" {
		return nil, errs.New(http.StatusNotFound, 40410, "err.auth.user_not_found", "该手机号尚未开通企业账号", nil)
	}
	if um.UserStatus != "active" || um.TenantStatus != "active" {
		return nil, errs.New(http.StatusForbidden, 40310, "err.auth.account_disabled", "账号或所属企业已停用", nil)
	}
	if s.cfg.DeploymentMode == config.ModeStandalone && um.TenantCode != s.cfg.DefaultTenantCode {
		return nil, errs.ErrTenantMismatch
	}

	return s.issueSessionForUserID(ctx, um.ID, channel)
}
