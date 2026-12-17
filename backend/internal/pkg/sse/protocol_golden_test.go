package sse_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
)

func goldenPath(name string) string {
	return filepath.Join("..", "..", "..", "..", "contracts", "golden", name)
}

func TestGoldenAgentToolCallContract(t *testing.T) {
	raw, err := os.ReadFile(goldenPath("agent_tool_call.json"))
	if err != nil {
		t.Fatalf("read golden fixture: %v", err)
	}
	var frame sse.ClientRealtimeFrame
	if err := json.Unmarshal(raw, &frame); err != nil {
		t.Fatalf("unmarshal ClientRealtimeFrame: %v", err)
	}
	if frame.Channel != "agent" || frame.Type != "output_item.added" || frame.Item == nil {
		t.Fatalf("unexpected frame: %+v", frame)
	}
	if frame.Item.SourceKind != "desktop_local" || frame.Item.Name != "pc_batch_extract_docs" {
		t.Fatalf("unexpected item: %+v", frame.Item)
	}
}

func TestGoldenDesktopBridgeInvokeContract(t *testing.T) {
	raw, err := os.ReadFile(goldenPath("desktop_bridge_invoke.json"))
	if err != nil {
		t.Fatalf("read golden fixture: %v", err)
	}
	var frame sse.DesktopBridgeFrame
	if err := json.Unmarshal(raw, &frame); err != nil {
		t.Fatalf("unmarshal DesktopBridgeFrame: %v", err)
	}
	if frame.Type != "tool.invoke" || frame.ToolName != "pc_batch_extract_docs" || frame.TimeoutMs != 120000 {
		t.Fatalf("unexpected bridge frame: %+v", frame)
	}
	if frame.ConfirmTicketID != nil {
		t.Fatalf("expected nil confirm_ticket_id for read-only tool, got %v", *frame.ConfirmTicketID)
	}
}

func TestGoldenProactiveEventContract(t *testing.T) {
	raw, err := os.ReadFile(goldenPath("proactive_event.json"))
	if err != nil {
		t.Fatalf("read golden fixture: %v", err)
	}
	var env sse.HubProactiveEventEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		t.Fatalf("unmarshal HubProactiveEventEnvelope: %v", err)
	}
	if env.SpecVersion != "1.0" || env.Type != "property.fee.arrears_alert" || env.DeliveryHint != "agent_triage" {
		t.Fatalf("unexpected proactive event envelope: %+v", env)
	}
	if env.Subject.EntityID != "P003" || len(env.SuggestedMCPServers) != 2 {
		t.Fatalf("unexpected subject or suggested_mcp_servers: %+v", env)
	}
}
