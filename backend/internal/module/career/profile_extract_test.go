package career

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
)

type draftModel struct {
	input  agentcontract.ScopedTurnInput
	output string
}

func (model *draftModel) RunScopedTurn(_ context.Context, input agentcontract.ScopedTurnInput) (*agentcontract.ScopedTurnResult, error) {
	model.input = input
	return &agentcontract.ScopedTurnResult{Text: model.output}, nil
}

func TestExtractProfileDraft(t *testing.T) {
	model := &draftModel{output: `{"details":{"work":[{"name":"示例公司","role":"实习生"}]}}`}
	service := Service{coach: model, skillsDir: filepath.Join("..", "..", "..", "..", "skills", "resume")}
	text := "示例公司 实习生 13900000000 test@example.org"
	draft, err := service.extractDraft(context.Background(), "tenant", "user", text)
	if err != nil || len(draft.Details.Work) != 1 {
		t.Fatalf("expected supported draft: %v", err)
	}
	if model.input.UserID != "user" || model.input.TenantID != "tenant" || strings.Contains(model.input.Messages[0].Content, "13900000000") || strings.Contains(model.input.Messages[0].Content, "test@example.org") {
		t.Fatal("scope or contact redaction")
	}
	for _, invalid := range []string{`{"details":{"projects":[{"name":"不存在"}]}}`, `{"details":{"social":[{"account":"fake"}]}}`, `{"details":{}}`, `not json`} {
		model.output = invalid
		if _, err := service.extractDraft(context.Background(), "tenant", "user", text); err == nil {
			t.Fatal("accepted unsupported draft")
		}
	}
}
