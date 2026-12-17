package contract

import "context"

// DiscoveredTool describes a tool discovered via JSON-RPC `tools/list` from an external MCP server.
type DiscoveredTool struct {
	ServerCode  string         `json:"server_code"`
	ServerName  string         `json:"server_name,omitempty"`
	EndpointURL string         `json:"endpoint_url,omitempty"`
	Name        string         `json:"name"`
	Title       string         `json:"title,omitempty"`
	Description string         `json:"description"`
	ReadOnly    bool           `json:"read_only"`
	InputSchema map[string]any `json:"input_schema,omitempty"`
}

// ProbeResult reports the live handshake & tool-discovery status of an MCP server.
type ProbeResult struct {
	OK         bool             `json:"ok"`
	LatencyMs  int              `json:"latency_ms"`
	ToolsCount int              `json:"tools_count"`
	ServerInfo string           `json:"server_info,omitempty"`
	Tools      []DiscoveredTool `json:"tools"`
	Error      string           `json:"error,omitempty"`
}

// CallInput carries the tenant, user, and trace context for invoking a remote MCP tool.
type CallInput struct {
	TraceID    string
	TenantID   string
	UserID     string
	ServerCode string
	ToolName   string
	Arguments  map[string]any
}

// Service manages Streamable HTTP MCP protocol handshake, tool discovery, and authenticated `tools/call`.
type Service interface {
	ProbeEndpoint(ctx context.Context, endpointURL, authSecret string) (*ProbeResult, error)
	ProbeConnector(ctx context.Context, tenantID, connectorID string) (*ProbeResult, error)
	ListDynamicTools(ctx context.Context, tenantID string) ([]DiscoveredTool, error)
	CallRemoteTool(ctx context.Context, in CallInput) (any, error)
}
