package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
)

// itemWriter translates Engine streaming callbacks into structured OpenAI Responses lifecycle frames
// in strict chronological order: e.g. `reasoning_1` -> `message_1` (intermediate text) -> `tool_1` -> `reasoning_2` -> `message_2`.
// Item IDs include `streamID` so they are globally unique across turns within a session.
type itemWriter struct {
	emit      func(sse.ClientRealtimeFrame) error
	tools     *toolhub.Runtime
	files     filecontract.Service
	tenantID  string
	userID    string
	streamID  string
	seqID     int
	reasoning *openReasoningState
	message   *openMessageState

	fullThinking          strings.Builder
	totalThinkMs          int64
	fullReply             strings.Builder
	timelineItems         []map[string]any
	collectedSteps        []PersistedToolStep
	collectedDeliverables []toolcontract.DeliverableNotice
	inFlightCalls         map[string]*PersistedToolStep
}

type openReasoningState struct {
	id        string
	startedAt time.Time
	buf       strings.Builder
}

type openMessageState struct {
	id  string
	buf strings.Builder
}

func newItemWriter(
	emit func(sse.ClientRealtimeFrame) error,
	tools *toolhub.Runtime,
	files filecontract.Service,
	tenantID, userID, streamID string,
) *itemWriter {
	return &itemWriter{
		emit:          emit,
		tools:         tools,
		files:         files,
		tenantID:      tenantID,
		userID:        userID,
		streamID:      streamID,
		inFlightCalls: make(map[string]*PersistedToolStep),
	}
}

func (w *itemWriter) nextID(prefix string) string {
	w.seqID++
	return prefix + "_" + w.streamID + "_" + strconv.Itoa(w.seqID)
}

func (w *itemWriter) ThinkingDelta(delta string) error {
	if delta == "" {
		return nil
	}
	if err := w.closeMessage(); err != nil {
		return err
	}
	if w.reasoning == nil {
		id := w.nextID("rs")
		w.reasoning = &openReasoningState{
			id:        id,
			startedAt: time.Now(),
		}
		if err := w.emit(sse.ClientRealtimeFrame{
			Type:   "response.output_item.added",
			ItemID: id,
			Item: &sse.ClientRealtimeItem{
				ID:     id,
				Type:   "reasoning",
				Status: "in_progress",
			},
		}); err != nil {
			return err
		}
		if w.fullThinking.Len() > 0 {
			w.fullThinking.WriteString("\n\n")
		}
	}
	w.reasoning.buf.WriteString(delta)
	w.fullThinking.WriteString(delta)
	return w.emit(sse.ClientRealtimeFrame{
		Type:   "response.reasoning_summary_text.delta",
		ItemID: w.reasoning.id,
		Delta:  delta,
	})
}

func (w *itemWriter) closeReasoning() error {
	if w.reasoning == nil {
		return nil
	}
	st := w.reasoning
	w.reasoning = nil
	elapsed := max(100, time.Since(st.startedAt).Milliseconds())
	w.totalThinkMs += elapsed
	text := st.buf.String()
	if strings.TrimSpace(text) != "" {
		w.timelineItems = append(w.timelineItems, map[string]any{
			"type":        "reasoning",
			"id":          st.id,
			"text":        text,
			"duration_ms": elapsed,
		})
	}

	_ = w.emit(sse.ClientRealtimeFrame{
		Type:       "response.reasoning_summary_text.done",
		ItemID:     st.id,
		Text:       text,
		DurationMs: elapsed,
	})
	return w.emit(sse.ClientRealtimeFrame{
		Type:       "response.output_item.done",
		ItemID:     st.id,
		DurationMs: elapsed,
		Item: &sse.ClientRealtimeItem{
			ID:         st.id,
			Type:       "reasoning",
			Status:     "completed",
			Output:     text,
			DurationMs: elapsed,
		},
	})
}

func (w *itemWriter) closeMessage() error {
	if w.message == nil {
		return nil
	}
	st := w.message
	w.message = nil
	text := st.buf.String()
	if strings.TrimSpace(text) == "" {
		return nil
	}
	w.timelineItems = append(w.timelineItems, map[string]any{
		"type": "output_text",
		"id":   st.id,
		"text": text,
	})
	return w.emit(sse.ClientRealtimeFrame{
		Type:   "response.output_item.done",
		ItemID: st.id,
		Item: &sse.ClientRealtimeItem{
			ID:     st.id,
			Type:   "message",
			Status: "completed",
			Output: text,
		},
	})
}

func (w *itemWriter) TextDelta(delta string) error {
	if delta == "" {
		return nil
	}
	if err := w.closeReasoning(); err != nil {
		return err
	}
	if w.message == nil {
		id := w.nextID("msg")
		w.message = &openMessageState{id: id}
		if err := w.emit(sse.ClientRealtimeFrame{
			Type:   "response.output_item.added",
			ItemID: id,
			Item: &sse.ClientRealtimeItem{
				ID:     id,
				Type:   "message",
				Status: "in_progress",
			},
		}); err != nil {
			return err
		}
		if w.fullReply.Len() > 0 {
			w.fullReply.WriteString("\n\n")
		}
	}
	w.message.buf.WriteString(delta)
	w.fullReply.WriteString(delta)
	return w.emit(sse.ClientRealtimeFrame{
		Type:   "response.output_text.delta",
		ItemID: w.message.id,
		Delta:  delta,
	})
}

// resolveDisplayTool unwraps `call_tool({ name, arguments })` so the UI displays the actual target business tool!
func (w *itemWriter) resolveDisplayTool(ctx context.Context, rawName, rawArgs string) (code, title, sourceKind, displayArgs string) {
	code = rawName
	displayArgs = rawArgs
	sourceKind = "cloud_calc"
	title = rawName

	if rawName == toolcontract.ToolCallTool {
		var parsed struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if json.Unmarshal([]byte(rawArgs), &parsed) == nil && strings.TrimSpace(parsed.Name) != "" {
			code = strings.TrimSpace(parsed.Name)
			if parsed.Arguments != nil {
				if b, err := json.Marshal(parsed.Arguments); err == nil {
					displayArgs = string(b)
				}
			}
		}
	}

	if w.tools != nil {
		if spec, ok := w.tools.LookupSpec(ctx, w.tenantID, code); ok {
			title = spec.Title
			sourceKind = spec.SourceKind
		}
	}
	if code == toolcontract.ToolResume {
		displayArgs = ""
	}
	return code, title, sourceKind, displayArgs
}

func (w *itemWriter) ToolStarted(ctx context.Context, callID, rawName, rawArgs string) error {
	if err := w.closeReasoning(); err != nil {
		return err
	}
	if err := w.closeMessage(); err != nil {
		return err
	}
	if callID == "" {
		callID = w.nextID("call")
	}
	code, title, srcKind, dispArgs := w.resolveDisplayTool(ctx, rawName, rawArgs)
	step := &PersistedToolStep{
		ID:       callID,
		Source:   srcKind,
		ToolName: code,
		Title:    title,
		Args:     truncateString(dispArgs, 600),
	}
	w.inFlightCalls[callID] = step

	return w.emit(sse.ClientRealtimeFrame{
		Type:   "response.output_item.added",
		ItemID: callID,
		Item: &sse.ClientRealtimeItem{
			ID:         callID,
			Type:       "function_call",
			Status:     "in_progress",
			SourceKind: srcKind,
			Name:       code,
			Title:      title,
			Arguments:  step.Args,
		},
	})
}

func (w *itemWriter) ToolFinished(ctx context.Context, callID, rawName, result string, failed bool, durationMs int64) error {
	step, ok := w.inFlightCalls[callID]
	if !ok {
		code, title, srcKind, _ := w.resolveDisplayTool(ctx, rawName, "")
		step = &PersistedToolStep{
			ID:       callID,
			Source:   srcKind,
			ToolName: code,
			Title:    title,
		}
	} else {
		delete(w.inFlightCalls, callID)
	}

	var liveFiles []sse.ClientProducedFile
	if !failed {
		persistedFiles, signedFiles := w.extractProducedFiles(result)
		step.ProducedFiles = persistedFiles
		liveFiles = signedFiles
	}

	if !failed && (step.ToolName == toolcontract.ToolGetResume || step.ToolName == toolcontract.ToolListResumes || step.ToolName == toolcontract.ToolResume) {
		result = step.Title
	}
	step.Detail = truncateString(result, 1200)
	step.DurationMs = max(1, durationMs)
	step.Failed = failed
	w.collectedSteps = append(w.collectedSteps, *step)
	w.timelineItems = append(w.timelineItems, map[string]any{
		"type": "tool_step",
		"step": *step,
	})

	status := "completed"
	errStr := ""
	outStr := step.Detail
	if failed {
		status = "failed"
		errStr = step.Detail
	}

	return w.emit(sse.ClientRealtimeFrame{
		Type:       "response.output_item.done",
		ItemID:     callID,
		DurationMs: step.DurationMs,
		Item: &sse.ClientRealtimeItem{
			ID:            callID,
			Type:          "function_call_output",
			Status:        status,
			SourceKind:    step.Source,
			Name:          step.ToolName,
			Title:         step.Title,
			Arguments:     step.Args,
			Output:        outStr,
			Error:         errStr,
			DurationMs:    step.DurationMs,
			ProducedFiles: liveFiles,
		},
	})
}

func (w *itemWriter) extractProducedFiles(rawResult string) (persisted, live []sse.ClientProducedFile) {
	if !strings.Contains(rawResult, `"files"`) {
		return nil, nil
	}
	var payload struct {
		Files []struct {
			Path string `json:"path"`
			Name string `json:"name"`
			Size int64  `json:"size"`
		} `json:"files"`
	}
	if err := json.Unmarshal([]byte(rawResult), &payload); err != nil || len(payload.Files) == 0 {
		return nil, nil
	}
	for _, f := range payload.Files {
		cleanRel, ok := sandbox.CleanRelativePath(f.Path)
		if !ok {
			continue
		}
		name := strings.TrimSpace(f.Name)
		if name == "" {
			name = path.Base(cleanRel)
		}
		ext := strings.ToUpper(strings.TrimPrefix(filepath.Ext(name), "."))
		if ext == "" {
			ext = "TXT"
		}
		sizeLabel := formatByteSize(f.Size)
		pItem := sse.ClientProducedFile{
			Path:      cleanRel,
			Name:      name,
			Ext:       ext,
			SizeBytes: f.Size,
			SizeLabel: sizeLabel,
		}
		persisted = append(persisted, pItem)

		lItem := pItem
		if w.files != nil && w.tenantID != "" && w.userID != "" {
			lItem.SignedURL = w.files.SignedSandboxURL(w.tenantID, w.userID, cleanRel)
		}
		live = append(live, lItem)
	}
	return persisted, live
}

func formatByteSize(b int64) string {
	if b >= 1<<20 {
		return fmt.Sprintf("%.2f MB", float64(b)/(1<<20))
	}
	if b >= 1<<10 {
		return fmt.Sprintf("%.1f KB", float64(b)/(1<<10))
	}
	return fmt.Sprintf("%d B", b)
}

func (w *itemWriter) AddDeliverable(notice toolcontract.DeliverableNotice) {
	w.collectedDeliverables = append(w.collectedDeliverables, notice)
	msgID := ""
	if w.message != nil {
		msgID = w.message.id
	} else {
		msgID = w.nextID("msg")
	}
	_ = w.emit(sse.ClientRealtimeFrame{
		Type:   "response.output_text.annotation.added",
		ItemID: msgID,
		Annotation: map[string]any{
			"type":       "file_delivery",
			"file_id":    notice.FileID,
			"name":       notice.Name,
			"ext":        notice.Ext,
			"size_bytes": notice.SizeBytes,
			"size_label": notice.SizeLabel,
			"signed_url": notice.SignedURL,
		},
	})
	_ = w.emit(sse.ClientRealtimeFrame{
		Type:        "response.file_delivery.added",
		Deliverable: notice,
	})
}

func (w *itemWriter) FlushClose() {
	_ = w.closeReasoning()
	_ = w.closeMessage()
}

func truncateString(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	return s[:maxBytes] + "…"
}
