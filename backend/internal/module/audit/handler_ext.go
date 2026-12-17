package audit

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/bind"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// OperationAuditMiddleware automatically records authenticated write operations into `sys_operation_logs`.
func (h *Handler) OperationAuditMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Next()

		if h == nil || h.store == nil || h.store.DB == nil {
			return
		}
		method := c.Request.Method
		if method != http.MethodPost && method != http.MethodPut && method != http.MethodPatch && method != http.MethodDelete {
			return
		}
		fullPath := c.FullPath()
		if fullPath == "" {
			fullPath = c.Request.URL.Path
		}
		if fullPath == "/api/v1/responses" {
			return
		}

		p, ok := middleware.GetPrincipal(c)
		if !ok || p.UserID == "" {
			return
		}
		if _, err := uuid.Parse(p.UserID); err != nil {
			return
		}

		tid := ""
		if h.access != nil {
			tid, _ = h.access.TenantID(c)
		}
		if tid == "" {
			tid = p.TenantID
		}
		if tid != "" {
			if _, err := uuid.Parse(tid); err != nil {
				tid = ""
			}
		}

		module := classifyAuditModule(fullPath)
		action := fmt.Sprintf("%s %s", method, c.Request.URL.Path)
		if len(action) > 120 {
			action = action[:120]
		}
		targetID := firstNonEmpty(c.Param("id"), c.Param("code"), c.Param("key"))
		if len(targetID) > 120 {
			targetID = targetID[:120]
		}
		clientIP := c.ClientIP()
		if len(clientIP) > 60 {
			clientIP = clientIP[:60]
		}

		writeCtx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 2*time.Second)
		defer cancel()
		_ = h.store.DB.WithContext(writeCtx).Exec(`
			INSERT INTO sys_operation_logs (id, tenant_id, operator_id, module, action, target_id, request_ip, status_code, detail_json, created_at)
			VALUES (?, NULLIF(?, '')::uuid, ?::uuid, ?, ?, NULLIF(?, ''), ?, ?, '{}'::jsonb, NOW())
		`, uuid.NewString(), tid, p.UserID, module, action, targetID, clientIP, c.Writer.Status()).Error
	}
}

func classifyAuditModule(path string) string {
	switch {
	case strings.Contains(path, "/billing"), strings.Contains(path, "/wallets"):
		return "billing"
	case strings.Contains(path, "/ai-endpoints"), strings.Contains(path, "/ai-models"):
		return "gateway"
	case strings.Contains(path, "/connectors/devices"):
		return "toolbridge"
	case strings.Contains(path, "/connectors"):
		return "mcphub"
	case strings.Contains(path, "/events"):
		return "eventhub"
	case strings.Contains(path, "/scheduled-tasks"):
		return "scheduler"
	case strings.Contains(path, "/dossier"), strings.Contains(path, "/files"), strings.Contains(path, "/sandbox"):
		return "dossier"
	case strings.Contains(path, "/sys-configs"), strings.Contains(path, "/dicts"), strings.Contains(path, "/audit"):
		return "audit"
	case strings.Contains(path, "/org-units"),
		strings.Contains(path, "/posts"),
		strings.Contains(path, "/users"),
		strings.Contains(path, "/roles"),
		strings.Contains(path, "/auth"),
		strings.Contains(path, "/tenants"):
		return "iam"
	default:
		return "agent"
	}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

var protectedBuiltinConfigPrefixes = []string{
	"client.",
	"billing.",
	"event.",
	"security.",
	"auth.",
	"sandbox.",
	"storage.",
}

func isBuiltinSysConfigKey(key string) bool {
	for _, p := range protectedBuiltinConfigPrefixes {
		if strings.HasPrefix(key, p) {
			return true
		}
	}
	return false
}

func (h *Handler) DeletePlatformSysConfig(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok || !p.IsSuperAdmin {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	cfgKey := strings.TrimSpace(c.Param("key"))
	if cfgKey == "" || isBuiltinSysConfigKey(cfgKey) {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.config.builtin_protected", "内置核心参数受保护，禁止删除", nil))
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`DELETE FROM sys_configs WHERE key = ?`, cfgKey).Error
	response.OK(c, gin.H{"deleted": true})
}

// ---- Data Dictionary Types & Items CRUD ----

func (h *Handler) CreateDictType(c *gin.Context) {
	var req struct {
		Code   string `json:"code" binding:"required"`
		Name   string `json:"name" binding:"required"`
		Status string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	st := strings.TrimSpace(req.Status)
	if st != "enabled" && st != "disabled" {
		st = "enabled"
	}
	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO sys_dict_types (code, name, status) VALUES (?, ?, ?)
	`, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), st).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "字典编码已存在", nil))
		return
	}
	response.OK(c, gin.H{"code": strings.TrimSpace(req.Code)})
}

func (h *Handler) UpdateDictType(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	var req struct {
		Name   string `json:"name" binding:"required"`
		Status string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	st := strings.TrimSpace(req.Status)
	if st != "enabled" && st != "disabled" {
		st = "enabled"
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`
		UPDATE sys_dict_types SET name = ?, status = ? WHERE code = ?
	`, strings.TrimSpace(req.Name), st, code).Error
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteDictType(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok || !p.IsSuperAdmin {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	code := strings.TrimSpace(c.Param("code"))
	if code == "event_severity" || code == "project_format" {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.dict.builtin_protected", "平台内置字典分类不可删除", nil))
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`DELETE FROM sys_dict_types WHERE code = ?`, code).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) CreateDictItem(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	typeCode := strings.TrimSpace(c.Param("code"))
	isPlatformScope := p.IsSuperAdmin && c.Query("scope") == "platform"

	var req struct {
		Label     string `json:"label" binding:"required"`
		Value     string `json:"value" binding:"required"`
		SortOrder int    `json:"sort_order"`
		TagColor  string `json:"tag_color"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	tagColor := strings.TrimSpace(req.TagColor)
	if tagColor == "" {
		tagColor = "processing"
	}
	id := uuid.NewString()
	targetTenant := tid
	if isPlatformScope {
		targetTenant = ""
	}
	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO sys_dict_data (id, type_code, tenant_id, label, value, sort_order, status, tag_color)
		VALUES (?, ?, NULLIF(?, '')::uuid, ?, ?, ?, 'enabled', ?)
	`, id, typeCode, targetTenant, strings.TrimSpace(req.Label), strings.TrimSpace(req.Value), req.SortOrder, tagColor).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "字典键值已存在", nil))
		return
	}
	response.OK(c, gin.H{"id": id, "is_tenant": !isPlatformScope})
}

func (h *Handler) UpdateDictItem(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	itemID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())

	var rowTenant string
	var exists int64
	_ = db.Raw(`SELECT COUNT(1) FROM sys_dict_data WHERE id = ?`, itemID).Scan(&exists).Error
	if exists == 0 {
		response.Fail(c, errs.New(http.StatusNotFound, 40400, "err.not_found", "字典项不存在", nil))
		return
	}
	_ = db.Raw(`SELECT COALESCE(tenant_id::text, '') FROM sys_dict_data WHERE id = ?`, itemID).Scan(&rowTenant).Error
	if rowTenant == "" {
		if !p.IsSuperAdmin {
			response.Fail(c, errs.New(http.StatusForbidden, 40316, "err.dict.platform_protected", "平台标准字典项只读，不可修改", nil))
			return
		}
	} else if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
		Label     string `json:"label" binding:"required"`
		Value     string `json:"value" binding:"required"`
		SortOrder int    `json:"sort_order"`
		TagColor  string `json:"tag_color"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	tagColor := strings.TrimSpace(req.TagColor)
	if tagColor == "" {
		tagColor = "processing"
	}
	if err := db.Exec(`
		UPDATE sys_dict_data SET label = ?, value = ?, sort_order = ?, tag_color = ?
		WHERE id = ?
	`, strings.TrimSpace(req.Label), strings.TrimSpace(req.Value), req.SortOrder, tagColor, itemID).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "字典键值冲突", nil))
		return
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteDictItem(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	itemID := strings.TrimSpace(c.Param("id"))
	db := h.store.DB.WithContext(c.Request.Context())

	var rowTenant string
	var exists int64
	_ = db.Raw(`SELECT COUNT(1) FROM sys_dict_data WHERE id = ?`, itemID).Scan(&exists).Error
	if exists == 0 {
		response.Fail(c, errs.New(http.StatusNotFound, 40400, "err.not_found", "字典项不存在", nil))
		return
	}
	_ = db.Raw(`SELECT COALESCE(tenant_id::text, '') FROM sys_dict_data WHERE id = ?`, itemID).Scan(&rowTenant).Error
	if rowTenant == "" {
		if !p.IsSuperAdmin {
			response.Fail(c, errs.New(http.StatusForbidden, 40316, "err.dict.platform_protected", "平台标准字典项受保护，禁止删除", nil))
			return
		}
	} else if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = db.Exec(`DELETE FROM sys_dict_data WHERE id = ?`, itemID).Error
	response.OK(c, gin.H{"deleted": true})
}

// ---- Cross-Source Tool Execution Audits & Write-Confirm Ticket Logs ----

func (h *Handler) ListToolAudits(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	kw := strings.TrimSpace(c.Query("keyword"))
	targetKind := strings.TrimSpace(c.Query("target_kind"))

	whereSQL := `WHERE l.tenant_id = ?`
	args := []any{tid}
	if targetKind != "" {
		whereSQL += ` AND l.target_kind = ?`
		args = append(args, targetKind)
	}
	if kw != "" {
		like := bind.Like(kw)
		whereSQL += ` AND (l.tool_name ILIKE ? ESCAPE '\' OR l.target_name ILIKE ? ESCAPE '\')`
		args = append(args, like, like)
	}

	db := h.store.DB.WithContext(c.Request.Context())
	var total int64
	_ = db.Raw(`SELECT COUNT(1) FROM tool_audit_logs l `+whereSQL, args...).Scan(&total).Error

	type toolRow struct {
		ID              string    `json:"id" gorm:"column:id"`
		Operator        string    `json:"operator" gorm:"column:operator"`
		TargetKind      string    `json:"target_kind" gorm:"column:target_kind"`
		TargetName      string    `json:"target_name" gorm:"column:target_name"`
		ToolName        string    `json:"tool_name" gorm:"column:tool_name"`
		IsWrite         bool      `json:"is_write" gorm:"column:is_write"`
		ConfirmTicketID string    `json:"confirm_ticket_id" gorm:"column:confirm_ticket_id"`
		ArgsSummary     string    `json:"args_summary" gorm:"column:args_summary"`
		ResultSummary   string    `json:"result_summary" gorm:"column:result_summary"`
		DurationMs      int       `json:"duration_ms" gorm:"column:duration_ms"`
		OK              bool      `json:"ok" gorm:"column:ok"`
		CreatedAt       time.Time `json:"-" gorm:"column:created_at"`
		CreatedStr      string    `json:"created_at" gorm:"-"`
	}
	listArgs := append(append([]any{}, args...), q.PageSize, q.Offset())
	var rows []toolRow
	_ = db.Raw(`
		SELECT l.id::text AS id,
		       COALESCE(u.name, '自动化任务') AS operator,
		       l.target_kind, l.target_name, l.tool_name, l.is_write,
		       COALESCE(l.confirm_ticket_id::text, '') AS confirm_ticket_id,
		       COALESCE(l.args_summary, '') AS args_summary,
		       COALESCE(l.result_summary, '') AS result_summary,
		       l.duration_ms, l.ok, l.created_at
		FROM tool_audit_logs l
		LEFT JOIN users u ON u.id = l.user_id
		`+whereSQL+`
		ORDER BY l.created_at DESC LIMIT ? OFFSET ?
	`, listArgs...).Scan(&rows).Error
	for i := range rows {
		rows[i].CreatedStr = rows[i].CreatedAt.Format("2006-01-02 15:04:05")
	}
	if rows == nil {
		rows = []toolRow{}
	}
	response.OK(c, response.PageOf(q, rows, total))
}

func (h *Handler) ListConfirmTickets(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	status := strings.TrimSpace(c.Query("status"))
	kw := strings.TrimSpace(c.Query("keyword"))

	whereSQL := `WHERE ct.tenant_id = ?`
	args := []any{tid}
	if status != "" {
		whereSQL += ` AND ct.status = ?`
		args = append(args, status)
	}
	if kw != "" {
		like := bind.Like(kw)
		whereSQL += ` AND (ct.tool_name ILIKE ? ESCAPE '\' OR ct.target_name ILIKE ? ESCAPE '\' OR ct.summary_text ILIKE ? ESCAPE '\')`
		args = append(args, like, like, like)
	}

	db := h.store.DB.WithContext(c.Request.Context())
	var total int64
	_ = db.Raw(`SELECT COUNT(1) FROM confirm_tickets ct `+whereSQL, args...).Scan(&total).Error

	type tktRow struct {
		ID         string    `json:"id" gorm:"column:id"`
		Operator   string    `json:"operator" gorm:"column:operator"`
		TargetKind string    `json:"target_kind" gorm:"column:target_kind"`
		TargetName string    `json:"target_name" gorm:"column:target_name"`
		ToolName   string    `json:"tool_name" gorm:"column:tool_name"`
		RiskLevel  string    `json:"risk_level" gorm:"column:risk_level"`
		Summary    string    `json:"summary" gorm:"column:summary"`
		Status     string    `json:"status" gorm:"column:status"`
		CreatedAt  time.Time `json:"-" gorm:"column:created_at"`
		CreatedStr string    `json:"created_at" gorm:"-"`
	}
	listArgs := append(append([]any{}, args...), q.PageSize, q.Offset())
	var rows []tktRow
	_ = db.Raw(`
		SELECT ct.id::text AS id,
		       COALESCE(u.name, ct.user_id::text) AS operator,
		       ct.target_kind, ct.target_name, ct.tool_name, ct.risk_level,
		       ct.summary_text AS summary, ct.status, ct.created_at
		FROM confirm_tickets ct
		LEFT JOIN users u ON u.id = ct.user_id
		`+whereSQL+`
		ORDER BY ct.created_at DESC LIMIT ? OFFSET ?
	`, listArgs...).Scan(&rows).Error
	for i := range rows {
		rows[i].CreatedStr = rows[i].CreatedAt.Format("2006-01-02 15:04:05")
	}
	if rows == nil {
		rows = []tktRow{}
	}
	response.OK(c, response.PageOf(q, rows, total))
}

func computeCoalesceRatePct(totalEvents, coalescedEvents int64) string {
	if totalEvents <= 0 {
		return "0.0%"
	}
	pct := float64(coalescedEvents) * 100.0 / float64(totalEvents)
	return fmt.Sprintf("%.1f%%", pct)
}
