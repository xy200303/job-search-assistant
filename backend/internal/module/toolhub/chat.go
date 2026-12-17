package toolhub

import (
	"context"
	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	tc "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"strings"
)

func careerAllowed(p *middleware.Principal, sp tc.ToolSpec) bool {
	switch sp.Code {
	case tc.ToolAskUser:
		return true
	case tc.ToolSandboxList, tc.ToolSandboxRead, tc.ToolSandboxWrite, tc.ToolSandboxExec, tc.ToolSendFile:
		return hasToolPerm(p, []string{"career.sandbox.invoke"})
	default:
		return sp.SourceKind == "remote_mcp" && strings.HasPrefix(sp.Code, "mcp_") && hasToolPerm(p, []string{"workspace.connector.read"}) && hasToolPerm(p, sp.Perms)
	}
}

func (r *Runtime) RunChatTool(ctx context.Context, in tc.ChatInvocation) (any, error) {
	if in.Principal == nil || in.Principal.UserID == "" || in.TenantID == "" || in.Principal.TenantID != in.TenantID || in.SessionID == "" || in.Code == tc.ToolCallTool {
		return nil, errs.ErrForbidden
	}
	if in.Mode != "workspace_edit" && in.Mode != "confirm" && in.Mode != "readonly" {
		return nil, errs.ErrForbidden
	}
	if strings.HasPrefix(in.Code, "mcp_") && (in.Mode == "readonly" || !hasToolPerm(in.Principal, []string{"workspace.connector.read"})) {
		return nil, errs.ErrForbidden
	}
	if in.Code == tc.ToolSearchTools {
		if in.Mode == "readonly" || !hasToolPerm(in.Principal, []string{"workspace.connector.read"}) {
			return nil, errs.ErrForbidden
		}
		in.Args = map[string]any{"domain": "connector", "query": in.Args["query"], "detail": true}
	}
	return r.Run(ctx, Invocation{Career: true, TraceID: in.TraceID, TenantID: in.TenantID, UserID: in.Principal.UserID, SessionID: in.SessionID, Principal: in.Principal, PermMode: in.Mode, Code: in.Code, Args: in.Args, OnAsk: in.Ask, OnConfirm: in.Confirm, OnDeliverable: in.Deliver})
}
