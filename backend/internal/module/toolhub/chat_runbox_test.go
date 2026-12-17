package toolhub

import (
	"os"
	"runtime"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	tc "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
	"github.com/google/uuid"
)

// Use only a disposable local Runbox, never the configured production workspace.
func TestChatLocalRunbox(t *testing.T) {
	key := os.Getenv("CAREER_LOCAL_RUNBOX_KEY")
	if key == "" {
		t.Skip("requires disposable Runbox on 127.0.0.1:18099")
	}
	ctx := t.Context()
	box := sandbox.NewRunbox("http://127.0.0.1:18099", key)
	rt := NewRuntime(nil, nil, nil, nil).WithSandbox(box, nil)
	tenant, user := uuid.NewString(), uuid.NewString()
	name, err := box.SaveFile(ctx, tenant, user, "hello.txt", strings.NewReader("hello"), 5)
	if err != nil {
		t.Fatal(err)
	}
	list, err := box.List(ctx, tenant, user, "files")
	if err != nil || len(list) != 1 || list[0].Path != name {
		t.Fatal(list, err)
	}
	in := tc.ChatInvocation{TenantID: tenant, SessionID: uuid.NewString(), Principal: &middleware.Principal{TenantID: tenant, UserID: user, Permissions: map[string]struct{}{"career.sandbox.invoke": {}}}, Mode: "workspace_edit", Code: tc.ToolSandboxExec, Confirm: func(tc.ConfirmPrompt) { t.Fatal("unexpected command approval") }}
	command := "cat files/hello.txt > out/result.txt && echo ok"
	if runtime.GOOS == "windows" {
		command = "type files\\hello.txt > out\\result.txt && echo ok"
	}
	in.Args = map[string]any{"command": command}
	value, err := rt.RunChatTool(ctx, in)
	if err != nil || value.(map[string]any)["exit_code"] != 0 {
		t.Fatal(value, err)
	}
	in.Code = tc.ToolSandboxRead
	in.Args = map[string]any{"path": "out/result.txt"}
	value, err = rt.RunChatTool(ctx, in)
	if err != nil || strings.TrimSpace(value.(map[string]any)["content"].(string)) != "hello" {
		t.Fatal(value, err)
	}
	in.Principal.UserID = uuid.NewString()
	if _, err = rt.RunChatTool(ctx, in); err == nil {
		t.Fatal("other principal read the output")
	}
}
