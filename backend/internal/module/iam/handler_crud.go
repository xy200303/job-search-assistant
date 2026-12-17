package iam

import (
	"net/http"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

func (h *Handler) UpdateOrgUnit(c *gin.Context) {
	orgID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`SELECT tenant_id::text FROM org_units WHERE id = ?`, orgID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
		ParentID  *string `json:"parent_id"`
		Code      string  `json:"code" binding:"required"`
		Name      string  `json:"name" binding:"required"`
		UnitType  string  `json:"unit_type" binding:"required"`
		SortOrder int     `json:"sort_order"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	parentID := derefStr(req.ParentID)
	if parentID == orgID {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "上级组织不能指向自身", nil))
		return
	}
	if err := db.Exec(`
		UPDATE org_units
		SET parent_id = NULLIF(?, '')::uuid, code = ?, name = ?, unit_type = ?, sort_order = ?
		WHERE id = ? AND tenant_id = ?
	`, parentID, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), strings.TrimSpace(req.UnitType), req.SortOrder, orgID, rowTenant).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "组织编码已存在", nil))
		return
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteOrgUnit(c *gin.Context) {
	orgID := strings.TrimSpace(c.Param("id"))
	if orgID == database.SeedOrgRootID {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "根组织节点不可删除", nil))
		return
	}
	db := h.svc.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM org_units WHERE id = ?`, orgID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	var childCnt, userCnt int64
	_ = db.Raw(`SELECT COUNT(1) FROM org_units WHERE parent_id = ?`, orgID).Scan(&childCnt).Error
	if childCnt > 0 {
		response.Fail(c, errs.New(http.StatusConflict, 40902, "err.org.has_children", "请先移除或迁移下级组织节点", nil))
		return
	}
	_ = db.Raw(`SELECT COUNT(1) FROM users WHERE primary_org_id = ?`, orgID).Scan(&userCnt).Error
	if userCnt > 0 {
		response.Fail(c, errs.New(http.StatusConflict, 40903, "err.org.has_users", "该部门下仍有关联成员，请先调整成员归属部门", nil))
		return
	}
	_ = db.Exec(`DELETE FROM org_units WHERE id = ? AND tenant_id = ?`, orgID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) UpdatePost(c *gin.Context) {
	postID := strings.TrimSpace(c.Param("id"))
	db := h.svc.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM sys_posts WHERE id = ?`, postID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
		Code      string `json:"code" binding:"required"`
		Name      string `json:"name" binding:"required"`
		SortOrder int    `json:"sort_order"`
		Status    string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	status := strings.TrimSpace(req.Status)
	if status != "enabled" && status != "disabled" {
		status = "enabled"
	}
	if err := db.Exec(`
		UPDATE sys_posts SET code = ?, name = ?, sort_order = ?, status = ?
		WHERE id = ? AND tenant_id = ?
	`, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.SortOrder, status, postID, rowTenant).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "岗位编码已存在", nil))
		return
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeletePost(c *gin.Context) {
	postID := strings.TrimSpace(c.Param("id"))
	db := h.svc.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM sys_posts WHERE id = ?`, postID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = db.Exec(`UPDATE users SET post_id = NULL WHERE post_id = ? AND tenant_id = ?`, postID, rowTenant).Error
	_ = db.Exec(`DELETE FROM sys_posts WHERE id = ? AND tenant_id = ?`, postID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) userMinRank(c *gin.Context, userID string) (int, bool) {
	type rInfo struct {
		Code      string `gorm:"column:code"`
		LevelRank int    `gorm:"column:level_rank"`
	}
	var rows []rInfo
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT r.code, r.level_rank
		FROM user_roles ur JOIN sys_roles r ON r.id = ur.role_id
		WHERE ur.user_id = ?
	`, userID).Scan(&rows).Error
	minRank := 999
	isSuper := false
	for _, r := range rows {
		if r.Code == "super_admin" {
			isSuper = true
		}
		if r.LevelRank < minRank {
			minRank = r.LevelRank
		}
	}
	return minRank, isSuper
}

func (h *Handler) UpdateUser(c *gin.Context) {
	operator, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	targetUserID := strings.TrimSpace(c.Param("id"))
	if targetUserID == operator.UserID && !operator.IsSuperAdmin {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}

	db := h.svc.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM users WHERE id = ?`, targetUserID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}

	targetRank, targetSuper := h.userMinRank(c, targetUserID)
	if !operator.IsSuperAdmin && (targetSuper || targetRank <= operator.LevelRank) {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}

	var req struct {
		Phone        *string  `json:"phone"`
		Name         *string  `json:"name"`
		PrimaryOrgID *string  `json:"primary_org_id"`
		Status       *string  `json:"status"`
		RoleIDs      []string `json:"role_ids"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}

	if req.RoleIDs != nil && len(req.RoleIDs) > 0 {
		type rCheck struct {
			Code      string `gorm:"column:code"`
			LevelRank int    `gorm:"column:level_rank"`
		}
		var checks []rCheck
		_ = db.Raw(`SELECT code, level_rank FROM sys_roles WHERE id IN ?`, req.RoleIDs).Scan(&checks).Error
		for _, rc := range checks {
			if err := middleware.PermsProperSubset(operator, rc.LevelRank, rc.Code == "super_admin", nil); err != nil {
				response.Fail(c, err)
				return
			}
		}
	}

	revokeNeeded := false
	if req.Phone != nil && strings.TrimSpace(*req.Phone) != "" {
		if err := db.Exec(`UPDATE users SET phone = ? WHERE id = ?`, strings.TrimSpace(*req.Phone), targetUserID).Error; err != nil {
			response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "手机号已被占用", nil))
			return
		}
	}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		_ = db.Exec(`UPDATE users SET name = ? WHERE id = ?`, strings.TrimSpace(*req.Name), targetUserID).Error
	}
	if req.PrimaryOrgID != nil {
		_ = db.Exec(`UPDATE users SET primary_org_id = NULLIF(?, '')::uuid WHERE id = ?`, strings.TrimSpace(*req.PrimaryOrgID), targetUserID).Error
	}
	if req.Status != nil {
		st := strings.TrimSpace(*req.Status)
		if st == "active" || st == "disabled" {
			if targetUserID == database.SeedUserSuperAdminID && st == "disabled" {
				response.Fail(c, errs.ErrPrivEscalation)
				return
			}
			_ = db.Exec(`UPDATE users SET status = ? WHERE id = ?`, st, targetUserID).Error
			if st == "disabled" {
				revokeNeeded = true
			}
		}
	}
	if req.RoleIDs != nil {
		if targetUserID == operator.UserID {
			response.Fail(c, errs.ErrPrivEscalation)
			return
		}
		_ = db.Exec(`DELETE FROM user_roles WHERE user_id = ?`, targetUserID).Error
		for _, rid := range req.RoleIDs {
			_ = db.Exec(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, targetUserID, rid).Error
		}
		revokeNeeded = true
	}

	if revokeNeeded {
		_ = h.sessions.RevokeUserSessions(c.Request.Context(), targetUserID)
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteUser(c *gin.Context) {
	operator, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	targetUserID := strings.TrimSpace(c.Param("id"))
	if targetUserID == operator.UserID || targetUserID == database.SeedUserSuperAdminID {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}
	db := h.svc.store.DB.WithContext(c.Request.Context())
	var rowTenant string
	_ = db.Raw(`SELECT tenant_id::text FROM users WHERE id = ?`, targetUserID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	targetRank, targetSuper := h.userMinRank(c, targetUserID)
	if !operator.IsSuperAdmin && (targetSuper || targetRank <= operator.LevelRank) {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}

	_ = h.sessions.RevokeUserSessions(c.Request.Context(), targetUserID)
	_ = db.Exec(`DELETE FROM desktop_devices WHERE owner_user_id = ?`, targetUserID).Error
	_ = db.Exec(`DELETE FROM scheduled_tasks WHERE user_id = ?`, targetUserID).Error
	_ = db.Exec(`DELETE FROM dossier_files WHERE user_id = ?`, targetUserID).Error
	_ = db.Exec(`DELETE FROM agent_sessions WHERE user_id = ?`, targetUserID).Error
	_ = db.Exec(`DELETE FROM projects WHERE user_id = ?`, targetUserID).Error
	_ = db.Exec(`UPDATE upload_files SET user_id = NULL WHERE user_id = ?`, targetUserID).Error
	_ = db.Exec(`UPDATE assistant_channels SET user_id = NULL WHERE user_id = ?`, targetUserID).Error
	_ = db.Exec(`UPDATE tenant_configs SET updated_by = NULL WHERE updated_by = ?`, targetUserID).Error
	if err := db.Exec(`DELETE FROM users WHERE id = ? AND tenant_id = ?`, targetUserID, rowTenant).Error; err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) UpdateRole(c *gin.Context) {
	operator, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	roleID := strings.TrimSpace(c.Param("id"))
	for _, myRoleID := range operator.RoleIDs {
		if myRoleID == roleID && !operator.IsSuperAdmin {
			response.Fail(c, errs.ErrPrivEscalation)
			return
		}
	}

	db := h.svc.store.DB.WithContext(c.Request.Context())
	var target struct {
		TenantID  string `gorm:"column:tenant_id"`
		Code      string `gorm:"column:code"`
		LevelRank int    `gorm:"column:level_rank"`
		IsBuiltin bool   `gorm:"column:is_builtin"`
	}
	_ = db.Raw(`
		SELECT COALESCE(tenant_id::text, '') AS tenant_id, code, level_rank, is_builtin
		FROM sys_roles WHERE id = ?
	`, roleID).Scan(&target).Error
	if target.Code == "" {
		response.Fail(c, errs.New(http.StatusNotFound, 40400, "err.not_found", "角色不存在", nil))
		return
	}
	if err := h.access.CheckRow(c, target.TenantID); err != nil {
		response.Fail(c, err)
		return
	}
	if !operator.IsSuperAdmin && (target.Code == "super_admin" || target.LevelRank <= operator.LevelRank) {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}

	var req struct {
		Name      string `json:"name" binding:"required"`
		DataScope string `json:"data_scope"`
		LevelRank int    `json:"level_rank"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	rank := req.LevelRank
	if rank <= 0 {
		rank = target.LevelRank
	}
	if !operator.IsSuperAdmin && rank <= operator.LevelRank {
		rank = operator.LevelRank + 1
	}
	scope := strings.TrimSpace(req.DataScope)
	if scope == "" {
		scope = "org_only"
	}
	_ = db.Exec(`
		UPDATE sys_roles SET name = ?, data_scope = ?, level_rank = ?
		WHERE id = ?
	`, strings.TrimSpace(req.Name), scope, rank, roleID).Error
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteRole(c *gin.Context) {
	operator, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	roleID := strings.TrimSpace(c.Param("id"))
	db := h.svc.store.DB.WithContext(c.Request.Context())
	var target struct {
		TenantID  string `gorm:"column:tenant_id"`
		Code      string `gorm:"column:code"`
		LevelRank int    `gorm:"column:level_rank"`
		IsBuiltin bool   `gorm:"column:is_builtin"`
	}
	_ = db.Raw(`
		SELECT COALESCE(tenant_id::text, '') AS tenant_id, code, level_rank, is_builtin
		FROM sys_roles WHERE id = ?
	`, roleID).Scan(&target).Error
	if target.Code == "" {
		response.Fail(c, errs.New(http.StatusNotFound, 40400, "err.not_found", "角色不存在", nil))
		return
	}
	if target.IsBuiltin {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.role.builtin_protected", "系统内置角色受安全基线保护，不可删除", nil))
		return
	}
	if err := h.access.CheckRow(c, target.TenantID); err != nil {
		response.Fail(c, err)
		return
	}
	if !operator.IsSuperAdmin && target.LevelRank <= operator.LevelRank {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}
	_ = db.Exec(`DELETE FROM sys_roles WHERE id = ? AND is_builtin = FALSE`, roleID).Error
	_ = h.svc.ReloadPolicies(c.Request.Context())
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) UpdateTenant(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("id"))
	var req struct {
		Name         string `json:"name" binding:"required"`
		PlanCode     string `json:"plan_code"`
		DailyAutoCap string `json:"daily_auto_cap"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	plan := strings.TrimSpace(req.PlanCode)
	if plan == "" {
		plan = "standard"
	}
	capDec, err := decimal.NewFromString(strings.TrimSpace(req.DailyAutoCap))
	if err != nil || capDec.LessThan(decimal.Zero) {
		capDec = decimal.NewFromInt(500)
	}
	if err := h.svc.store.DB.WithContext(c.Request.Context()).Exec(`
		UPDATE tenants
		SET name = ?, plan_code = ?, daily_automation_points_limit = ?, updated_at = NOW()
		WHERE id = ?
	`, strings.TrimSpace(req.Name), plan, capDec.StringFixed(6), tenantID).Error; err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteTenant(c *gin.Context) {
	tenantID := strings.TrimSpace(c.Param("id"))
	if tenantID == database.SeedTenantPrimaryID {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.tenant.primary_protected", "默认主企业工作空间受保护，不可删除", nil))
		return
	}
	db := h.svc.store.DB.WithContext(c.Request.Context())
	var userCnt int64
	_ = db.Raw(`SELECT COUNT(1) FROM users WHERE tenant_id = ?`, tenantID).Scan(&userCnt).Error
	if userCnt > 0 {
		response.Fail(c, errs.New(http.StatusConflict, 40905, "err.tenant.not_empty", "该租户下已有成员与业务数据，请使用「停用租户」冻结访问", nil))
		return
	}
	_ = h.sessions.RevokeTenantSessions(c.Request.Context(), tenantID)
	_ = db.Exec(`DELETE FROM tenant_wallets WHERE tenant_id = ?`, tenantID).Error
	_ = db.Exec(`DELETE FROM tenants WHERE id = ?`, tenantID).Error
	response.OK(c, gin.H{"deleted": true})
}
