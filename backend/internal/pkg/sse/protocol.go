package sse

// ClientProducedFile represents an intermediate workspace file created or modified during a sandbox tool step.
type ClientProducedFile struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	Ext       string `json:"ext"`
	SizeBytes int64  `json:"size_bytes"`
	SizeLabel string `json:"size_label"`
	SignedURL string `json:"signed_url,omitempty"`
}

// ClientRealtimeItem matches contracts/schemas/responses-event.schema.json.
type ClientRealtimeItem struct {
	ID            string               `json:"id"`
	Type          string               `json:"type"`
	Status        string               `json:"status,omitempty"`
	SourceKind    string               `json:"source_kind,omitempty"`
	SourceLabel   string               `json:"source_label,omitempty"`
	Name          string               `json:"name,omitempty"`
	Title         string               `json:"title,omitempty"`
	Arguments     string               `json:"arguments,omitempty"`
	Output        string               `json:"output,omitempty"`
	Error         string               `json:"error,omitempty"`
	DurationMs    int64                `json:"duration_ms,omitempty"`
	ProducedFiles []ClientProducedFile `json:"produced_files,omitempty"`
}

// ClientRealtimeFrame represents an OpenAI Responses-compatible SSE/WSS frame across Web, Desktop, and App.
type ClientRealtimeFrame struct {
	Channel        string              `json:"channel"`
	TraceID        string              `json:"trace_id"`
	StreamID       string              `json:"stream_id"`
	SessionID      string              `json:"session_id"`
	SequenceNumber int                 `json:"sequence_number"`
	Type           string              `json:"type"`
	ItemID         string              `json:"item_id,omitempty"`
	Delta          string              `json:"delta,omitempty"`
	Text           string              `json:"text,omitempty"`
	DurationMs     int64               `json:"duration_ms,omitempty"`
	Item           *ClientRealtimeItem `json:"item,omitempty"`
	Confirm        any                 `json:"confirm,omitempty"`
	Ask            any                 `json:"ask,omitempty"`
	Deliverable    any                 `json:"deliverable,omitempty"`
	Annotation     any                 `json:"annotation,omitempty"`
}

// DesktopBridgeFrame matches contracts/schemas/desktop-bridge.schema.json.
type DesktopBridgeFrame struct {
	Type            string         `json:"type"`
	TraceID         string         `json:"trace_id"`
	CallID          string         `json:"call_id"`
	SessionID       string         `json:"session_id"`
	ToolName        string         `json:"tool_name"`
	Arguments       map[string]any `json:"arguments"`
	ConfirmTicketID *string        `json:"confirm_ticket_id"`
	TimeoutMs       int            `json:"timeout_ms"`
}

type EventSubject struct {
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	EntityName string `json:"entity_name"`
}

// HubProactiveEventEnvelope matches contracts/schemas/hub-event.schema.json.
type HubProactiveEventEnvelope struct {
	SpecVersion         string         `json:"specversion"`
	EventID             string         `json:"event_id"`
	TraceID             string         `json:"trace_id"`
	IdempotencyKey      string         `json:"idempotency_key"`
	Source              string         `json:"source"`
	Type                string         `json:"type"`
	OccurredAt          string         `json:"occurred_at"`
	TenantID            string         `json:"tenant_id"`
	OrgUnitID           string         `json:"org_unit_id,omitempty"`
	Severity            string         `json:"severity"`
	DeliveryHint        string         `json:"delivery_hint"`
	Subject             EventSubject   `json:"subject"`
	Summary             string         `json:"summary"`
	Payload             map[string]any `json:"payload"`
	SuggestedMCPServers []string       `json:"suggested_mcp_servers,omitempty"`
	TargetRoles         []string       `json:"target_roles,omitempty"`
	TTLSeconds          int            `json:"ttl_seconds,omitempty"`
}
