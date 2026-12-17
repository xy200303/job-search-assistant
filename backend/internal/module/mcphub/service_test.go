package mcphub_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/mcphub"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
)

func TestProbeEndpointStreamableHTTPAndSSE(t *testing.T) {
	var sawBearer, sawSessionOnList bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "Bearer test-mcp-token" {
			sawBearer = true
		}
		var req struct {
			ID     any    `json:"id"`
			Method string `json:"method"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)

		switch req.Method {
		case "initialize":
			w.Header().Set("Mcp-Session-Id", "sess_epinxing_01")
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0",
				"id":      req.ID,
				"result": map[string]any{
					"protocolVersion": "2025-03-26",
					"serverInfo":      map[string]any{"name": "epinxing-mcp-adapter", "version": "2.1.0"},
				},
			})
		case "notifications/initialized":
			w.WriteHeader(http.StatusAccepted)
		case "tools/list":
			if r.Header.Get("Mcp-Session-Id") == "sess_epinxing_01" {
				sawSessionOnList = true
			}
			// Respond via Streamable HTTP SSE framing to verify SSE parser
			w.Header().Set("Content-Type", "text/event-stream")
			respPayload, _ := json.Marshal(map[string]any{
				"jsonrpc": "2.0",
				"id":      req.ID,
				"result": map[string]any{
					"tools": []map[string]any{
						{
							"name":        "query_arrears_summary",
							"title":       "查询项目欠费汇总",
							"description": "按项目与账期查询物业费收缴率与欠费户数",
							"inputSchema": map[string]any{
								"type":     "object",
								"required": []string{"project_code"},
								"properties": map[string]any{
									"project_code": map[string]any{"type": "string"},
								},
							},
							"annotations": map[string]any{"readOnlyHint": true},
						},
						{
							"name":        "create_work_order",
							"description": "创建报事报修工单",
							"inputSchema": map[string]any{"type": "object"},
						},
					},
				},
			})
			_, _ = fmt.Fprintf(w, "event: message\ndata: %s\n\n", string(respPayload))
		}
	}))
	defer srv.Close()

	cfg, _ := config.LoadFromEnv()
	svc := mcphub.NewService(nil, cfg)
	res, err := svc.ProbeEndpoint(context.Background(), srv.URL, "test-mcp-token")
	if err != nil {
		t.Fatalf("ProbeEndpoint failed: %v", err)
	}
	if !sawBearer {
		t.Fatal("expected Authorization Bearer header to be sent")
	}
	if !sawSessionOnList {
		t.Fatal("expected Mcp-Session-Id from initialize to be forwarded on tools/list")
	}
	if !res.OK || res.ToolsCount != 2 {
		t.Fatalf("expected OK with 2 discovered tools, got %+v", res)
	}
	if res.Tools[0].Name != "query_arrears_summary" || !res.Tools[0].ReadOnly {
		t.Fatalf("unexpected first tool: %+v", res.Tools[0])
	}
	if res.Tools[1].Name != "create_work_order" || res.Tools[1].ReadOnly {
		t.Fatalf("expected create_work_order to be inferred as write tool (ReadOnly=false), got %+v", res.Tools[1])
	}
}
