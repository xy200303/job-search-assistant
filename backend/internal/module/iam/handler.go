package iam

import (
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/bind"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

type Handler struct {
	svc      *Service
	access   *middleware.Access
	sessions *redisstore.Store
}

func NewHandler(svc *Service, access *middleware.Access, sessions *redisstore.Store) *Handler {
	return &Handler{svc: svc, access: access, sessions: sessions}
}

func (h *Handler) Login(c *gin.Context) {
	var req struct {
		Phone    string `json:"phone" binding:"required"`
		Password string `json:"password" binding:"required"`
		Channel  string `json:"channel"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入手机号与密码", nil))
		return
	}
	res, err := h.svc.LoginByPassword(c.Request.Context(), req.Phone, req.Password, req.Channel)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

func (h *Handler) Me(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	activeTid, err := h.access.TenantID(c)
	if err != nil {
		activeTid = p.TenantID
	}
	boot, tenants, err := h.svc.GetBootContext(c.Request.Context(), p.UserID, activeTid)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{
		"user":           boot.User,
		"tenant":         boot.Tenant,
		"tenants":        tenants,
		"wallet_balance": boot.WalletBalance,
		"multi_tenant":   boot.MultiTenant,
	})
}

func (h *Handler) UpdateLocale(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	var req struct {
		Locale string `json:"locale" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (req.Locale != "zh-CN" && req.Locale != "en-US") {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "invalid locale", nil))
		return
	}
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE users SET locale = ? WHERE id = ?`, req.Locale, p.UserID).Error
	if cl, ok := middleware.GetSessionClaims(c); ok {
		if sess, err := h.sessions.GetSession(c.Request.Context(), cl.Channel, cl.UserID, cl.JTI); err == nil && sess != nil {
			sess.Locale = req.Locale
			_ = h.sessions.SaveSession(c.Request.Context(), cl.Channel, cl.UserID, cl.JTI, *sess, time.Until(time.Unix(cl.ExpiresAt, 0)))
		}
	}
	response.OK(c, gin.H{"locale": req.Locale})
}

func (h *Handler) Logout(c *gin.Context) {
	if cl, ok := middleware.GetSessionClaims(c); ok {
		_ = h.sessions.DeleteSession(c.Request.Context(), cl.Channel, cl.UserID, cl.JTI)
	}
	response.OK(c, gin.H{"logged_out": true})
}

// ---- Org Units ----

func (h *Handler) ListOrgUnits(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	type orgDTO struct {
		ID        string  `json:"id" gorm:"column:id"`
		ParentID  *string `json:"parent_id" gorm:"column:parent_id"`
		Code      string  `json:"code" gorm:"column:code"`
		Name      string  `json:"name" gorm:"column:name"`
		UnitType  string  `json:"unit_type" gorm:"column:unit_type"`
		SortOrder int     `json:"sort_order" gorm:"column:sort_order"`
	}
	var list []orgDTO
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, parent_id::text AS parent_id, code, name, unit_type, sort_order
		FROM org_units WHERE tenant_id = ? ORDER BY sort_order ASC, created_at ASC
	`, tid).Scan(&list).Error
	if list == nil {
		list = []orgDTO{}
	}
	response.OK(c, list)
}

func (h *Handler) CreateOrgUnit(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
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
	id := uuid.NewString()
	if err := h.svc.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO org_units (id, tenant_id, parent_id, code, name, unit_type, sort_order)
		VALUES (?, ?, NULLIF(?, '')::uuid, ?, ?, ?, ?)
	`, id, tid, derefStr(req.ParentID), strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.UnitType, req.SortOrder).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "组织编码已存在", nil))
		return
	}
	response.OK(c, gin.H{"id": id})
}

// ---- Posts ----

func (h *Handler) ListPosts(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	type postDTO struct {
		ID        string `json:"id" gorm:"column:id"`
		Code      string `json:"code" gorm:"column:code"`
		Name      string `json:"name" gorm:"column:name"`
		SortOrder int    `json:"sort_order" gorm:"column:sort_order"`
		Status    string `json:"status" gorm:"column:status"`
	}
	var total int64
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT COUNT(1) FROM sys_posts WHERE tenant_id = ?`, tid).Scan(&total).Error
	var list []postDTO
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, code, name, sort_order, status
		FROM sys_posts WHERE tenant_id = ?
		ORDER BY sort_order ASC LIMIT ? OFFSET ?
	`, tid, q.PageSize, q.Offset()).Scan(&list).Error
	response.OK(c, response.PageOf(q, list, total))
}

// ---- Users (Zero N+1 batch IN mapping + Redis session revocation on password reset) ----

func (h *Handler) ListUsers(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()
	kw := strings.TrimSpace(c.Query("keyword"))

	whereSQL := `WHERE u.tenant_id = ?`
	args := []any{tid}
	if kw != "" {
		like := bind.Like(kw)
		whereSQL += ` AND (u.name ILIKE ? ESCAPE '\' OR u.phone ILIKE ? ESCAPE '\')`
		args = append(args, like, like)
	}

	var total int64
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT COUNT(1) FROM users u `+whereSQL, args...).Scan(&total).Error

	type uRow struct {
		ID           string    `json:"id" gorm:"column:id"`
		Phone        string    `json:"phone" gorm:"column:phone"`
		Name         string    `json:"name" gorm:"column:name"`
		PrimaryOrgID string    `json:"primary_org_id" gorm:"column:primary_org_id"`
		OrgName      string    `json:"org_name" gorm:"column:org_name"`
		Status       string    `json:"status" gorm:"column:status"`
		CreatedAt    time.Time `json:"created_at" gorm:"column:created_at"`
	}
	listArgs := append(append([]any{}, args...), q.PageSize, q.Offset())
	var rows []uRow
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT u.id::text AS id, u.phone, u.name,
		       COALESCE(u.primary_org_id::text, '') AS primary_org_id,
		       COALESCE(o.name, '-') AS org_name, u.status, u.created_at
		FROM users u
		LEFT JOIN org_units o ON o.id = u.primary_org_id
		`+whereSQL+` ORDER BY u.created_at DESC LIMIT ? OFFSET ?
	`, listArgs...).Scan(&rows).Error

	// Batch IN query for role names & role IDs (strictly avoiding N+1 queries)
	roleMap := make(map[string][]string)
	roleIDMap := make(map[string][]string)
	if len(rows) > 0 {
		ids := make([]string, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ID)
		}
		type urPair struct {
			UserID   string `gorm:"column:user_id"`
			RoleID   string `gorm:"column:role_id"`
			RoleName string `gorm:"column:role_name"`
		}
		var pairs []urPair
		_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
			SELECT ur.user_id::text AS user_id, ur.role_id::text AS role_id, r.name AS role_name
			FROM user_roles ur JOIN sys_roles r ON r.id = ur.role_id
			WHERE ur.user_id IN ?
		`, ids).Scan(&pairs).Error
		for _, p := range pairs {
			roleMap[p.UserID] = append(roleMap[p.UserID], p.RoleName)
			roleIDMap[p.UserID] = append(roleIDMap[p.UserID], p.RoleID)
		}
	}

	type userDTO struct {
		ID           string   `json:"id"`
		Phone        string   `json:"phone"`
		Name         string   `json:"name"`
		PrimaryOrgID string   `json:"primary_org_id"`
		OrgName      string   `json:"org_name"`
		RoleIDs      []string `json:"role_ids"`
		Roles        []string `json:"roles"`
		Status       string   `json:"status"`
		CreatedAt    string   `json:"created_at"`
	}
	out := make([]userDTO, 0, len(rows))
	for _, r := range rows {
		rNames := roleMap[r.ID]
		if rNames == nil {
			rNames = []string{}
		}
		rIDs := roleIDMap[r.ID]
		if rIDs == nil {
			rIDs = []string{}
		}
		out = append(out, userDTO{
			ID:           r.ID,
			Phone:        r.Phone,
			Name:         r.Name,
			PrimaryOrgID: r.PrimaryOrgID,
			OrgName:      r.OrgName,
			RoleIDs:      rIDs,
			Roles:        rNames,
			Status:       r.Status,
			CreatedAt:    r.CreatedAt.Format("2006-01-02 15:04"),
		})
	}
	response.OK(c, response.PageOf(q, out, total))
}

func (h *Handler) ResetUserPassword(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	operator, _ := middleware.GetPrincipal(c)
	targetUserID := c.Param("id")
	if targetUserID == operator.UserID && !operator.IsSuperAdmin {
		response.Fail(c, errs.ErrPrivEscalation)
		return
	}

	var rowTenant string
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM users WHERE id = ?`, targetUserID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = tid

	var req struct {
		NewPassword string `json:"new_password"`
	}
	_ = c.ShouldBindJSON(&req)
	if len(strings.TrimSpace(req.NewPassword)) < 6 {
		req.NewPassword = h.svc.cfg.AdminPassword
	}
	hash, _ := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, string(hash), targetUserID).Error
	_ = h.sessions.RevokeUserSessions(c.Request.Context(), targetUserID)
	response.OK(c, gin.H{"revoked": true})
}

// ---- Roles & Anti-Escalation Permission Update ----

func (h *Handler) ListRoles(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	type roleDTO struct {
		ID        string   `json:"id" gorm:"column:id"`
		Code      string   `json:"code" gorm:"column:code"`
		Name      string   `json:"name" gorm:"column:name"`
		DataScope string   `json:"data_scope" gorm:"column:data_scope"`
		LevelRank int      `json:"level_rank" gorm:"column:level_rank"`
		IsBuiltin bool     `json:"is_builtin" gorm:"column:is_builtin"`
		UserCount int64    `json:"user_count" gorm:"column:user_count"`
		Perms     []string `json:"permissions" gorm:"-"`
	}
	var list []roleDTO
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT r.id::text AS id, r.code, r.name, r.data_scope, r.level_rank, r.is_builtin,
		       (SELECT COUNT(1) FROM user_roles ur WHERE ur.role_id = r.id) AS user_count
		FROM sys_roles r
		WHERE r.tenant_id = ?
		ORDER BY r.level_rank ASC, r.created_at ASC
	`, tid).Scan(&list).Error

	if len(list) > 0 {
		ids := make([]string, 0, len(list))
		for _, r := range list {
			ids = append(ids, r.ID)
		}
		type rp struct {
			RoleID   string `gorm:"column:role_id"`
			PermCode string `gorm:"column:perm_code"`
		}
		var rps []rp
		_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT role_id::text AS role_id, perm_code FROM sys_role_perms WHERE role_id IN ?`, ids).Scan(&rps).Error
		pm := make(map[string][]string)
		for _, it := range rps {
			pm[it.RoleID] = append(pm[it.RoleID], it.PermCode)
		}
		for i := range list {
			if p := pm[list[i].ID]; p != nil {
				list[i].Perms = p
			} else {
				list[i].Perms = []string{}
			}
		}
	}
	if list == nil {
		list = []roleDTO{}
	}
	response.OK(c, list)
}

func (h *Handler) UpdateRolePermissions(c *gin.Context) {
	operator, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	roleID := c.Param("id")
	for _, myRoleID := range operator.RoleIDs {
		if myRoleID == roleID && !operator.IsSuperAdmin {
			response.Fail(c, errs.ErrPrivEscalation)
			return
		}
	}

	type rMeta struct {
		TenantID  string `gorm:"column:tenant_id"`
		Code      string `gorm:"column:code"`
		LevelRank int    `gorm:"column:level_rank"`
	}
	var target rMeta
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT COALESCE(tenant_id::text, '') AS tenant_id, code, level_rank FROM sys_roles WHERE id = ?`, roleID).Scan(&target).Error
	if target.Code == "" {
		response.Fail(c, errs.New(http.StatusNotFound, 40400, "err.not_found", "角色不存在", nil))
		return
	}
	if err := h.access.CheckRow(c, target.TenantID); err != nil {
		response.Fail(c, err)
		return
	}

	var req struct {
		Permissions []string `json:"permissions"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if err := middleware.PermsProperSubset(operator, target.LevelRank, target.Code == "super_admin", req.Permissions); err != nil {
		response.Fail(c, err)
		return
	}

	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Exec(`DELETE FROM sys_role_perms WHERE role_id = ?`, roleID).Error
	for _, perm := range req.Permissions {
		if h.access.Registry.Exists(perm) {
			_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES (?, ?) ON CONFLICT DO NOTHING`, roleID, perm).Error
		}
	}
	_ = h.svc.ReloadPolicies(c.Request.Context())
	response.OK(c, gin.H{"updated": true})
}

// ---- Platform SaaS Tenants ----

func (h *Handler) ListTenants(c *gin.Context) {
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	var total int64
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT COUNT(1) FROM tenants`).Scan(&total).Error

	type tenantRow struct {
		ID           string    `json:"id" gorm:"column:id"`
		Code         string    `json:"code" gorm:"column:code"`
		Name         string    `json:"name" gorm:"column:name"`
		Status       string    `json:"status" gorm:"column:status"`
		PlanCode     string    `json:"plan_code" gorm:"column:plan_code"`
		DailyAutoCap string    `json:"daily_auto_cap" gorm:"column:daily_auto_cap"`
		Balance      string    `json:"balance" gorm:"column:balance"`
		CreatedAt    time.Time `json:"created_at" gorm:"column:created_at"`
	}
	var list []tenantRow
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT t.id::text AS id, t.code, t.name, t.status, t.plan_code,
		       ROUND(t.daily_automation_points_limit, 2)::text AS daily_auto_cap,
		       COALESCE(ROUND(w.balance_points, 2)::text, '0.00') AS balance,
		       t.created_at
		FROM tenants t
		LEFT JOIN tenant_wallets w ON w.tenant_id = t.id
		ORDER BY t.created_at ASC LIMIT ? OFFSET ?
	`, q.PageSize, q.Offset()).Scan(&list).Error
	response.OK(c, response.PageOf(q, list, total))
}

func (h *Handler) UpdateTenantStatus(c *gin.Context) {
	id := c.Param("id")
	var req struct {
		Status string `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (req.Status != "active" && req.Status != "suspended") {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "invalid status", nil))
		return
	}
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE tenants SET status = ?, updated_at = NOW() WHERE id = ?`, req.Status, id).Error
	if req.Status == "suspended" {
		_ = h.sessions.RevokeTenantSessions(c.Request.Context(), id)
	}
	response.OK(c, gin.H{"status": req.Status})
}

func (h *Handler) CreatePost(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Code      string `json:"code" binding:"required"`
		Name      string `json:"name" binding:"required"`
		SortOrder int    `json:"sort_order"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	id := uuid.NewString()
	if err := h.svc.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO sys_posts (id, tenant_id, code, name, sort_order, status)
		VALUES (?, ?, ?, ?, ?, 'enabled')
	`, id, tid, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.SortOrder).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "岗位编码已存在", nil))
		return
	}
	response.OK(c, gin.H{"id": id})
}

func (h *Handler) CreateUser(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	operator, _ := middleware.GetPrincipal(c)
	var req struct {
		Phone        string   `json:"phone" binding:"required"`
		Name         string   `json:"name" binding:"required"`
		Password     string   `json:"password"`
		PrimaryOrgID string   `json:"primary_org_id"`
		RoleIDs      []string `json:"role_ids"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	// Anti-escalation: prevent assigning super_admin or higher/equal rank roles
	if len(req.RoleIDs) > 0 {
		type rCheck struct {
			Code      string `gorm:"column:code"`
			LevelRank int    `gorm:"column:level_rank"`
		}
		var checks []rCheck
		_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT code, level_rank FROM sys_roles WHERE id IN ?`, req.RoleIDs).Scan(&checks).Error
		for _, rc := range checks {
			if err := middleware.PermsProperSubset(operator, rc.LevelRank, rc.Code == "super_admin", nil); err != nil {
				response.Fail(c, err)
				return
			}
		}
	}

	pwd := strings.TrimSpace(req.Password)
	if len(pwd) < 6 {
		pwd = h.svc.cfg.AdminPassword
	}
	hash, _ := bcrypt.GenerateFromPassword([]byte(pwd), bcrypt.DefaultCost)
	id := uuid.NewString()
	db := h.svc.store.DB.WithContext(c.Request.Context())
	if err := db.Exec(`
		INSERT INTO users (id, tenant_id, phone, name, password_hash, primary_org_id, status)
		VALUES (?, ?, ?, ?, ?, NULLIF(?, '')::uuid, 'active')
	`, id, tid, strings.TrimSpace(req.Phone), strings.TrimSpace(req.Name), string(hash), strings.TrimSpace(req.PrimaryOrgID)).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "手机号已被占用", nil))
		return
	}
	for _, rid := range req.RoleIDs {
		_ = db.Exec(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, id, rid).Error
	}
	response.OK(c, gin.H{"id": id})
}

func (h *Handler) CreateRole(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	operator, _ := middleware.GetPrincipal(c)
	var req struct {
		Code      string `json:"code" binding:"required"`
		Name      string `json:"name" binding:"required"`
		DataScope string `json:"data_scope"`
		LevelRank int    `json:"level_rank"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if req.LevelRank <= operator.LevelRank {
		req.LevelRank = operator.LevelRank + 1
	}
	if req.DataScope == "" {
		req.DataScope = "org_only"
	}
	id := uuid.NewString()
	if err := h.svc.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO sys_roles (id, tenant_id, code, name, data_scope, level_rank, is_builtin, status)
		VALUES (?, ?, ?, ?, ?, ?, FALSE, 'enabled')
	`, id, tid, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.DataScope, req.LevelRank).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "角色编码已存在", nil))
		return
	}
	response.OK(c, gin.H{"id": id})
}

func (h *Handler) CreateTenant(c *gin.Context) {
	var req struct {
		Code         string `json:"code" binding:"required"`
		Name         string `json:"name" binding:"required"`
		PlanCode     string `json:"plan_code"`
		DailyAutoCap string `json:"daily_auto_cap"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if req.PlanCode == "" {
		req.PlanCode = "standard"
	}
	if req.DailyAutoCap == "" {
		req.DailyAutoCap = "500.000000"
	}
	id := uuid.NewString()
	db := h.svc.store.DB.WithContext(c.Request.Context())
	if err := db.Exec(`
		INSERT INTO tenants (id, code, name, status, plan_code, daily_automation_points_limit)
		VALUES (?, ?, ?, 'active', ?, ?::numeric)
	`, id, strings.TrimSpace(req.Code), strings.TrimSpace(req.Name), req.PlanCode, req.DailyAutoCap).Error; err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", "租户编码已存在", nil))
		return
	}
	_ = db.Exec(`INSERT INTO tenant_wallets (tenant_id, balance_points) VALUES (?, 0) ON CONFLICT DO NOTHING`, id).Error
	response.OK(c, gin.H{"id": id})
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return strings.TrimSpace(*p)
}

// ---- Public Auth Config, Self-Registration & WeChat OAuth2 ----

func (h *Handler) PublicAuthConfig(c *gin.Context) {
	response.OK(c, h.svc.GetPublicAuthConfig(c.Request.Context()))
}

func (h *Handler) Register(c *gin.Context) {
	var req RegisterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请完整填写注册信息", nil))
		return
	}
	res, err := h.svc.RegisterUser(c.Request.Context(), req)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

func (h *Handler) WeChatQRCode(c *gin.Context) {
	fallbackRedirect := strings.TrimSpace(c.Query("redirect_uri"))
	res, err := h.svc.BuildWeChatQRCode(c.Request.Context(), fallbackRedirect)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

func (h *Handler) WeChatCallback(c *gin.Context) {
	var req struct {
		Code      string `json:"code" binding:"required"`
		State     string `json:"state"`
		Channel   string `json:"channel"`
		LoginType string `json:"login_type"` // web | app
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "缺少微信授权参数", nil))
		return
	}
	res, err := h.svc.HandleWeChatCallback(c.Request.Context(), req.Code, req.State, req.Channel, req.LoginType)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

func (h *Handler) WeChatBind(c *gin.Context) {
	var req struct {
		BindTicket string `json:"bind_ticket" binding:"required"`
		Phone      string `json:"phone" binding:"required"`
		Password   string `json:"password" binding:"required"`
		Channel    string `json:"channel"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请填写绑定账号与密码", nil))
		return
	}
	res, err := h.svc.BindWeChatExistingUser(c.Request.Context(), req.BindTicket, req.Phone, req.Password, req.Channel)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

func (h *Handler) GetAuthSettings(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	tid, _ := h.access.TenantID(c)
	if p != nil && p.IsSuperAdmin && c.Query("scope") == "platform" {
		tid = ""
	}
	response.OK(c, h.svc.GetAdminAuthSettings(c.Request.Context(), tid))
}

func (h *Handler) UpdateAuthSettings(c *gin.Context) {
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	tid, _ := h.access.TenantID(c)
	var in UpdateAdminAuthSettingsInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if err := h.svc.UpdateAdminAuthSettings(c.Request.Context(), p.IsSuperAdmin, tid, p.UserID, in); err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, h.svc.GetAdminAuthSettings(c.Request.Context(), tid))
}

func (h *Handler) SendSMSCode(c *gin.Context) {
	var req struct {
		Phone string `json:"phone" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入手机号码", nil))
		return
	}
	cooldown, err := h.svc.SendLoginSMSCode(c.Request.Context(), req.Phone)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"cooldown_seconds": cooldown})
}

func (h *Handler) LoginBySMS(c *gin.Context) {
	var req struct {
		Phone   string `json:"phone" binding:"required"`
		Code    string `json:"code" binding:"required"`
		Channel string `json:"channel"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入手机号与短信验证码", nil))
		return
	}
	res, err := h.svc.LoginBySMS(c.Request.Context(), req.Phone, req.Code, req.Channel)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}
