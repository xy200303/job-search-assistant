package toolhub

import (
	"context"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	mc "gitee.com/etvec/aether-pm-hub/backend/internal/module/mcphub/contract"
	tc "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
)

type testChatBox struct {
	sandbox.Backend
	calls             int
	tenant, user, cmd string
}

func (*testChatBox) Enabled() bool { return true }
func (b *testChatBox) Exec(_ context.Context, tenant, user, cmd string, _ time.Duration) (*sandbox.ExecResult, error) {
	b.calls++
	b.tenant, b.user, b.cmd = tenant, user, cmd
	return &sandbox.ExecResult{Stdout: "4"}, nil
}

func TestCareerSandboxExecution(t *testing.T) {
	box := &testChatBox{}
	rt := NewRuntime(nil, nil, nil, nil).WithSandbox(box, nil)
	p := &middleware.Principal{TenantID: "tenant", UserID: "user", Permissions: map[string]struct{}{"career.sandbox.invoke": {}}}
	in := tc.ChatInvocation{TenantID: "tenant", SessionID: "s", Principal: p, Code: tc.ToolSandboxExec, Args: map[string]any{"command": "print(2+2)", "user_id": "other"}, Confirm: func(tc.ConfirmPrompt) { t.Fatal("sandbox requested approval") }}
	for _, mode := range []string{"workspace_edit", "confirm"} {
		in.Mode = mode
		if _, err := rt.RunChatTool(t.Context(), in); err != nil || box.user != "user" || box.tenant != "tenant" || box.cmd != "print(2+2)" {
			t.Fatal(err)
		}
	}
	for _, mode := range []string{"readonly", "unknown"} {
		in.Mode = mode
		if _, err := rt.RunChatTool(t.Context(), in); err == nil {
			t.Fatalf("accepted %s", mode)
		}
	}
	in.Mode = "workspace_edit"
	in.TenantID = "other"
	if _, err := rt.RunChatTool(t.Context(), in); err == nil {
		t.Fatal("cross tenant")
	}
	in.TenantID = "tenant"
	p.Permissions = nil
	if _, err := rt.RunChatTool(t.Context(), in); err == nil {
		t.Fatal("missing permission")
	}
	p.IsSuperAdmin = true
	for _, name := range []string{tc.ToolCallTool, tc.ToolDesktopListDir, tc.ToolPropArrears, tc.ToolWebFetch} {
		in.Code = name
		if _, err := rt.RunChatTool(t.Context(), in); err == nil {
			t.Fatal(name)
		}
	}
	if box.calls != 2 {
		t.Fatal(box.calls)
	}
}

type chatConnector struct {
	mc.Service
	calls int
}

func (*chatConnector) ListDynamicTools(context.Context, string) ([]mc.DiscoveredTool, error) {
	return []mc.DiscoveredTool{{ServerCode: "demo", Name: "update", Title: "update"}}, nil
}
func (c *chatConnector) CallRemoteTool(context.Context, mc.CallInput) (any, error) {
	c.calls++
	return true, nil
}

func TestCareerInteractiveDecisions(t *testing.T) {
	connector := &chatConnector{}
	rt := NewRuntime(nil, nil, nil, nil).WithMCPHub(connector)
	in := tc.ChatInvocation{TenantID: "t", SessionID: "s", Principal: &middleware.Principal{TenantID: "t", UserID: "u", IsSuperAdmin: true}, Mode: "workspace_edit", Code: "mcp__demo__update"}
	for _, approve := range []bool{false, true} {
		in.Confirm = func(p tc.ConfirmPrompt) {
			resolve := func(user string) error {
				return rt.ResolveConfirm(t.Context(), "t", user, "", p.TicketID, ConfirmDecision{Approved: approve})
			}
			if resolve("other") == nil || resolve("u") != nil || resolve("u") == nil {
				t.Fatal("invalid ticket ownership or replay")
			}
		}
		if _, err := rt.RunChatTool(t.Context(), in); (err == nil) != approve {
			t.Fatal(err)
		}
	}
	if connector.calls != 1 {
		t.Fatal(connector.calls)
	}
	in.Code = tc.ToolAskUser
	in.Args = map[string]any{"questions": []any{map[string]any{"question": "City?", "options": []any{"A", "B"}}}}
	in.Ask = func(p tc.AskPrompt) {
		if rt.ResolveAsk("t", "other", p.AskID, AskDecision{}) == nil {
			t.Fatal("cross-user resolution")
		}
		if err := rt.ResolveAsk("t", "u", p.AskID, AskDecision{Answers: map[string]string{"q1": "A"}}); err != nil {
			t.Fatal(err)
		}
	}
	res, err := rt.RunChatTool(t.Context(), in)
	if err != nil || res.(map[string]any)["answers"].(map[string]string)["q1"] != "A" {
		t.Fatal(res, err)
	}
}
