package propcalc

import (
	"context"

	propcalccontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/propcalc/contract"
	"github.com/shopspring/decimal"
)

var (
	decTwelve  = decimal.NewFromInt(12)
	decHundred = decimal.NewFromInt(100)
	// Standard property staffing & ops cost assumptions per staff/sqm (deterministic decimal math, zero float)
	annualCostPerStaff = decimal.NewFromInt(78000)
	annualMaintPerSqm  = decimal.RequireFromString("3.60")
	taxAndOverheadRate = decimal.RequireFromString("0.068")
)

type Service struct{}

var _ propcalccontract.Service = (*Service)(nil)

func NewService() *Service {
	return &Service{}
}

func (s *Service) SimulateBidProfit(_ context.Context, in propcalccontract.BidSimulationInput) (*propcalccontract.BidSimulationOutput, error) {
	if in.GrossAreaSqm.LessThanOrEqual(decimal.Zero) || in.MonthlyFeePerSqm.LessThanOrEqual(decimal.Zero) {
		return &propcalccontract.BidSimulationOutput{
			AnnualRevenueYuan: decimal.Zero,
			NetMarginPct:      decimal.Zero,
		}, nil
	}
	collectRatio := in.ExpectedCollectPct.Div(decHundred)
	if collectRatio.LessThanOrEqual(decimal.Zero) || collectRatio.GreaterThan(decimal.NewFromInt(1)) {
		collectRatio = decimal.NewFromFloat(0.88)
	}
	grossAnnual := in.GrossAreaSqm.Mul(in.MonthlyFeePerSqm).Mul(decTwelve)
	collectedRevenue := grossAnnual.Mul(collectRatio).Round(2)

	staffCost := annualCostPerStaff.Mul(decimal.NewFromInt(int64(max(0, in.StaffCount))))
	maintCost := in.GrossAreaSqm.Mul(annualMaintPerSqm)
	taxCost := collectedRevenue.Mul(taxAndOverheadRate)
	totalCost := staffCost.Add(maintCost).Add(taxCost)

	netProfit := collectedRevenue.Sub(totalCost)
	var marginPct decimal.Decimal
	if collectedRevenue.GreaterThan(decimal.Zero) {
		marginPct = netProfit.Div(collectedRevenue).Mul(decHundred).Round(2)
	}
	return &propcalccontract.BidSimulationOutput{
		AnnualRevenueYuan: collectedRevenue,
		NetMarginPct:      marginPct,
	}, nil
}
