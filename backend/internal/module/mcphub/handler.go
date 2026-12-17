package mcphub

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	mcpcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/mcphub/contract"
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
	svc    mcpcontract.Service
	access *middleware.Access
	cfg    *config.Config
}

func NewHandler(store *database.Store, svc mcpcontract.Service, access *middleware.Access, cfg *config.Config) *Handler {
	return &Handler{store: store, svc: svc, access: access, cfg: cfg}
}

func (h *Handler) ListWorkspaceConnectors(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)

	type cRow struct {
		ID              string `gorm:"column:id"`
		Code            string `gorm:"column:code"`
		Name            string `gorm:"column:name"`
		SourceType      string `gorm:"column:source_type"`
		TargetSystemURL string `gorm:"column:target_system_url"`
		UserAuthMode    string `gorm:"column:user_auth_mode"`
		AuthScopesRaw   string `gorm:"column:auth_scopes_raw"`
		DiscoveredRaw   string `gorm:"column:discovered_raw"`
		EndpointURL     string `gorm:"column:endpoint_url"`
		Transport       string `gorm:"column:transport"`
		HasMcp          bool   `gorm:"column:has_mcp"`
		HasEventStream  bool   `gorm:"column:has_event_stream"`
		EventActionMode string `gorm:"column:event_action_mode"`
		EventWindowSec  int    `gorm:"column:event_window_sec"`
		ToolsCount      int    `gorm:"column:tools_count"`
		AvgLatencyMs    int    `gorm:"column:avg_latency_ms"`
		IsBuiltin       bool   `gorm:"column:is_builtin"`
		Enabled         bool   `gorm:"column:enabled"`
	}
	var rows []cRow
	db := h.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`
		SELECT id::text AS id, code, name, source_type, target_system_url, user_auth_mode,
		       COALESCE(auth_scopes_json::text, '[]') AS auth_scopes_raw,
		       COALESCE(discovered_tools_json::text, '[]') AS discovered_raw,
		       endpoint_url, transport, has_mcp, has_event_stream, event_action_mode,
		       event_window_sec, tools_count, avg_latency_ms, is_builtin, enabled
		FROM mcp_servers
		WHERE tenant_id = ?
		ORDER BY is_builtin DESC, created_at ASC
	`, tid).Scan(&rows).Error

	type credRow struct {
		ConnectorCode string `gorm:"column:connector_code"`
		AuthMethod    string `gorm:"column:auth_method"`
		AccountMask   string `gorm:"column:account_mask"`
		SessionStatus string `gorm:"column:session_status"`
		BoundAt       string `gorm:"column:bound_at"`
	}
	var creds []credRow
	_ = db.Raw(`
		SELECT connector_code, auth_method, account_mask, session_status,
		       to_char(updated_at, 'YYYY-MM-DD HH24:MI') AS bound_at
		FROM user_connector_credentials
		WHERE tenant_id = ? AND user_id = ?
	`, tid, p.UserID).Scan(&creds).Error
	credMap := make(map[string]credRow, len(creds))
	for _, cr := range creds {
		credMap[cr.ConnectorCode] = cr
	}

	type polRow struct {
		ConnectorID string `gorm:"column:connector_id"`
		RoleCode    string `gorm:"column:role_code"`
		AccessMode  string `gorm:"column:access_mode"`
	}
	var pols []polRow
	_ = db.Raw(`
		SELECT rap.resource_id::text AS connector_id, r.code AS role_code, rap.access_mode
		FROM role_ai_policies rap
		JOIN sys_roles r ON r.id = rap.role_id
		WHERE rap.tenant_id = ? AND rap.resource_type = 'mcp'
	`, tid).Scan(&pols).Error
	polMap := make(map[string]map[string]string)
	for _, pr := range pols {
		if polMap[pr.ConnectorID] == nil {
			polMap[pr.ConnectorID] = make(map[string]string)
		}
		polMap[pr.ConnectorID][pr.RoleCode] = pr.AccessMode
	}

	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		var scopes []any
		_ = json.Unmarshal([]byte(r.AuthScopesRaw), &scopes)
		if scopes == nil {
			scopes = []any{}
		}
		var discoveredTools []mcpcontract.DiscoveredTool
		_ = json.Unmarshal([]byte(r.DiscoveredRaw), &discoveredTools)
		if discoveredTools == nil {
			discoveredTools = []mcpcontract.DiscoveredTool{}
		}
		var myCred any
		if cr, ok := credMap[r.Code]; ok {
			myCred = map[string]any{
				"method":       cr.AuthMethod,
				"account_mask": cr.AccountMask,
				"status":       cr.SessionStatus,
				"bound_at":     cr.BoundAt,
			}
		}
		rolePolicies := polMap[r.ID]
		if rolePolicies == nil {
			rolePolicies = map[string]string{}
		}
		out = append(out, map[string]any{
			"id":                r.ID,
			"code":              r.Code,
			"name":              r.Name,
			"source_type":       r.SourceType,
			"target_system_url": r.TargetSystemURL,
			"user_auth_mode":    r.UserAuthMode,
			"auth_scopes":       scopes,
			"discovered_tools":  discoveredTools,
			"my_credential":     myCred,
			"role_policies":     rolePolicies,
			"endpoint_url":      r.EndpointURL,
			"transport":         r.Transport,
			"has_mcp":           r.HasMcp,
			"has_event_stream":  r.HasEventStream,
			"event_action_mode": r.EventActionMode,
			"event_window_sec":  r.EventActionMode,
			"window_sec":        r.EventWindowSec,
			"tools_count":       r.ToolsCount,
			"avg_latency_ms":    r.AvgLatencyMs,
			"is_builtin":        r.IsBuiltin,
			"enabled":           r.Enabled,
		})
		out[len(out)-1]["event_window_sec"] = r.EventWindowSec
	}
	response.OK(c, out)
}

// BindPersonalCredential encrypts personal legacy account secrets with AES-256-GCM (plaintext never echoed).
func (h *Handler) BindPersonalCredential(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	connectorCode := strings.TrimSpace(c.Param("code"))
	if connectorCode == "" {
		connectorCode = strings.TrimSpace(c.Param("id"))
	}

	var req struct {
		Method  string `json:"method" binding:"required"` // password | sms_otp
		Account string `json:"account" binding:"required"`
		Secret  string `json:"secret" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if req.Method != "password" && req.Method != "sms_otp" {
		req.Method = "password"
	}

	cipherBytes, err := crypto.EncryptAESGCM(h.cfg.CryptoMasterKey, []byte(req.Account+":"+req.Secret))
	if err != nil {
		response.Fail(c, err)
		return
	}
	mask := maskAccount(req.Account)

	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO user_connector_credentials (id, tenant_id, user_id, connector_code, auth_method, account_mask, credential_ciphertext, session_status, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, 'valid', NOW())
		ON CONFLICT (tenant_id, user_id, connector_code) DO UPDATE
		SET auth_method = EXCLUDED.auth_method,
		    account_mask = EXCLUDED.account_mask,
		    credential_ciphertext = EXCLUDED.credential_ciphertext,
		    session_status = 'valid',
		    updated_at = NOW()
	`, uuid.NewString(), tid, p.UserID, connectorCode, req.Method, mask, cipherBytes).Error; err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{
		"method":       req.Method,
		"account_mask": mask,
		"status":       "valid",
		"bound_at":     time.Now().Format("2006-01-02 15:04"),
	})
}

func (h *Handler) UnbindPersonalCredential(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	connectorCode := strings.TrimSpace(c.Param("code"))
	if connectorCode == "" {
		connectorCode = strings.TrimSpace(c.Param("id"))
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`
		DELETE FROM user_connector_credentials WHERE tenant_id = ? AND user_id = ? AND connector_code = ?
	`, tid, p.UserID, connectorCode).Error
	response.OK(c, gin.H{"unbound": true})
}

func (h *Handler) ListEventRules(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	type ruleDTO struct {
		ID          string `json:"id" gorm:"column:id"`
		SourceCode  string `json:"source_code" gorm:"column:source_code"`
		Pattern     string `json:"pattern" gorm:"column:pattern"`
		MinSeverity string `json:"min_severity" gorm:"column:min_severity"`
		ActionMode  string `json:"action_mode" gorm:"column:action_mode"`
		WindowSec   int    `json:"window_sec" gorm:"column:window_sec"`
		Enabled     bool   `json:"enabled" gorm:"column:enabled"`
	}
	var list []ruleDTO
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, source_code, event_type_pattern AS pattern, min_severity,
		       action_mode, coalesce_window_sec AS window_sec, enabled
		FROM event_rules WHERE tenant_id = ? ORDER BY source_code ASC
	`, tid).Scan(&list).Error
	if list == nil {
		list = []ruleDTO{}
	}
	response.OK(c, list)
}

func (h *Handler) ListDesktopDevices(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	type devRow struct {
		ID            string `gorm:"column:id"`
		Name          string `gorm:"column:name"`
		OwnerName     string `gorm:"column:owner_name"`
		Fingerprint   string `gorm:"column:fingerprint"`
		Status        string `gorm:"column:status"`
		DirsRaw       string `gorm:"column:dirs_raw"`
		LastHeartbeat string `gorm:"column:last_heartbeat"`
	}
	var rows []devRow
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT d.id::text AS id, d.name, COALESCE(u.name, '-') AS owner_name,
		       d.machine_fingerprint AS fingerprint, d.online_status AS status,
		       COALESCE(d.authorized_dirs_json::text, '[]') AS dirs_raw,
		       COALESCE(to_char(d.last_heartbeat_at, 'YYYY-MM-DD HH24:MI:SS'), '-') AS last_heartbeat
		FROM desktop_devices d
		LEFT JOIN users u ON u.id = d.owner_user_id
		WHERE d.tenant_id = ?
		ORDER BY d.created_at ASC
	`, tid).Scan(&rows).Error

	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		var dirs []string
		_ = json.Unmarshal([]byte(r.DirsRaw), &dirs)
		if dirs == nil {
			dirs = []string{}
		}
		out = append(out, map[string]any{
			"id":              r.ID,
			"name":            r.Name,
			"owner":           r.OwnerName,
			"fingerprint":     r.Fingerprint,
			"status":          r.Status,
			"authorized_dirs": dirs,
			"last_heartbeat":  r.LastHeartbeat,
		})
	}
	response.OK(c, out)
}

func (h *Handler) RegisterConnector(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Code            string `json:"code" binding:"required"`
		Name            string `json:"name" binding:"required"`
		TargetSystemURL string `json:"target_system_url"`
		UserAuthMode    string `json:"user_auth_mode"`
		EndpointURL     string `json:"endpoint_url"`
		Transport       string `json:"transport"`
		HasMcp          bool   `json:"has_mcp"`
		HasEventStream  bool   `json:"has_event_stream"`
		EventWindowSec  int    `json:"event_window_sec"`
		AuthSecret      string `json:"auth_secret"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if req.UserAuthMode == "" {
		req.UserAuthMode = "password_or_sms"
	}
	if req.Transport == "" {
		req.Transport = "Streamable HTTP"
	}
	if req.EventWindowSec <= 0 {
		req.EventWindowSec = 60
	}
	var cipher []byte
	if req.AuthSecret != "" {
		cipher, _ = crypto.EncryptAESGCM(h.cfg.CryptoMasterKey, []byte(req.AuthSecret))
	}

	toolsCount := 0
	avgLatencyMs := 0
	discoveredJSON := "[]"
	var probeErr string
	cleanEndpoint := strings.TrimSpace(req.EndpointURL)
	if req.HasMcp && cleanEndpoint != "" && h.svc != nil {
		probeCtx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
		probeRes, pErr := h.svc.ProbeEndpoint(probeCtx, cleanEndpoint, req.AuthSecret)
		cancel()
		if pErr == nil && probeRes != nil {
			toolsCount = probeRes.ToolsCount
			avgLatencyMs = probeRes.LatencyMs
			for i := range probeRes.Tools {
				probeRes.Tools[i].ServerCode = strings.TrimSpace(req.Code)
				probeRes.Tools[i].ServerName = strings.TrimSpace(req.Name)
				probeRes.Tools[i].EndpointURL = cleanEndpoint
			}
			if raw, mErr := json.Marshal(probeRes.Tools); mErr == nil {
				discoveredJSON = string(raw)
			}
		} else if pErr != nil {
			probeErr = pErr.Error()
		}
	}

	id := uuid.NewString()
	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO mcp_servers (
			id, tenant_id, code, name, endpoint_url, transport, auth_ciphertext,
			source_type, target_system_url, user_auth_mode, has_mcp, has_event_stream,
			event_window_sec, tools_count, avg_latency_ms, discovered_tools_json, enabled
		) VALUES (
			?, ?, ?, ?, ?, ?, ?,
			'external', ?, ?, ?, ?,
			?, ?, ?, ?::jsonb, TRUE
		)
	`,
		id, tid, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), cleanEndpoint, req.Transport, cipher,
		strings.TrimSpace(req.TargetSystemURL), req.UserAuthMode, req.HasMcp, req.HasEventStream,
		req.EventWindowSec, toolsCount, avgLatencyMs, discoveredJSON,
	).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "连接器编码已存在", nil))
		return
	}

	// If event stream is enabled, also seed a default `event_rules` row if none exists
	if req.HasEventStream {
		_ = h.store.DB.WithContext(c.Request.Context()).Exec(`
			INSERT INTO event_rules (id, tenant_id, source_code, event_type_pattern, min_severity, action_mode, coalesce_window_sec, enabled)
			VALUES (?, ?, ?, '*', 'warning', 'agent_triage', ?, TRUE)
			ON CONFLICT DO NOTHING
		`, uuid.NewString(), tid, strings.TrimSpace(req.Code), req.EventWindowSec).Error
	}

	response.OK(c, gin.H{
		"id":             id,
		"tools_count":    toolsCount,
		"avg_latency_ms": avgLatencyMs,
		"probe_warning":  probeErr,
	})
}

func (h *Handler) ToggleConnector(c *gin.Context) {
	connID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM mcp_servers WHERE id = ?`, connID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE mcp_servers SET enabled = ? WHERE id = ?`, req.Enabled, connID).Error
	response.OK(c, gin.H{"id": connID, "enabled": req.Enabled})
}

func (h *Handler) ProbeConnector(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	connID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM mcp_servers WHERE id = ?`, connID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	if h.svc == nil {
		response.Fail(c, errs.New(http.StatusServiceUnavailable, 50301, "err.unavailable", "MCP 探测服务未就绪", nil))
		return
	}
	res, pErr := h.svc.ProbeConnector(c.Request.Context(), tid, connID)
	if pErr != nil {
		if res != nil {
			response.OK(c, res)
			return
		}
		response.Fail(c, errs.New(http.StatusBadGateway, 50201, "err.mcp.probe_failed", pErr.Error(), nil))
		return
	}
	response.OK(c, res)
}

func (h *Handler) DeleteConnector(c *gin.Context) {
	connID := strings.TrimSpace(c.Param("id"))
	var meta struct {
		TenantID  string `gorm:"column:tenant_id"`
		Code      string `gorm:"column:code"`
		IsBuiltin bool   `gorm:"column:is_builtin"`
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT tenant_id::text AS tenant_id, code, is_builtin FROM mcp_servers WHERE id = ?
	`, connID).Scan(&meta).Error
	if err := h.access.CheckRow(c, meta.TenantID); err != nil {
		response.Fail(c, err)
		return
	}
	if meta.IsBuiltin {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "系统内置能力模块不可删除，可通过开关停用", nil))
		return
	}
	db := h.store.DB.WithContext(c.Request.Context())
	_ = db.Exec(`DELETE FROM user_connector_credentials WHERE tenant_id = ? AND connector_code = ?`, meta.TenantID, meta.Code).Error
	_ = db.Exec(`DELETE FROM mcp_servers WHERE id = ? AND tenant_id = ?`, connID, meta.TenantID).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) UpdateDeviceDirs(c *gin.Context) {
	devID := c.Param("id")
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM desktop_devices WHERE id = ?`, devID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		AuthorizedDirs []string `json:"authorized_dirs"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	raw, _ := json.Marshal(req.AuthorizedDirs)
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE desktop_devices SET authorized_dirs_json = ?::jsonb WHERE id = ?`, string(raw), devID).Error
	response.OK(c, gin.H{"updated": true})
}

func maskAccount(acc string) string {
	s := strings.TrimSpace(acc)
	if len(s) >= 11 {
		return s[:3] + "****" + s[len(s)-4:]
	}
	if len(s) <= 3 {
		return s + "***"
	}
	return s[:2] + "***" + s[len(s)-1:]
}
