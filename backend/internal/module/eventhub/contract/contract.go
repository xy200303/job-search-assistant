package contract

import (
	"context"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
)

type IngestResult struct {
	EventID    string `json:"event_id"`
	Status     string `json:"status"` // accepted | coalesced | degraded_notify_only
	ActionMode string `json:"action_mode"`
}

// Service processes 7x24 proactive events with HMAC verification, 60s storm coalescing, and daily budget circuit breaker.
type Service interface {
	Ingest(ctx context.Context, env sse.HubProactiveEventEnvelope) (*IngestResult, error)
}
