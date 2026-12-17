package audit

import (
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

type Handler struct {
	store  *database.Store
	access *middleware.Access
}

func NewHandler(store *database.Store, access *middleware.Access) *Handler {
	return &Handler{store: store, access: access}
}

func (h *Handler) DashboardSummary(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	db := h.store.DB.WithContext(c.Request.Context())
	var todaySpend, monthSpend, balance string
	var activeConnectors, onlineDevices, totalEvents, coalescedEvents int64

	_ = db.Raw(`SELECT COALESCE(ROUND(SUM(sale_points), 2)::text, '0.00') FROM llm_usage_logs WHERE tenant_id = ? AND created_at >= date_trunc('day', NOW())`, tid).Scan(&todaySpend).Error
	_ = db.Raw(`SELECT COALESCE(ROUND(SUM(sale_points), 2)::text, '0.00') FROM llm_usage_logs WHERE tenant_id = ? AND created_at >= date_trunc('month', NOW())`, tid).Scan(&monthSpend).Error
	_ = db.Raw(`SELECT COALESCE(ROUND(balance_points, 2)::text, '0.00') FROM tenant_wallets WHERE tenant_id = ?`, tid).Scan(&balance).Error
	_ = db.Raw(`SELECT COUNT(1) FROM mcp_servers WHERE tenant_id = ? AND enabled = TRUE`, tid).Scan(&activeConnectors).Error
	_ = db.Raw(`SELECT COUNT(1) FROM desktop_devices WHERE tenant_id = ? AND online_status = 'online'`, tid).Scan(&onlineDevices).Error
	_ = db.Raw(`SELECT COUNT(1) FROM event_logs WHERE tenant_id = ? AND created_at >= date_trunc('month', NOW())`, tid).Scan(&totalEvents).Error
	_ = db.Raw(`SELECT COUNT(1) FROM event_logs WHERE tenant_id = ? AND status = 'coalesced' AND created_at >= date_trunc('month', NOW())`, tid).Scan(&coalescedEvents).Error

	response.OK(c, gin.H{
		"today_spend":       todaySpend,
		"month_spend":       monthSpend,
		"wallet_balance":    balance,
		"active_connectors": activeConnectors,
		"online_devices":    onlineDevices,
		"coalesce_rate_pct": computeCoalesceRatePct(totalEvents, coalescedEvents),
	})
}

func (h *Handler) ListSysConfigs(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	tid, _ := h.access.TenantID(c)
	scope := c.Query("scope") // platform | tenant

	type cfgRow struct {
		Key           string `json:"key" gorm:"column:key"`
		ConfigGroup   string `json:"config_group" gorm:"column:config_group"`
		DefaultVal    string `json:"default_val" gorm:"column:default_val"`
		OverrideVal   string `json:"override_val" gorm:"column:override_val"`
		EffectiveVal  string `json:"effective_val" gorm:"column:effective_val"`
		ValueType     string `json:"value_type" gorm:"column:value_type"`
		AllowOverride bool   `json:"allow_override" gorm:"column:allow_override"`
		Description   string `json:"description" gorm:"column:description"`
	}
	var list []cfgRow
	if p != nil && p.IsSuperAdmin && scope == "platform" {
		_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
			SELECT key, config_group, value_text AS default_val, '' AS override_val,
			       value_text AS effective_val, value_type, allow_override, COALESCE(description, '') AS description
			FROM sys_configs ORDER BY config_group ASC, key ASC
		`).Scan(&list).Error
	} else {
		// COALESCE(tenant_override, platform_default) inheritance
		_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
			SELECT sc.key, sc.config_group, sc.value_text AS default_val,
			       COALESCE(tc.value_text, '') AS override_val,
			       COALESCE(tc.value_text, sc.value_text) AS effective_val,
			       sc.value_type, sc.allow_override, COALESCE(sc.description, '') AS description
			FROM sys_configs sc
			LEFT JOIN tenant_configs tc ON tc.key = sc.key AND tc.tenant_id = ?
			ORDER BY sc.config_group ASC, sc.key ASC
		`, tid).Scan(&list).Error
	}
	if list == nil {
		list = []cfgRow{}
	}
	response.OK(c, list)
}

func (h *Handler) UpsertTenantConfigOverride(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	cfgKey := strings.TrimSpace(c.Param("key"))

	var allowOverride bool
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT allow_override FROM sys_configs WHERE key = ?`, cfgKey).Scan(&allowOverride).Error
	if !allowOverride && !p.IsSuperAdmin {
		response.Fail(c, errs.New(http.StatusForbidden, 40315, "err.config.locked", "该参数由平台安全锁定，不允许覆盖", nil))
		return
	}

	var req struct {
		Value string `json:"value"`
		Reset bool   `json:"reset"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	db := h.store.DB.WithContext(c.Request.Context())
	if req.Reset {
		_ = db.Exec(`DELETE FROM tenant_configs WHERE tenant_id = ? AND key = ?`, tid, cfgKey).Error
	} else {
		_ = db.Exec(`
			INSERT INTO tenant_configs (tenant_id, key, value_text, updated_by, updated_at)
			VALUES (?, ?, ?, ?, NOW())
			ON CONFLICT (tenant_id, key) DO UPDATE
			SET value_text = EXCLUDED.value_text, updated_by = EXCLUDED.updated_by, updated_at = NOW()
		`, tid, cfgKey, req.Value, p.UserID).Error
	}
	response.OK(c, gin.H{"saved": true})
}

func (h *Handler) UpsertPlatformSysConfig(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok || !p.IsSuperAdmin {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	var req struct {
		Key           string  `json:"key"`
		ConfigGroup   *string `json:"config_group"`
		Value         *string `json:"value"`
		ValueType     *string `json:"value_type"`
		AllowOverride *bool   `json:"allow_override"`
		Description   *string `json:"description"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	cfgKey := strings.TrimSpace(c.Param("key"))
	if cfgKey == "" {
		cfgKey = strings.TrimSpace(req.Key)
	}
	if cfgKey == "" {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "missing config key", nil))
		return
	}

	group := "security"
	if req.ConfigGroup != nil && strings.TrimSpace(*req.ConfigGroup) != "" {
		group = strings.TrimSpace(*req.ConfigGroup)
	}
	valText := ""
	if req.Value != nil {
		valText = strings.TrimSpace(*req.Value)
	}
	valType := "string"
	if req.ValueType != nil && strings.TrimSpace(*req.ValueType) != "" {
		valType = strings.TrimSpace(*req.ValueType)
	}
	allowOv := true
	if req.AllowOverride != nil {
		allowOv = *req.AllowOverride
	}
	desc := ""
	if req.Description != nil {
		desc = strings.TrimSpace(*req.Description)
	}

	db := h.store.DB.WithContext(c.Request.Context())
	var exists int64
	_ = db.Raw(`SELECT COUNT(1) FROM sys_configs WHERE key = ?`, cfgKey).Scan(&exists).Error
	if exists == 0 {
		if err := db.Exec(`
			INSERT INTO sys_configs (key, config_group, value_text, value_type, allow_override, description, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, NOW())
		`, cfgKey, group, valText, valType, allowOv, desc).Error; err != nil {
			response.Fail(c, err)
			return
		}
	} else {
		if req.ConfigGroup != nil {
			_ = db.Exec(`UPDATE sys_configs SET config_group = ?, updated_at = NOW() WHERE key = ?`, group, cfgKey).Error
		}
		if req.Value != nil {
			_ = db.Exec(`UPDATE sys_configs SET value_text = ?, updated_at = NOW() WHERE key = ?`, valText, cfgKey).Error
		}
		if req.AllowOverride != nil {
			_ = db.Exec(`UPDATE sys_configs SET allow_override = ?, updated_at = NOW() WHERE key = ?`, allowOv, cfgKey).Error
		}
		if req.Description != nil {
			_ = db.Exec(`UPDATE sys_configs SET description = ?, updated_at = NOW() WHERE key = ?`, desc, cfgKey).Error
		}
	}
	response.OK(c, gin.H{"saved": true})
}

func (h *Handler) ListDictTypes(c *gin.Context) {
	type dictTypeDTO struct {
		Code      string `json:"code" gorm:"column:code"`
		Name      string `json:"name" gorm:"column:name"`
		Status    string `json:"status" gorm:"column:status"`
		ItemCount int64  `json:"item_count" gorm:"column:item_count"`
	}
	var list []dictTypeDTO
	tid, _ := h.access.TenantID(c)
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT t.code, t.name, t.status,
		       (SELECT COUNT(1) FROM sys_dict_data d WHERE d.type_code = t.code AND (d.tenant_id IS NULL OR d.tenant_id::text = ?)) AS item_count
		FROM sys_dict_types t ORDER BY t.code ASC
	`, tid).Scan(&list).Error
	if list == nil {
		list = []dictTypeDTO{}
	}
	response.OK(c, list)
}

func (h *Handler) ListDictItems(c *gin.Context) {
	tid, _ := h.access.TenantID(c)
	typeCode := strings.TrimSpace(c.Param("code"))
	type dictItemDTO struct {
		ID        string `json:"id" gorm:"column:id"`
		Label     string `json:"label" gorm:"column:label"`
		Value     string `json:"value" gorm:"column:value"`
		SortOrder int    `json:"sort_order" gorm:"column:sort_order"`
		TagColor  string `json:"tag_color" gorm:"column:tag_color"`
		IsTenant  bool   `json:"is_tenant" gorm:"column:is_tenant"`
	}
	var list []dictItemDTO
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, label, value, sort_order, tag_color, (tenant_id IS NOT NULL) AS is_tenant
		FROM sys_dict_data
		WHERE type_code = ? AND (tenant_id IS NULL OR tenant_id::text = ?)
		ORDER BY sort_order ASC, label ASC
	`, typeCode, tid).Scan(&list).Error
	if list == nil {
		list = []dictItemDTO{}
	}
	response.OK(c, list)
}

func (h *Handler) ListAuditOperations(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	var total int64
	db := h.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`SELECT COUNT(1) FROM sys_operation_logs WHERE tenant_id = ?`, tid).Scan(&total).Error

	type logRow struct {
		ID         string    `json:"id" gorm:"column:id"`
		Operator   string    `json:"operator" gorm:"column:operator"`
		Module     string    `json:"module" gorm:"column:module"`
		Action     string    `json:"action" gorm:"column:action"`
		RequestIP  string    `json:"request_ip" gorm:"column:request_ip"`
		StatusCode int       `json:"status_code" gorm:"column:status_code"`
		CreatedAt  time.Time `json:"-" gorm:"column:created_at"`
		CreatedStr string    `json:"created_at" gorm:"-"`
	}
	var rows []logRow
	_ = db.Raw(`
		SELECT l.id::text AS id, COALESCE(u.name, l.operator_id::text) AS operator,
		       l.module, l.action, COALESCE(l.request_ip, '-') AS request_ip, l.status_code, l.created_at
		FROM sys_operation_logs l
		LEFT JOIN users u ON u.id = l.operator_id
		WHERE l.tenant_id = ?
		ORDER BY l.created_at DESC LIMIT ? OFFSET ?
	`, tid, q.PageSize, q.Offset()).Scan(&rows).Error
	for i := range rows {
		rows[i].CreatedStr = rows[i].CreatedAt.Format("2006-01-02 15:04:05")
	}
	response.OK(c, response.PageOf(q, rows, total))
}
