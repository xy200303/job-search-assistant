package toolhub_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
)

func TestUnifiedToolHubSearchAndCallCareer(t *testing.T) {
	rt := toolhub.NewRuntime(nil, testCatalog{}, nil, nil)
	principal := &middleware.Principal{
		TenantID:     "ten_01",
		UserID:       "usr_01",
		IsSuperAdmin: true,
		Permissions:  map[string]struct{}{},
	}

	baseInv := toolhub.Invocation{
		TraceID:   "trc_test_01",
		TenantID:  "ten_01",
		UserID:    "usr_01",
		SessionID: "ses_01",
		Principal: principal,
		PermMode:  "confirm",
	}

	tools := rt.BuildModelTools(baseInv)
	if len(tools) != 3 {
		t.Fatalf("expected 3 lightweight entry tools (search_tools, call_tool, assistant_ask_user), got %d", len(tools))
	}

	var searchTool, callTool engine.Tool
	for _, tl := range tools {
		switch tl.Code {
		case toolcontract.ToolSearchTools:
			searchTool = tl
		case toolcontract.ToolCallTool:
			callTool = tl
		}
	}

	// 1. Discover career tool via search_tools
	searchOut, err := searchTool.Run(context.Background(), engine.ToolCall{
		ID:        "tc_1",
		Name:      toolcontract.ToolSearchTools,
		Arguments: `{"query":"岗位"}`,
	})
	if err != nil {
		t.Fatalf("search_tools failed: %v", err)
	}
	if !strings.Contains(searchOut, "search_jobs") {
		t.Fatalf("expected search_tools output to contain search_jobs, got: %s", searchOut)
	}

	// 2. Invoke search_jobs via unified call_tool
	callOut, err := callTool.Run(context.Background(), engine.ToolCall{
		ID:   "tc_2",
		Name: toolcontract.ToolCallTool,
		Arguments: `{
			"name": "search_jobs",
			"arguments": {
				"query":"分析师"
 }
		}`,
	})
	if err != nil {
		t.Fatalf("call_tool career failed: %v", err)
	}

	var parsed map[string]any
	if err := json.Unmarshal([]byte(callOut), &parsed); err != nil {
		t.Fatalf("expected valid JSON output from call_tool, got %q: %v", callOut, err)
	}
	if parsed["query"] != "分析师" {
		t.Fatalf("wrong job query: %v", parsed)
	}

	// 3. Verify readonly mode strictly blocks write tools before confirm or execution
	roTools := rt.BuildModelTools(toolhub.Invocation{
		TraceID:   "trc_test_02",
		TenantID:  "ten_01",
		UserID:    "usr_01",
		SessionID: "ses_01",
		Principal: principal,
		PermMode:  "readonly",
	})
	_, err = roTools[1].Run(context.Background(), engine.ToolCall{
		ID:        "tc_3",
		Name:      toolcontract.ToolCallTool,
		Arguments: `{"name":"pc_write_excel_report","arguments":{"relative_path":"out.xlsx","rows":[]}}`,
	})
	if err == nil || !strings.Contains(err.Error(), "只读") {
		t.Fatalf("expected readonly mode to reject write tool pc_write_excel_report, got err=%v", err)
	}
}

type testCatalog struct{}

func (testCatalog) Search(query, city, id string, offset int) (any, error) {
	return map[string]any{"query": query}, nil
}
func (testCatalog) Match([]string) (any, error)                  { panic("unexpected match") }
func (testCatalog) Related(context.Context, string) (any, error) { panic("unexpected related") }
