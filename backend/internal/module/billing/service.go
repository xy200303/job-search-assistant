package billing

import (
	"context"
	"net/http"
	"time"

	billingcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/billing/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

var oneMillion = decimal.NewFromInt(1_000_000)

type Service struct {
	store *database.Store
}

var _ billingcontract.Service = (*Service)(nil)

func NewService(store *database.Store) *Service {
	return &Service{store: store}
}

type modelPriceRow struct {
	ID                string `gorm:"column:id"`
	ModelCode         string `gorm:"column:model_code"`
	OwnerTenantID     string `gorm:"column:owner_tenant_id"`
	MaxOutputCap      int    `gorm:"column:max_output_tokens_cap"`
	CostInputYuan     string `gorm:"column:cost_input_yuan"`
	CostOutputYuan    string `gorm:"column:cost_output_yuan"`
	SaleInputPts      string `gorm:"column:sale_input_pts"`
	SaleOutputPts     string `gorm:"column:sale_output_pts"`
}

// Reserve executes Phase 1 of anti-overdraft billing using shopspring/decimal + row-level FOR UPDATE lock.
func (s *Service) Reserve(ctx context.Context, tenantID, userID, modelID string, estPromptTokens, reqMaxTokens int) (*billingcontract.HoldReceipt, error) {
	var mp modelPriceRow
	err := s.store.DB.WithContext(ctx).Raw(`
		SELECT m.id::text AS id, m.model_code, COALESCE(e.owner_tenant_id::text, '') AS owner_tenant_id,
		       m.max_output_tokens_cap,
		       m.cost_input_yuan::text AS cost_input_yuan, m.cost_output_yuan::text AS cost_output_yuan,
		       COALESCE(b.custom_input_pts, m.sale_input_pts)::text AS sale_input_pts,
		       COALESCE(b.custom_output_pts, m.sale_output_pts)::text AS sale_output_pts
		FROM ai_models m
		JOIN ai_endpoints e ON e.id = m.endpoint_id
		LEFT JOIN tenant_model_bindings b ON b.model_id = m.id AND b.tenant_id = ?
		WHERE m.id = ? AND m.enabled = TRUE
	`, tenantID, modelID).Scan(&mp).Error
	if err != nil || mp.ID == "" {
		return nil, errs.New(http.StatusBadRequest, 40020, "err.model.unavailable", "模型未启用或无权调用", nil)
	}

	clampedMax := reqMaxTokens
	if clampedMax <= 0 || clampedMax > mp.MaxOutputCap {
		clampedMax = mp.MaxOutputCap
	}

	inPrice := mustDec(mp.SaleInputPts)
	outPrice := mustDec(mp.SaleOutputPts)
	isByok := mp.OwnerTenantID != "" || (inPrice.IsZero() && outPrice.IsZero())
	if isByok {
		return &billingcontract.HoldReceipt{
			HoldID:          "",
			TenantID:        tenantID,
			ReservedPoints:  decimal.Zero,
			ClampedMaxToken: clampedMax,
			IsBYOK:          true,
		}, nil
	}

	if estPromptTokens < 64 {
		estPromptTokens = 64
	}

	var receipt *billingcontract.HoldReceipt
	txErr := s.store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		type walletLock struct {
			Balance string `gorm:"column:balance_points"`
			Frozen  string `gorm:"column:frozen_points"`
		}
		var wl walletLock
		if err := tx.Raw(`
			SELECT balance_points::text AS balance_points, frozen_points::text AS frozen_points
			FROM tenant_wallets WHERE tenant_id = ? FOR UPDATE
		`, tenantID).Scan(&wl).Error; err != nil || wl.Balance == "" {
			return errs.New(http.StatusPaymentRequired, 40201, "err.billing.insufficient_balance", "企业账户可用余额不足", nil)
		}

		bal := mustDec(wl.Balance)
		frz := mustDec(wl.Frozen)
		available := bal.Sub(frz)
		if available.LessThanOrEqual(decimal.Zero) {
			return errs.New(http.StatusPaymentRequired, 40201, "err.billing.insufficient_balance", "企业可用余额 <= ¥0.00，已触发零点熔断保护", nil)
		}

		estInCost := decimal.NewFromInt(int64(estPromptTokens)).Mul(inPrice).Div(oneMillion)
		remainForOut := available.Sub(estInCost)
		if remainForOut.LessThanOrEqual(decimal.Zero) {
			return errs.New(http.StatusPaymentRequired, 40201, "err.billing.insufficient_balance", "可用余额不足以覆盖本次输入预估费用", nil)
		}

		if outPrice.GreaterThan(decimal.Zero) {
			affordableOut := remainForOut.Mul(oneMillion).Div(outPrice).IntPart()
			if affordableOut < 32 {
				return errs.New(http.StatusPaymentRequired, 40201, "err.billing.insufficient_balance", "可用余额过低，请先充值", nil)
			}
			if int(affordableOut) < clampedMax {
				clampedMax = int(affordableOut)
			}
		}

		reserved := estInCost.Add(decimal.NewFromInt(int64(clampedMax)).Mul(outPrice).Div(oneMillion)).Round(6)
		if reserved.GreaterThan(available) {
			reserved = available
		}

		holdID := uuid.NewString()
		expiresAt := time.Now().Add(5 * time.Minute)
		if err := tx.Exec(`
			INSERT INTO wallet_holds (id, tenant_id, user_id, model_id, reserved_points, settled_points, status, expires_at)
			VALUES (?, ?, NULLIF(?, '')::uuid, ?, ?, 0, 'held', ?)
		`, holdID, tenantID, userID, modelID, reserved.StringFixed(6), expiresAt).Error; err != nil {
			return err
		}
		if err := tx.Exec(`
			UPDATE tenant_wallets SET frozen_points = frozen_points + ?, updated_at = NOW() WHERE tenant_id = ?
		`, reserved.StringFixed(6), tenantID).Error; err != nil {
			return err
		}

		receipt = &billingcontract.HoldReceipt{
			HoldID:          holdID,
			TenantID:        tenantID,
			ReservedPoints:  reserved,
			ClampedMaxToken: clampedMax,
			IsBYOK:          false,
		}
		return nil
	})
	if txErr != nil {
		return nil, txErr
	}
	return receipt, nil
}

// Settle executes Phase 2 idempotent settlement (MUST be invoked with context.WithoutCancel).
func (s *Service) Settle(ctx context.Context, in billingcontract.SettleInput) (decimal.Decimal, error) {
	if in.HoldID == "" {
		return decimal.Zero, nil
	}

	settled := decimal.Zero
	err := s.store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		type holdRow struct {
			ID       string `gorm:"column:id"`
			TenantID string `gorm:"column:tenant_id"`
			UserID   string `gorm:"column:user_id"`
			ModelID  string `gorm:"column:model_id"`
			Reserved string `gorm:"column:reserved_points"`
			Settled  string `gorm:"column:settled_points"`
			Status   string `gorm:"column:status"`
		}
		var hr holdRow
		if err := tx.Raw(`
			SELECT id::text AS id, tenant_id::text AS tenant_id, COALESCE(user_id::text, '') AS user_id,
			       model_id::text AS model_id, reserved_points::text AS reserved_points,
			       settled_points::text AS settled_points, status
			FROM wallet_holds WHERE id = ? FOR UPDATE
		`, in.HoldID).Scan(&hr).Error; err != nil || hr.ID == "" {
			return err
		}
		if hr.Status != "held" {
			settled = mustDec(hr.Settled)
			return nil
		}

		var mp modelPriceRow
		_ = tx.Raw(`
			SELECT m.id::text AS id, m.model_code,
			       m.cost_input_yuan::text AS cost_input_yuan, m.cost_output_yuan::text AS cost_output_yuan,
			       COALESCE(b.custom_input_pts, m.sale_input_pts)::text AS sale_input_pts,
			       COALESCE(b.custom_output_pts, m.sale_output_pts)::text AS sale_output_pts
			FROM ai_models m
			LEFT JOIN tenant_model_bindings b ON b.model_id = m.id AND b.tenant_id = ?
			WHERE m.id = ?
		`, hr.TenantID, hr.ModelID).Scan(&mp).Error

		pTok := decimal.NewFromInt(int64(in.PromptTokens))
		cTok := decimal.NewFromInt(int64(in.CompletionTokens))

		saleAmt := pTok.Mul(mustDec(mp.SaleInputPts)).Add(cTok.Mul(mustDec(mp.SaleOutputPts))).Div(oneMillion).Round(6)
		costYuan := pTok.Mul(mustDec(mp.CostInputYuan)).Add(cTok.Mul(mustDec(mp.CostOutputYuan))).Div(oneMillion).Round(6)
		reserved := mustDec(hr.Reserved)

		if err := tx.Exec(`
			UPDATE wallet_holds SET status = 'settled', settled_points = ?, settled_at = NOW() WHERE id = ?
		`, saleAmt.StringFixed(6), hr.ID).Error; err != nil {
			return err
		}
		if err := tx.Exec(`
			UPDATE tenant_wallets
			SET frozen_points = GREATEST(0, frozen_points - ?),
			    balance_points = balance_points - ?,
			    updated_at = NOW()
			WHERE tenant_id = ?
		`, reserved.StringFixed(6), saleAmt.StringFixed(6), hr.TenantID).Error; err != nil {
			return err
		}

		_ = tx.Exec(`
			INSERT INTO llm_usage_logs (id, tenant_id, user_id, hold_id, is_byok, client_kind, model_code, prompt_tokens, completion_tokens, cached_tokens, is_estimated, cost_yuan, sale_points, latency_ms, status)
			VALUES (?, ?, NULLIF(?, '')::uuid, ?, FALSE, 'web', ?, ?, ?, ?, ?, ?, ?, 620, 'succeeded')
		`, uuid.NewString(), hr.TenantID, hr.UserID, hr.ID, mp.ModelCode,
			in.PromptTokens, in.CompletionTokens, in.CachedTokens, in.IsEstimated,
			costYuan.StringFixed(6), saleAmt.StringFixed(6)).Error

		settled = saleAmt
		return nil
	})
	return settled, err
}

func (s *Service) CheckDailyAutomationBudget(ctx context.Context, tenantID string) (bool, error) {
	var limitStr, usedStr string
	_ = s.store.DB.WithContext(ctx).Raw(`SELECT daily_automation_points_limit::text FROM tenants WHERE id = ?`, tenantID).Scan(&limitStr).Error
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT COALESCE(SUM(sale_points), 0)::text FROM llm_usage_logs
		WHERE tenant_id = ? AND created_at >= date_trunc('day', NOW())
	`, tenantID).Scan(&usedStr).Error
	return mustDec(usedStr).LessThan(mustDec(limitStr)), nil
}

func mustDec(s string) decimal.Decimal {
	d, err := decimal.NewFromString(s)
	if err != nil {
		return decimal.Zero
	}
	return d
}
