package career

import (
	"context"
	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	"testing"
)

type chatRecorder struct {
	calls []agentcontract.ScopedTurnInput
}

func (runner *chatRecorder) RunScopedTurn(_ context.Context, input agentcontract.ScopedTurnInput) (*agentcontract.ScopedTurnResult, error) {
	runner.calls = append(runner.calls, input)
	return &agentcontract.ScopedTurnResult{Text: `{"answer":"请说明目标城市"}`}, nil
}

func TestChatScopeAndConsent(test *testing.T) {
	runner := &chatRecorder{}
	service := Service{coach: runner}
	input := chatInput{Text: "转行"}
	if _, err := service.chatTurn(context.Background(), "tenant", "user", nil, input); err == nil || len(runner.calls) != 0 {
		test.Fatal("unapproved call")
	}
	input.Consent = true
	history := []chatMessage{{Role: "user", Content: "数据分析"}, {Role: "assistant", Content: "希望在哪个行业？"}}
	answer, err := service.chatTurn(context.Background(), "tenant", "user", history, input)
	if err != nil || answer.Content == "" || answer.Role != "assistant" || answer.JobSearch != nil || len(runner.calls) != 1 {
		test.Fatal(err)
	}
	turn := runner.calls[0]
	if turn.TenantID != "tenant" || turn.UserID != "user" || len(turn.Messages) != 3 || turn.Messages[1].Role != "assistant" {
		test.Fatal("lost context")
	}
}

func TestChatDecisionBoundary(test *testing.T) {
	for _, raw := range []string{`{"tool":"mcp","query":"test"}`, `{"tool":"search_jobs","query":"开发","user_id":"other"}`, `{"answer":"yes","tool":"exec"}`, `{"answer":""}`, `{}{} `} {
		if _, err := decodeDecision(raw, true); err == nil {
			test.Fatal(raw)
		}
	}
	search := `{"tool":"search_jobs","query":"开发"}`
	if _, err := decodeDecision(search, true); err != nil {
		test.Fatal(err)
	}
	if _, err := decodeDecision(search, false); err == nil {
		test.Fatal("recursive tool")
	}
}
