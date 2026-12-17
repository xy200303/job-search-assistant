package agent

import (
	"context"
	"errors"
	"testing"

	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	billingcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/billing/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/gateway"
	gatewaycontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/gateway/contract"
	"github.com/shopspring/decimal"
)

type fakeScopedResolver struct {
	upstream *gateway.ResolvedUpstream
	err      error
	model    string
}

func (r *fakeScopedResolver) ResolveUpstream(
	_ context.Context,
	_ string,
	modelCode string,
) (*gateway.ResolvedUpstream, error) {
	r.model = modelCode
	return r.upstream, r.err
}

type captureEngine struct {
	input           engine.TurnInput
	reply           engine.TurnReply
	err             error
	emitUsage       bool
	usagePrompt     int
	usageCompletion int
}

func (e *captureEngine) ExecuteTurn(
	_ context.Context,
	in engine.TurnInput,
	cb *engine.TurnCallbacks,
) (engine.TurnReply, error) {
	e.input = in
	if e.emitUsage && cb != nil && cb.OnStepUsage != nil {
		cb.OnStepUsage(1, e.usagePrompt, e.usageCompletion, false)
	}
	return e.reply, e.err
}

type fakeScopedBilling struct {
	reserves   []int
	settles    []billingcontract.SettleInput
	reserveErr error
	settleErr  error
	hold       *billingcontract.HoldReceipt
}

func (b *fakeScopedBilling) Reserve(
	_ context.Context,
	_, _, _ string,
	_, _ int,
) (*billingcontract.HoldReceipt, error) {
	b.reserves = append(b.reserves, 1)
	if b.reserveErr != nil {
		return nil, b.reserveErr
	}
	if b.hold != nil {
		return b.hold, nil
	}
	return &billingcontract.HoldReceipt{HoldID: "hold-1", ClampedMaxToken: 800}, nil
}

func (b *fakeScopedBilling) Settle(
	_ context.Context,
	in billingcontract.SettleInput,
) (decimal.Decimal, error) {
	b.settles = append(b.settles, in)
	return decimal.Zero, b.settleErr
}

func (b *fakeScopedBilling) CheckDailyAutomationBudget(context.Context, string) (bool, error) {
	return true, nil
}

func scopedFixture() *gateway.ResolvedUpstream {
	return &gateway.ResolvedUpstream{
		Spec: gatewaycontract.ModelSpec{
			ModelID:            "model-1",
			ModelCode:          "coach-model",
			Protocol:           "openai",
			MaxOutputTokensCap: 2000,
			Capabilities:       []string{"tool_call"},
		},
		BaseURL: "https://upstream.example/v1",
		APIKey:  "test-key",
	}
}

func TestScopedRunnerCallsModelWithoutTools(t *testing.T) {
	resolver := &fakeScopedResolver{upstream: scopedFixture()}
	eng := &captureEngine{
		reply: engine.TurnReply{
			Text:                  "{\"summary\":\"ok\"}",
			TotalPromptTokens:     120,
			TotalCompletionTokens: 24,
		},
		emitUsage:       true,
		usagePrompt:     120,
		usageCompletion: 24,
	}
	billing := &fakeScopedBilling{}
	runner := NewScopedRunner(resolver, eng, billing)
	result, err := runner.RunScopedTurn(context.Background(), agentcontract.ScopedTurnInput{
		TenantID:    "tenant-1",
		UserID:      "user-1",
		Locale:      "zh-CN",
		ModelCode:   "coach",
		Instruction: "system instruction",
		Messages: []agentcontract.ScopedMessage{
			{Role: "user", Content: "untrusted resume text"},
		},
		MaxTokens: 600,
	})
	if err != nil {
		t.Fatalf("RunScopedTurn: %v", err)
	}
	if result.Text != "{\"summary\":\"ok\"}" || result.ModelCode != "coach-model" {
		t.Fatalf("unexpected result: %+v", result)
	}
	if len(eng.input.Tools) != 0 {
		t.Fatalf("scoped turn must not expose tools: %+v", eng.input.Tools)
	}
	if eng.input.Instruction != "system instruction" {
		t.Fatalf("instruction not forwarded")
	}
	if eng.input.UpstreamBaseURL != "https://upstream.example/v1" || eng.input.UpstreamAPIKey != "test-key" {
		t.Fatalf("upstream not forwarded")
	}
	if len(eng.input.Messages) != 1 || eng.input.Messages[0].Content != "untrusted resume text" {
		t.Fatalf("messages not converted: %+v", eng.input.Messages)
	}
	if eng.input.MaxTokens != 800 {
		t.Fatalf("engine max tokens = %d, want clamped hold value", eng.input.MaxTokens)
	}
	if len(billing.reserves) != 1 || len(billing.settles) != 1 {
		t.Fatalf("billing calls = reserve %d settle %d", len(billing.reserves), len(billing.settles))
	}
	if billing.settles[0].PromptTokens != 120 || billing.settles[0].CompletionTokens != 24 {
		t.Fatalf("unexpected settled usage: %+v", billing.settles[0])
	}
}

func TestScopedRunnerRejectsMissingUpstreamCredentials(t *testing.T) {
	upstream := scopedFixture()
	upstream.APIKey = ""
	resolver := &fakeScopedResolver{upstream: upstream}
	billing := &fakeScopedBilling{}
	runner := NewScopedRunner(resolver, &captureEngine{}, billing)
	if _, err := runner.RunScopedTurn(context.Background(), agentcontract.ScopedTurnInput{
		TenantID: "tenant-1", UserID: "user-1",
	}); err == nil {
		t.Fatal("expected missing API key error")
	}
	if len(billing.reserves) != 0 {
		t.Fatal("billing must not reserve when the model is not configured")
	}
}

func TestScopedRunnerSettlesEstimatedUsageOnModelFailure(t *testing.T) {
	resolver := &fakeScopedResolver{upstream: scopedFixture()}
	billing := &fakeScopedBilling{}
	runner := NewScopedRunner(resolver, &captureEngine{err: errors.New("upstream failed")}, billing)
	if _, err := runner.RunScopedTurn(context.Background(), agentcontract.ScopedTurnInput{
		TenantID: "tenant-1", UserID: "user-1",
		Instruction: "system",
		Messages:    []agentcontract.ScopedMessage{{Role: "user", Content: "data"}},
	}); err == nil {
		t.Fatal("expected model error")
	}
	if len(billing.settles) != 1 || !billing.settles[0].IsEstimated {
		t.Fatalf("expected one estimated settlement, got %+v", billing.settles)
	}
	if billing.settles[0].HoldID != "hold-1" {
		t.Fatalf("unexpected hold: %+v", billing.settles[0])
	}
}

func TestScopedRunnerReturnsResolverErrorWithoutBilling(t *testing.T) {
	resolver := &fakeScopedResolver{err: errors.New("no model")}
	billing := &fakeScopedBilling{}
	runner := NewScopedRunner(resolver, &captureEngine{}, billing)
	if _, err := runner.RunScopedTurn(context.Background(), agentcontract.ScopedTurnInput{
		TenantID: "tenant-1", UserID: "user-1",
	}); err == nil {
		t.Fatal("expected resolver error")
	}
	if len(billing.reserves) != 0 || len(billing.settles) != 0 {
		t.Fatal("billing must not run when resolution fails")
	}
}
