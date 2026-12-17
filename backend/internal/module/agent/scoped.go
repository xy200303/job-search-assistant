package agent

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	billingcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/billing/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/gateway"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
)

const defaultScopedMaxTokens = 1536

// ScopedModelResolver resolves a tenant model into a concrete upstream.
type ScopedModelResolver interface {
	ResolveUpstream(ctx context.Context, tenantID string, requestedModelCode string) (*gateway.ResolvedUpstream, error)
}

// ScopedRunner executes tool-free model turns for bounded features such as career coaching.
// Every turn uses the normal model gateway, billing reservation and settlement path.
type ScopedRunner struct {
	resolver ScopedModelResolver
	engine   engine.Engine
	billing  billingcontract.Service
}

var _ agentcontract.ScopedTurnService = (*ScopedRunner)(nil)

func NewScopedRunner(
	resolver ScopedModelResolver,
	eng engine.Engine,
	bill billingcontract.Service,
) *ScopedRunner {
	return &ScopedRunner{resolver: resolver, engine: eng, billing: bill}
}

func (s *ScopedRunner) RunScopedTurn(
	ctx context.Context,
	in agentcontract.ScopedTurnInput,
) (*agentcontract.ScopedTurnResult, error) {
	up, err := s.resolver.ResolveUpstream(ctx, in.TenantID, in.ModelCode)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(up.APIKey) == "" || !strings.HasPrefix(up.BaseURL, "http") {
		return nil, errs.New(400, 40021, "err.model.key_missing", "当前模型接入点尚未配置有效的 API 地址或 API Key，请前往「管理后台 → Agent管理 → 模型管理」完成配置", nil)
	}

	maxTokens := in.MaxTokens
	if maxTokens <= 0 {
		maxTokens = defaultScopedMaxTokens
	}
	estPrompt := estimateScopedPromptTokens(in)
	hold, err := s.billing.Reserve(ctx, in.TenantID, in.UserID, up.Spec.ModelID, estPrompt, maxTokens)
	if err != nil {
		return nil, err
	}

	var settled atomic.Bool
	var settleMu sync.Mutex
	settle := func(promptTokens, completionTokens int, estimated bool) {
		if !settled.CompareAndSwap(false, true) {
			return
		}
		settleMu.Lock()
		defer settleMu.Unlock()
		settleCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		_, _ = s.billing.Settle(settleCtx, billingcontract.SettleInput{
			HoldID:           hold.HoldID,
			PromptTokens:     promptTokens,
			CompletionTokens: completionTokens,
			IsEstimated:      estimated,
		})
	}
	defer func() {
		if !settled.Load() {
			settle(estPrompt, estimateScopedCompletionTokens(in), true)
		}
	}()

	history := make([]engine.HistoryMessage, 0, len(in.Messages))
	for _, message := range in.Messages {
		history = append(history, engine.HistoryMessage{
			Role:    message.Role,
			Content: message.Content,
		})
	}
	engineMaxTokens := hold.ClampedMaxToken
	if engineMaxTokens <= 0 {
		engineMaxTokens = maxTokens
	}
	reply, err := s.engine.ExecuteTurn(ctx, engine.TurnInput{
		TraceID:         in.TraceID,
		TenantID:        in.TenantID,
		UserID:          in.UserID,
		Locale:          in.Locale,
		Instruction:     in.Instruction,
		Messages:        history,
		Protocol:        up.Spec.Protocol,
		UpstreamBaseURL: up.BaseURL,
		UpstreamAPIKey:  up.APIKey,
		ModelCode:       up.Spec.ModelCode,
		MaxTokens:       engineMaxTokens,
		Capabilities:    up.Spec.Capabilities,
		Tools:           nil,
	}, &engine.TurnCallbacks{
		OnTextDelta: in.OnTextDelta,
		OnStepUsage: func(_ int, promptTokens, completionTokens int, _ bool) {
			settle(promptTokens, completionTokens, false)
		},
	})
	if err != nil {
		return nil, err
	}
	if !settled.Load() {
		promptTokens := reply.TotalPromptTokens
		completionTokens := reply.TotalCompletionTokens
		estimated := false
		if promptTokens <= 0 {
			promptTokens = estPrompt
			estimated = true
		}
		if completionTokens <= 0 {
			completionTokens = estimateScopedCompletionTokens(in)
			estimated = true
		}
		settle(promptTokens, completionTokens, estimated)
	}
	return &agentcontract.ScopedTurnResult{
		Text:                  reply.Text,
		ModelCode:             up.Spec.ModelCode,
		TotalPromptTokens:     reply.TotalPromptTokens,
		TotalCompletionTokens: reply.TotalCompletionTokens,
	}, nil
}

func estimateScopedPromptTokens(in agentcontract.ScopedTurnInput) int {
	total := 96 + utf8.RuneCountInString(in.Instruction)
	for _, message := range in.Messages {
		total += utf8.RuneCountInString(message.Content) + 16
	}
	return max(96, total)
}

func estimateScopedCompletionTokens(in agentcontract.ScopedTurnInput) int {
	return max(64, min(512, utf8.RuneCountInString(in.Instruction)/4))
}
