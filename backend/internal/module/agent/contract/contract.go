package contract

import (
	"context"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
)

type RunRequest struct {
	TenantID  string
	UserID    string
	SessionID string
	Locale    string
	Prompt    string
}

type FrameSink func(frame sse.ClientRealtimeFrame) error

// AutomatedTurnInput drives headless Agent turns triggered by Cron Scheduler or 7x24 Proactive Events.
type AutomatedTurnInput struct {
	TraceID       string
	TenantID      string
	UserID        string
	ProjectID     string
	SourceKind    string // "scheduler" | "event"
	Title         string
	Prompt        string
	SaveToDossier bool
}

// AutomatedTurnResult summarizes a completed headless Agent turn.
type AutomatedTurnResult struct {
	SessionID    string   `json:"session_id"`
	Status       string   `json:"status"`
	ReplyText    string   `json:"reply_text"`
	ReplySummary string   `json:"reply_summary"`
	DossierIDs   []string `json:"dossier_ids"`
}

// AutomationRunner executes non-interactive background Agent turns using the single cloud Agent brain.
type AutomationRunner interface {
	RunAutomatedTurn(ctx context.Context, in AutomatedTurnInput) (*AutomatedTurnResult, error)
}

// Service exposes the single cloud Agent brain to workspace HTTP/SSE, proactive events, WeChat assistant, and scheduler.
type Service interface {
	StreamResponse(ctx context.Context, req RunRequest, sink FrameSink) error
}

// ScopedMessage is one protocol-neutral message in a restricted model turn.
type ScopedMessage struct {
	Role    string
	Content string
}

// ScopedTurnInput is a headless, tool-free model turn used by bounded career features.
// Tools are intentionally absent so callers cannot expand the model's authority.
type ScopedTurnInput struct {
	OnTextDelta func(string) error `json:"-"`
	TraceID     string
	TenantID    string
	UserID      string
	Locale      string
	ModelCode   string
	Instruction string
	Messages    []ScopedMessage
	MaxTokens   int
}

type ScopedTurnResult struct {
	Text                  string
	ModelCode             string
	TotalPromptTokens     int
	TotalCompletionTokens int
}

// ScopedTurnService exposes only a bounded, tool-free model call.
type ScopedTurnService interface {
	RunScopedTurn(ctx context.Context, in ScopedTurnInput) (*ScopedTurnResult, error)
}
