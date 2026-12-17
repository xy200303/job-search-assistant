package contract

import (
	"context"

	"github.com/shopspring/decimal"
)

// HoldReceipt represents a pre-frozen compute points reservation (`wallet_holds`).
// All monetary and points values strictly use shopspring/decimal (float32/float64 forbidden).
type HoldReceipt struct {
	HoldID          string          `json:"hold_id"`
	TenantID        string          `json:"tenant_id"`
	ReservedPoints  decimal.Decimal `json:"reserved_points"`
	ClampedMaxToken int             `json:"clamped_max_tokens"`
	IsBYOK          bool            `json:"is_byok"`
}

type SettleInput struct {
	HoldID           string
	SessionID        string
	ClientKind       string
	LatencyMs        int
	PromptTokens     int
	CompletionTokens int
	CachedTokens     int
	IsEstimated      bool
}

// Service enforces two-phase Reserve-and-Settle anti-overdraft streaming billing.
type Service interface {
	Reserve(ctx context.Context, tenantID, userID, modelID string, estPromptTokens, reqMaxTokens int) (*HoldReceipt, error)
	// Settle MUST be called with context.WithoutCancel(ctx) so client disconnects still settle accurately.
	Settle(ctx context.Context, in SettleInput) (settledPoints decimal.Decimal, err error)
	CheckDailyAutomationBudget(ctx context.Context, tenantID string) (withinBudget bool, err error)
}
