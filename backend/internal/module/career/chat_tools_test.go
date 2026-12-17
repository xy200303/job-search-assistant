package career

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	agent "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	files "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	tc "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"github.com/gin-gonic/gin"
)

type toolModel struct{ inputs []agent.ScopedTurnInput }

func (m *toolModel) RunScopedTurn(_ context.Context, in agent.ScopedTurnInput) (*agent.ScopedTurnResult, error) {
	m.inputs = append(m.inputs, in)
	messages := []string{`{"tool":"assistant_ask_user","args":{"questions":[{"question":"city","options":["A","B"]}]}}`, `{"tool":"sandbox_exec","args":{"command":"echo 4"}}`, `{"tool":"assistant_send_file","args":{"path":"out/a.txt"}}`, `{"answer":"ok"}`}
	return &agent.ScopedTurnResult{Text: messages[len(m.inputs)-1]}, nil
}

type testChatTools struct{}

func (testChatTools) SandboxEnabled() bool { return true }
func (testChatTools) RunChatTool(_ context.Context, in tc.ChatInvocation) (any, error) {
	switch in.Code {
	case tc.ToolAskUser:
		in.Ask(tc.AskPrompt{AskID: "question"})
		return "city answer", nil
	case tc.ToolSandboxExec:
		return map[string]any{"exit_code": 0, "stdout": "4"}, nil
	case tc.ToolSendFile:
		in.Deliver(tc.DeliverableNotice{FileID: "output", Name: "a.txt", SignedURL: "secret"})
		return "secret", nil
	}
	return nil, invalidDecision()
}

type ownerFiles struct{ files.Service }

func (ownerFiles) ListSandboxWorkspace(_ context.Context, tenant, user, dir string) ([]files.SandboxFile, error) {
	if user != "me" || tenant != "tenant" || dir != "files" {
		return nil, chatInvalid()
	}
	return []files.SandboxFile{{Path: "files/a.txt", Name: "a.txt", SignedURL: "secret"}}, nil
}
func TestChatToolSequence(t *testing.T) {
	model := &toolModel{}
	s := Service{coach: model, tools: testChatTools{}, files: ownerFiles{}}
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest("POST", "/", nil)
	input := chatInput{Consent: true, Text: "test", ID: "chat", Mode: "workspace_edit", Interactive: true, stream: &chatStream{request: c}, principal: &middleware.Principal{UserID: "me", TenantID: "tenant", Permissions: map[string]struct{}{"career.sandbox.invoke": {}}}}
	ctx := t.Context()
	for _, p := range []string{"files/unknown", "../files/a.txt", "other/files/a.txt"} {
		input.Paths = []string{p}
		if _, e := s.chatAttachments(ctx, "tenant", "me", input); e == nil {
			t.Fatal(p)
		}
	}
	input.Paths = []string{"files/a.txt"}
	if f, e := s.chatAttachments(ctx, "tenant", "me", input); e != nil || len(f) != 1 || f[0].URL != "" {
		t.Fatal(f, e)
	}
	out, err := s.chatTurn(ctx, "tenant", "me", nil, input)
	if err != nil || len(out.Steps) != 3 || len(out.Files) != 1 || out.Files[0].URL != "" || out.Files[0].ID != "output" || out.Content != "ok" {
		t.Fatal(out, err)
	}
	wire := w.Body.String()
	if strings.Count(wire, "step_result") != 3 || !strings.Contains(wire, "question") || strings.Contains(wire, "secret") {
		t.Fatal(wire)
	}
	var text string
	for _, msg := range model.inputs[3].Messages {
		text += msg.Content
	}
	if !strings.Contains(text, "city answer") || !strings.Contains(text, "files/a.txt") || strings.Contains(text, "secret") {
		t.Fatal(text)
	}
}

type commandModel struct {
	calls int
	after string
}

func (m *commandModel) RunScopedTurn(_ context.Context, in agent.ScopedTurnInput) (*agent.ScopedTurnResult, error) {
	m.calls++
	raw := m.after
	if m.calls == 1 {
		raw = `{"tool":"sandbox_exec","args":{"command":"echo 4"}}`
	}
	if err := in.OnTextDelta(raw); err != nil {
		return nil, err
	}
	return &agent.ScopedTurnResult{Text: raw}, nil
}

func TestCommandReceiptSurvivesInvalidSummary(t *testing.T) {
	for _, summary := range []string{"", "plain text", `{"answer":"bad\z"}`, `{"answer":"truncated`, `{"tool":"exec","args":{}}`} {
		model := &commandModel{after: summary}
		s := Service{coach: model, tools: testChatTools{}}
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/", nil)
		input := chatInput{Consent: true, Text: "run", ID: "chat", Mode: "workspace_edit", Interactive: true, stream: &chatStream{request: c}, principal: &middleware.Principal{UserID: "me", TenantID: "tenant", Permissions: map[string]struct{}{"career.sandbox.invoke": {}}}}
		reply, err := s.chatTurn(t.Context(), "tenant", "me", nil, input)
		if err != nil || !reply.ToolOnly || len(reply.Steps) != 1 || reply.Steps[0].ExitCode == nil || *reply.Steps[0].ExitCode != 0 || !strings.Contains(reply.Content, "\n4\n") || model.calls != 2 {
			t.Fatal(summary, reply, err)
		}
		if strings.Count(w.Body.String(), "step_start") != 1 || !strings.Contains(w.Body.String(), `"exit_code":0`) {
			t.Fatal(w.Body.String())
		}
	}
}

func TestCommandAnswerBoundaries(t *testing.T) {
	wrap := func(body string) string { return "\x60\x60\x60json\n" + body + "\n\x60\x60\x60" }
	if d, err := decodeDecision(wrap(`{"answer":"result"}`), false); err != nil || d.Answer != "result" {
		t.Fatal(d, err)
	}
	if _, err := decodeDecision(wrap(`{"tool":"sandbox_exec","args":{"command":"echo 4"}}`), true); err == nil {
		t.Fatal("executed fenced text")
	}
	if _, err := (chatMessage{}).afterInvalidAnswer(invalidDecision()); err == nil {
		t.Fatal("no tool executed")
	}
	rc := 1
	r := chatMessage{Steps: []chatStep{{ExitCode: &rc, Failed: true, preview: "failed\n\x60\x60\x60\n# unsafe"}}}
	if _, err := r.afterInvalidAnswer(context.Canceled); err != context.Canceled {
		t.Fatal("ignored cancellation")
	}
	got, err := r.afterInvalidAnswer(invalidDecision())
	if err != nil || !got.Steps[0].Failed || !strings.HasPrefix(got.Content, "\x60\x60\x60\x60text") {
		t.Fatal(got, err)
	}
}
