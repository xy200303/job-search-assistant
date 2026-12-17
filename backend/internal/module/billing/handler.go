package billing

import (
	"net/http"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

type Handler struct {
	svc    *Service
	access *middleware.Access
}

func NewHandler(svc *Service, access *middleware.Access) *Handler {
	return &Handler{svc: svc, access: access}
}

func (h *Handler) GetWalletSummary(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	type wSum struct {
		Balance    string `json:"balance"`
		Frozen     string `json:"frozen"`
		TodaySpend string `json:"today_spend"`
		MonthSpend string `json:"month_spend"`
	}
	var out wSum
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`
		SELECT COALESCE(ROUND(balance_points, 2)::text, '0.00') AS balance,
		       COALESCE(ROUND(frozen_points, 2)::text, '0.00') AS frozen
		FROM tenant_wallets WHERE tenant_id = ?
	`, tid).Scan(&out).Error
	_ = db.Raw(`
		SELECT COALESCE(ROUND(SUM(sale_points), 4)::text, '0.0000')
		FROM llm_usage_logs WHERE tenant_id = ? AND created_at >= date_trunc('day', NOW())
	`, tid).Scan(&out.TodaySpend).Error
	_ = db.Raw(`
		SELECT COALESCE(ROUND(SUM(sale_points), 2)::text, '0.00')
		FROM llm_usage_logs WHERE tenant_id = ? AND created_at >= date_trunc('month', NOW())
	`, tid).Scan(&out.MonthSpend).Error
	response.OK(c, out)
}

func (h *Handler) ListLedger(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	var total int64
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`SELECT COUNT(1) FROM wallet_ledger WHERE tenant_id = ?`, tid).Scan(&total).Error

	type rowDTO struct {
		ID           string    `json:"id" gorm:"column:id"`
		ChangeType   string    `json:"change_type" gorm:"column:change_type"`
		Amount       string    `json:"amount" gorm:"column:amount"`
		BalanceAfter string    `json:"balance_after" gorm:"column:balance_after"`
		Remark       string    `json:"remark" gorm:"column:remark"`
		CreatedAt    time.Time `json:"-" gorm:"column:created_at"`
		CreatedStr   string    `json:"created_at" gorm:"-"`
	}
	var rows []rowDTO
	_ = db.Raw(`
		SELECT id::text AS id, change_type,
		       ROUND(amount_points, 2)::text AS amount,
		       ROUND(balance_after_points, 2)::text AS balance_after,
		       COALESCE(remark, '') AS remark, created_at
		FROM wallet_ledger WHERE tenant_id = ?
		ORDER BY created_at DESC LIMIT ? OFFSET ?
	`, tid, q.PageSize, q.Offset()).Scan(&rows).Error
	for i := range rows {
		rows[i].CreatedStr = rows[i].CreatedAt.Format("2006-01-02 15:04:05")
	}
	response.OK(c, response.PageOf(q, rows, total))
}

func (h *Handler) ListUsageLogs(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	var total int64
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`SELECT COUNT(1) FROM llm_usage_logs WHERE tenant_id = ?`, tid).Scan(&total).Error

	type usageDTO struct {
		ID               string    `json:"id" gorm:"column:id"`
		ClientKind       string    `json:"client_kind" gorm:"column:client_kind"`
		ModelCode        string    `json:"model_code" gorm:"column:model_code"`
		PromptTokens     int       `json:"prompt_tokens" gorm:"column:prompt_tokens"`
		CompletionTokens int       `json:"completion_tokens" gorm:"column:completion_tokens"`
		CachedTokens     int       `json:"cached_tokens" gorm:"column:cached_tokens"`
		CostYuan         string    `json:"cost_yuan" gorm:"column:cost_yuan"`
		SalePoints       string    `json:"sale_points" gorm:"column:sale_points"`
		LatencyMs        int       `json:"latency_ms" gorm:"column:latency_ms"`
		Status           string    `json:"status" gorm:"column:status"`
		CreatedAt        time.Time `json:"-" gorm:"column:created_at"`
		CreatedStr       string    `json:"created_at" gorm:"-"`
	}
	var rows []usageDTO
	_ = db.Raw(`
		SELECT id::text AS id, client_kind, model_code, prompt_tokens, completion_tokens, cached_tokens,
		       ROUND(cost_yuan, 6)::text AS cost_yuan, ROUND(sale_points, 6)::text AS sale_points,
		       latency_ms, status, created_at
		FROM llm_usage_logs WHERE tenant_id = ?
		ORDER BY created_at DESC LIMIT ? OFFSET ?
	`, tid, q.PageSize, q.Offset()).Scan(&rows).Error
	for i := range rows {
		rows[i].CreatedStr = rows[i].CreatedAt.Format("2006-01-02 15:04:05")
	}
	response.OK(c, response.PageOf(q, rows, total))
}

func (h *Handler) ListQuotas(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	type quotaDTO struct {
		ID            string `json:"id" gorm:"column:id"`
		ScopeType     string `json:"scope_type" gorm:"column:scope_type"`
		ScopeID       string `json:"scope_id" gorm:"column:scope_id"`
		ScopeName     string `json:"scope_name" gorm:"column:scope_name"`
		MonthlyLimit  string `json:"monthly_limit" gorm:"column:monthly_limit"`
		UsedThisMonth string `json:"used_this_month" gorm:"-"`
		Enabled       bool   `json:"enabled" gorm:"column:enabled"`
	}
	var list []quotaDTO
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Raw(`
		SELECT qp.id::text AS id, qp.scope_type, qp.scope_id::text AS scope_id,
		       COALESCE(o.name, r.name, u.name, qp.scope_id::text) AS scope_name,
		       ROUND(qp.monthly_points_limit, 2)::text AS monthly_limit,
		       qp.enabled
		FROM quota_policies qp
		LEFT JOIN org_units o ON qp.scope_type = 'org' AND o.id = qp.scope_id
		LEFT JOIN sys_roles r ON qp.scope_type = 'role' AND r.id = qp.scope_id
		LEFT JOIN users u ON qp.scope_type = 'user' AND u.id = qp.scope_id
		WHERE qp.tenant_id = ?
		ORDER BY qp.updated_at DESC
	`, tid).Scan(&list).Error
	for i := range list {
		used := h.svc.QueryScopeMonthSpend(c.Request.Context(), tid, list[i].ScopeType, list[i].ScopeID)
		list[i].UsedThisMonth = used.StringFixed(2)
	}
	if list == nil {
		list = []quotaDTO{}
	}
	response.OK(c, response.PageOf(q, list, int64(len(list))))
}

func (h *Handler) UpsertQuota(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		ScopeType    string `json:"scope_type" binding:"required"` // org | role | user
		ScopeID      string `json:"scope_id" binding:"required"`
		MonthlyLimit string `json:"monthly_limit" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	lim, err := decimal.NewFromString(req.MonthlyLimit)
	if err != nil || lim.LessThanOrEqual(decimal.Zero) {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "月度预算必须大于 0", nil))
		return
	}
	id := uuid.NewString()
	if err := h.svc.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO quota_policies (id, tenant_id, scope_type, scope_id, monthly_points_limit, enabled, updated_at)
		VALUES (?, ?, ?, ?::uuid, ?, TRUE, NOW())
		ON CONFLICT (tenant_id, scope_type, scope_id) DO UPDATE
		SET monthly_points_limit = EXCLUDED.monthly_points_limit, updated_at = NOW()
	`, id, tid, req.ScopeType, req.ScopeID, lim.StringFixed(6)).Error; err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": id})
}

func (h *Handler) DeleteQuota(c *gin.Context) {
	qID := c.Param("id")
	var rowTenant string
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM quota_policies WHERE id = ?`, qID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Exec(`DELETE FROM quota_policies WHERE id = ?`, qID).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) ToggleQuota(c *gin.Context) {
	qID := c.Param("id")
	var rowTenant string
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM quota_policies WHERE id = ?`, qID).Scan(&rowTenant).Error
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
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Exec(`UPDATE quota_policies SET enabled = ?, updated_at = NOW() WHERE id = ?`, req.Enabled, qID).Error
	response.OK(c, gin.H{"id": qID, "enabled": req.Enabled})
}

func (h *Handler) GrantTenantWallet(c *gin.Context) {
	operator, _ := middleware.GetPrincipal(c)
	var req struct {
		TenantID   string `json:"tenant_id" binding:"required"`
		ChangeType string `json:"change_type" binding:"required"` // topup | grant
		Amount     string `json:"amount" binding:"required"`
		Remark     string `json:"remark"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	amt, err := decimal.NewFromString(req.Amount)
	if err != nil || amt.LessThanOrEqual(decimal.Zero) {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "充值金额必须大于 0", nil))
		return
	}

	txErr := h.svc.store.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		var afterStr string
		if err := tx.Raw(`
			INSERT INTO tenant_wallets (tenant_id, balance_points)
			VALUES (?, ?)
			ON CONFLICT (tenant_id) DO UPDATE
			SET balance_points = tenant_wallets.balance_points + EXCLUDED.balance_points, updated_at = NOW()
			RETURNING balance_points::text
		`, req.TenantID, amt.StringFixed(6)).Scan(&afterStr).Error; err != nil {
			return err
		}
		return tx.Exec(`
			INSERT INTO wallet_ledger (id, tenant_id, change_type, amount_points, balance_after_points, operator_id, remark)
			VALUES (?, ?, ?, ?, ?, NULLIF(?, '')::uuid, ?)
		`, uuid.NewString(), req.TenantID, req.ChangeType, amt.StringFixed(6), afterStr, operator.UserID, req.Remark).Error
	})
	if txErr != nil {
		response.Fail(c, txErr)
		return
	}
	response.OK(c, gin.H{"credited": amt.StringFixed(2)})
}
