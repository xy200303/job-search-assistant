package contract

import (
	"context"
	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
)

// ChatInvocation is assembled from an authenticated streaming request, never decoded from model output.
type ChatInvocation struct {
	Principal                                *middleware.Principal
	TenantID, SessionID, TraceID, Code, Mode string
	Args                                     map[string]any
	Confirm                                  func(ConfirmPrompt)
	Ask                                      func(AskPrompt)
	Deliver                                  func(DeliverableNotice)
}
type ChatTools interface {
	SandboxEnabled() bool
	RunChatTool(context.Context, ChatInvocation) (any, error)
}
