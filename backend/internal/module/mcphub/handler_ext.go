package mcphub

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func (h *Handler) UpdateConnector(c *gin.Context) {
	connID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())

	var meta struct {
		TenantID  string `gorm:"column:tenant_id"`
		Code      string `gorm:"column:code"`
		IsBuiltin bool   `gorm:"column:is_builtin"`
	}
	_ = db.Raw(`SELECT tenant_id::text AS tenant_id, code, is_builtin FROM mcp_servers WHERE id = ?`, connID).Scan(&meta).Error
	if err := h.access.CheckRow(c, meta.TenantID); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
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
		req.UserAuthMode = "none"
	}
	if req.Transport == "" {
		req.Transport = "Streamable HTTP"
	}
	if req.EventWindowSec <= 0 {
		req.EventWindowSec = 60
	}

	cleanEndpoint := strings.TrimSpace(req.EndpointURL)
	_ = db.Exec(`
		UPDATE mcp_servers
		SET name = ?, target_system_url = ?, user_auth_mode = ?,
		    endpoint_url = CASE WHEN ? <> '' THEN ? ELSE endpoint_url END,
		    transport = ?, has_mcp = ?, has_event_stream = ?, event_window_sec = ?
		WHERE id = ? AND tenant_id = ?
	`,
		strings.TrimSpace(req.Name),
		strings.TrimSpace(req.TargetSystemURL),
		req.UserAuthMode,
		cleanEndpoint, cleanEndpoint,
		req.Transport,
		req.HasMcp,
		req.HasEventStream,
		req.EventWindowSec,
		connID,
		meta.TenantID,
	).Error

	if strings.TrimSpace(req.AuthSecret) != "" && h.cfg != nil {
		if cipher, encErr := crypto.EncryptAESGCM(h.cfg.CryptoMasterKey, []byte(strings.TrimSpace(req.AuthSecret))); encErr == nil {
			_ = db.Exec(`UPDATE mcp_servers SET auth_ciphertext = ? WHERE id = ?`, cipher, connID).Error
		}
	}

	var probeWarn string
	if !meta.IsBuiltin && req.HasMcp && cleanEndpoint != "" && h.svc != nil {
		probeCtx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
		_, pErr := h.svc.ProbeConnector(probeCtx, meta.TenantID, connID)
		cancel()
		if pErr != nil {
			probeWarn = pErr.Error()
		}
	}

	response.OK(c, gin.H{"updated": true, "probe_warning": probeWarn})
}

func (h *Handler) UpdateConnectorRolePolicies(c *gin.Context) {
	connID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())

	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM mcp_servers WHERE id = ?`, connID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
		RolePolicies map[string]string `json:"role_policies" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}

	type roleLookup struct {
		ID   string `gorm:"column:id"`
		Code string `gorm:"column:code"`
	}
	var roles []roleLookup
	_ = db.Raw(`
		SELECT id::text AS id, code FROM sys_roles
		WHERE tenant_id = ? OR tenant_id IS NULL
	`, rowTenant).Scan(&roles).Error

	codeToID := make(map[string]string, len(roles)*2)
	for _, rl := range roles {
		codeToID[rl.Code] = rl.ID
		codeToID[rl.ID] = rl.ID
	}

	for key, rawMode := range req.RolePolicies {
		roleID := codeToID[strings.TrimSpace(key)]
		if roleID == "" {
			continue
		}
		mode := strings.TrimSpace(rawMode)
		if mode != "allow" && mode != "read_only" && mode != "deny" {
			mode = "read_only"
		}
		_ = db.Exec(`
			INSERT INTO role_ai_policies (id, tenant_id, role_id, resource_type, resource_id, access_mode)
			VALUES (?, ?, ?::uuid, 'mcp', ?::uuid, ?)
			ON CONFLICT (role_id, resource_type, resource_id) DO UPDATE
			SET access_mode = EXCLUDED.access_mode
		`, uuid.NewString(), rowTenant, roleID, connID, mode).Error
	}

	response.OK(c, gin.H{"saved": true})
}

// ---- Event Stream Routing Rules CRUD ----

func (h *Handler) CreateEventRule(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		SourceCode  string `json:"source_code" binding:"required"`
		Pattern     string `json:"pattern" binding:"required"`
		MinSeverity string `json:"min_severity"`
		ActionMode  string `json:"action_mode" binding:"required"`
		WindowSec   int    `json:"window_sec"`
		Enabled     *bool  `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	sev := strings.TrimSpace(req.MinSeverity)
	if sev != "critical" && sev != "warning" && sev != "info" {
		sev = "warning"
	}
	mode := strings.TrimSpace(req.ActionMode)
	if mode != "agent_triage" && mode != "auto_workflow" && mode != "notify_only" && mode != "drop" {
		mode = "agent_triage"
	}
	win := req.WindowSec
	if win < 5 {
		win = 60
	}
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	id := uuid.NewString()
	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO event_rules (id, tenant_id, source_code, event_type_pattern, min_severity, action_mode, coalesce_window_sec, enabled)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, id, tid, strings.TrimSpace(req.SourceCode), strings.TrimSpace(req.Pattern), sev, mode, win, enabled).Error; err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": id})
}

func (h *Handler) UpdateEventRule(c *gin.Context) {
	ruleID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())

	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM event_rules WHERE id = ?`, ruleID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
		SourceCode  *string `json:"source_code"`
		Pattern     *string `json:"pattern"`
		MinSeverity *string `json:"min_severity"`
		ActionMode  *string `json:"action_mode"`
		WindowSec   *int    `json:"window_sec"`
		Enabled     *bool   `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if req.SourceCode != nil && strings.TrimSpace(*req.SourceCode) != "" {
		_ = db.Exec(`UPDATE event_rules SET source_code = ? WHERE id = ?`, strings.TrimSpace(*req.SourceCode), ruleID).Error
	}
	if req.Pattern != nil && strings.TrimSpace(*req.Pattern) != "" {
		_ = db.Exec(`UPDATE event_rules SET event_type_pattern = ? WHERE id = ?`, strings.TrimSpace(*req.Pattern), ruleID).Error
	}
	if req.MinSeverity != nil && strings.TrimSpace(*req.MinSeverity) != "" {
		_ = db.Exec(`UPDATE event_rules SET min_severity = ? WHERE id = ?`, strings.TrimSpace(*req.MinSeverity), ruleID).Error
	}
	if req.ActionMode != nil && strings.TrimSpace(*req.ActionMode) != "" {
		_ = db.Exec(`UPDATE event_rules SET action_mode = ? WHERE id = ?`, strings.TrimSpace(*req.ActionMode), ruleID).Error
	}
	if req.WindowSec != nil && *req.WindowSec >= 5 {
		_ = db.Exec(`UPDATE event_rules SET coalesce_window_sec = ? WHERE id = ?`, *req.WindowSec, ruleID).Error
	}
	if req.Enabled != nil {
		_ = db.Exec(`UPDATE event_rules SET enabled = ? WHERE id = ?`, *req.Enabled, ruleID).Error
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteEventRule(c *gin.Context) {
	ruleID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM event_rules WHERE id = ?`, ruleID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = db.Exec(`DELETE FROM event_rules WHERE id = ? AND tenant_id = ?`, ruleID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}

// ---- Desktop Terminal Devices Admin CRUD ----

func (h *Handler) RegisterDesktopDevice(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Name           string   `json:"name" binding:"required"`
		OwnerUserID    string   `json:"owner_user_id"`
		OwnerKeyword   string   `json:"owner"`
		Fingerprint    string   `json:"fingerprint" binding:"required"`
		AuthorizedDirs []string `json:"authorized_dirs"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	db := h.store.DB.WithContext(c.Request.Context())
	ownerID := strings.TrimSpace(req.OwnerUserID)
	if ownerID == "" && strings.TrimSpace(req.OwnerKeyword) != "" {
		_ = db.Raw(`
			SELECT id::text FROM users
			WHERE tenant_id = ? AND (name = ? OR phone = ?)
			LIMIT 1
		`, tid, strings.TrimSpace(req.OwnerKeyword), strings.TrimSpace(req.OwnerKeyword)).Scan(&ownerID).Error
	}
	if ownerID == "" {
		_ = db.Raw(`SELECT id::text FROM users WHERE tenant_id = ? ORDER BY created_at ASC LIMIT 1`, tid).Scan(&ownerID).Error
	}
	if ownerID == "" {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "当前租户暂无可绑定的员工账号", nil))
		return
	}
	dirs := req.AuthorizedDirs
	if dirs == nil {
		dirs = []string{}
	}
	dirsRaw, _ := json.Marshal(dirs)
	id := uuid.NewString()
	if err := db.Exec(`
		INSERT INTO desktop_devices (id, tenant_id, owner_user_id, name, machine_fingerprint, online_status, authorized_dirs_json)
		VALUES (?, ?, ?::uuid, ?, ?, 'offline', ?::jsonb)
	`, id, tid, ownerID, strings.TrimSpace(req.Name), strings.TrimSpace(req.Fingerprint), string(dirsRaw)).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "该硬件指纹设备已登记", nil))
		return
	}
	response.OK(c, gin.H{"id": id})
}

func (h *Handler) ToggleDesktopDeviceStatus(c *gin.Context) {
	devID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM desktop_devices WHERE id = ?`, devID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Status string `json:"status" binding:"required"` // online | paused | offline
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	st := strings.TrimSpace(req.Status)
	if st != "online" && st != "paused" && st != "offline" {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "invalid status", nil))
		return
	}
	_ = db.Exec(`UPDATE desktop_devices SET online_status = ? WHERE id = ? AND tenant_id = ?`, st, devID, rowTenant).Error
	response.OK(c, gin.H{"id": devID, "status": st})
}

func (h *Handler) DeleteDesktopDevice(c *gin.Context) {
	devID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM desktop_devices WHERE id = ?`, devID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = db.Exec(`DELETE FROM desktop_devices WHERE id = ? AND tenant_id = ?`, devID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}
