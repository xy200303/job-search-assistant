package contract

import (
	"context"

	"github.com/shopspring/decimal"
)

type BidSimulationInput struct {
	GrossAreaSqm       decimal.Decimal `json:"gross_area_sqm"`
	MonthlyFeePerSqm   decimal.Decimal `json:"monthly_fee_per_sqm"`
	ExpectedCollectPct decimal.Decimal `json:"expected_collect_pct"`
	StaffCount         int             `json:"staff_count"`
}

type BidSimulationOutput struct {
	AnnualRevenueYuan decimal.Decimal `json:"annual_revenue_yuan"`
	NetMarginPct      decimal.Decimal `json:"net_margin_pct"`
}

// Service provides deterministic property bid/fee financial calculation tools (built-in Cloud MCP, zero CRUD tables).
type Service interface {
	SimulateBidProfit(ctx context.Context, in BidSimulationInput) (*BidSimulationOutput, error)
}
