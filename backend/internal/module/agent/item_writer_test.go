package agent

import (
	"context"
	"strings"
	"testing"

	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
)

type stubFileSigner struct{}

func (stubFileSigner) SaveFile(context.Context, filecontract.SaveInput) (*filecontract.SavedFile, error) {
	return nil, nil
}
func (stubFileSigner) ArchiveToDossier(context.Context, filecontract.ArchiveDossierInput) (*filecontract.ArchivedDossier, error) {
	return nil, nil
}
func (stubFileSigner) ReadFile(context.Context, string, string, string) (*filecontract.FileMeta, []byte, error) {
	return nil, nil, nil
}
func (stubFileSigner) ReadSandboxBytes(context.Context, string, string, string, int64) (string, []byte, error) {
	return "", nil, nil
}
func (stubFileSigner) SignedURL(fileID string) string {
	return "/api/v1/files/" + fileID + "?exp=999&sig=f"
}
func (stubFileSigner) SignedSandboxURL(tenantID, userID, relPath string) string {
	return "/api/v1/sandbox/file?path=" + relPath + "&tid=" + tenantID + "&uid=" + userID + "&sig=sb"
}

func TestItemWriterExtractsProducedFilesWithoutPersistingSignedURL(t *testing.T) {
	var emitted []sse.ClientRealtimeFrame
	w := newItemWriter(func(f sse.ClientRealtimeFrame) error {
		emitted = append(emitted, f)
		return nil
	}, nil, stubFileSigner{}, "t1", "u1", "stm_test")

	ctx := context.Background()
	_ = w.ThinkingDelta("先读取文件")
	_ = w.TextDelta("我先查看并解析您上传的台账：")
	if err := w.ToolStarted(ctx, "call_1", "sandbox_exec", `{"command":"python3 calc.py"}`); err != nil {
		t.Fatalf("ToolStarted: %v", err)
	}

	rawOut := `{"exit_code":0,"stdout":"ok","files":[{"path":"tmp/cleaned.csv","name":"cleaned.csv","size":2048},{"path":"../escape.txt","name":"escape.txt","size":10}]}`
	if err := w.ToolFinished(ctx, "call_1", "sandbox_exec", rawOut, false, 95); err != nil {
		t.Fatalf("ToolFinished: %v", err)
	}
	_ = w.ThinkingDelta("再汇总结论")
	_ = w.TextDelta("## 汇总结果如下")
	w.FlushClose()

	// Verify chronological timeline items: reasoning_1 -> output_text_1 -> tool_step -> reasoning_2 -> output_text_2
	wantTypes := []string{"reasoning", "output_text", "tool_step", "reasoning", "output_text"}
	if len(w.timelineItems) != len(wantTypes) {
		t.Fatalf("expected %d chronological timelineItems, got %d: %+v", len(wantTypes), len(w.timelineItems), w.timelineItems)
	}
	for i, wt := range wantTypes {
		if got, _ := w.timelineItems[i]["type"].(string); got != wt {
			t.Fatalf("timelineItems[%d].type = %q, want %q", i, got, wt)
		}
	}

	if len(w.collectedSteps) != 1 {
		t.Fatalf("expected 1 persisted step, got %d", len(w.collectedSteps))
	}
	persisted := w.collectedSteps[0].ProducedFiles
	if len(persisted) != 1 || persisted[0].Path != "tmp/cleaned.csv" {
		t.Fatalf("expected only safe relative path tmp/cleaned.csv, got %+v", persisted)
	}
	if persisted[0].SignedURL != "" {
		t.Fatalf("expected persisted SignedURL to be empty (never stored in DB), got %q", persisted[0].SignedURL)
	}

	var foundDone *sse.ClientRealtimeItem
	for _, f := range emitted {
		if f.Type == "response.output_item.done" && f.Item != nil && f.Item.Type == "function_call_output" {
			foundDone = f.Item
		}
	}
	if foundDone == nil || len(foundDone.ProducedFiles) != 1 {
		t.Fatalf("expected live SSE item to carry 1 produced file, got %+v", foundDone)
	}
	if !strings.HasPrefix(foundDone.ProducedFiles[0].SignedURL, "/api/v1/sandbox/file?") {
		t.Fatalf("expected live SSE produced file to carry sandbox signed URL, got %q", foundDone.ProducedFiles[0].SignedURL)
	}

	w.AddDeliverable(toolcontract.DeliverableNotice{
		FileID:    "f_123",
		Name:      "汇总报告.xlsx",
		Ext:       "XLSX",
		SizeBytes: 4096,
		SizeLabel: "4.0 KB",
		SignedURL: "/api/v1/files/f_123?exp=999&sig=abc",
	})
	if len(emitted) < 4 || emitted[len(emitted)-2].Type != "response.output_text.annotation.added" || emitted[len(emitted)-1].Type != "response.file_delivery.added" {
		t.Fatalf("expected both OpenAI annotation.added and file_delivery.added frames, got %+v", emitted)
	}
}

func (stubFileSigner) OwnedUpload(context.Context, string, string, string) (*filecontract.FileMeta, error) {
	return nil, nil
}
