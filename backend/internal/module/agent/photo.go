package agent

import (
	"context"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	billingcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/billing/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
)

func (service *Service) AdvisePortrait(ctx context.Context, tenant, user, client, stats string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 55*time.Second)
	defer cancel()
	upstream, err := service.gateway.ResolveUpstream(ctx, tenant, "")
	if err != nil {
		return "", err
	}
	failed := errs.New(502, 50241, "resume.photoFailed", "AI 调光失败，请重试或保留原图", nil)
	if upstream.APIKey == "" {
		return "", failed
	}
	hold, err := service.billing.Reserve(ctx, tenant, user, upstream.Spec.ModelID, 384, 1024)
	if err != nil {
		return "", err
	}
	started := time.Now()
	reply, runErr := service.engine.ExecuteTurn(ctx, engine.TurnInput{
		TenantID: tenant, UserID: user, ModelCode: upstream.Spec.ModelCode, Protocol: upstream.Spec.Protocol,
		UpstreamBaseURL: upstream.BaseURL, UpstreamAPIKey: upstream.APIKey, Capabilities: upstream.Spec.Capabilities, MaxTokens: hold.ClampedMaxToken,
		Instruction: `你是简历证件照调光师。仅根据 RGB 均值、中央亮度（0-255）和从暗到亮八区间像素百分比给出自然的微调。保护高光，避免偏色和过曝。仅返回 JSON 对象，包含四个数值 brightness（整体亮度增量 -28 到 28），contrast（以128为中心的对比度百分比增量 -20 到 20），warmth（红加蓝减 -14 到 14），shadows（暗部提亮 0 到 30）。不要输出解释。`,
		Messages:    []engine.HistoryMessage{{Role: "user", Content: stats}},
	}, &engine.TurnCallbacks{})
	if hold.HoldID != "" {
		settleCtx, finish := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer finish()
		_, err = service.billing.Settle(settleCtx, billingcontract.SettleInput{HoldID: hold.HoldID, ClientKind: client, LatencyMs: max(1, int(time.Since(started).Milliseconds())), PromptTokens: reply.TotalPromptTokens, CompletionTokens: reply.TotalCompletionTokens})
	}
	if runErr != nil || err != nil {
		return "", failed
	}
	return reply.Text, nil
}
