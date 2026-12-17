package engine

import "context"

// ToolCall represents a normalized function tool invocation across all model protocols.
type ToolCall struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

// HistoryMessage is a protocol-neutral conversation message passed into the Engine.
type HistoryMessage struct {
	Role       string
	Content    string
	Name       string
	ToolCallID string
	Images     []string
	ToolCalls  []ToolCall
}

// Tool describes an executable capability exposed to the ADK ReAct loop.
// Run MUST return business/permission/confirmation failures as readable strings
// prefixed with ToolFailurePrefix rather than non-nil Go errors, so the model can recover.
type Tool struct {
	Code        string
	Title       string
	Description string
	InputSchema map[string]any
	Run         func(ctx context.Context, call ToolCall) (string, error)
}

const ToolFailurePrefix = "工具调用失败："

type imageRelayKey struct{}

// ImageRelay lets a tool push data-URL images to be injected as a User MultiContent message
// right before the next model round (avoiding multi-megabyte JSON in Role=Tool output).
type ImageRelay interface {
	Push(dataURL string) bool
}

func WithImageRelay(ctx context.Context, relay ImageRelay) context.Context {
	return context.WithValue(ctx, imageRelayKey{}, relay)
}

func PushImageToRelay(ctx context.Context, dataURL string) bool {
	if relay, ok := ctx.Value(imageRelayKey{}).(ImageRelay); ok && relay != nil {
		return relay.Push(dataURL)
	}
	return false
}

type TurnInput struct {
	TraceID         string
	TenantID        string
	UserID          string
	SessionID       string
	Locale          string
	Instruction     string
	Messages        []HistoryMessage
	Protocol        string
	UpstreamBaseURL string
	UpstreamAPIKey  string
	ModelCode       string
	MaxTokens       int
	Capabilities    []string
	Tools           []Tool
}

type TurnCallbacks struct {
	OnStepBefore    func(ctx context.Context, step int, estPromptTokens int) error
	OnThinkingDelta func(delta string) error
	OnTextDelta     func(delta string) error
	OnToolStarted   func(call ToolCall) error
	OnToolFinished  func(callID, name, result string, failed bool, durationMs int64) error
	OnStepUsage     func(step int, promptTokens, completionTokens int, hasToolCalls bool)
}

type TurnReply struct {
	Text                  string
	Thinking              string
	TotalPromptTokens     int
	TotalCompletionTokens int
}

// Engine abstracts the underlying LLM/Agent orchestration framework.
// Business modules depend ONLY on this interface; CloudWeGo Eino is isolated inside engine/einoimpl.
type Engine interface {
	ExecuteTurn(ctx context.Context, in TurnInput, cb *TurnCallbacks) (TurnReply, error)
}
