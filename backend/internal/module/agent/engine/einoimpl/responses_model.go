package einoimpl

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/cloudwego/eino/callbacks"
	einomodel "github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
)

// ResponsesChatModel implements Eino's ToolCallingChatModel for the OpenAI Responses API (`/responses`),
// explicitly wiring component-level stream callbacks (`callbacks.OnStart` + `OnEndWithStreamOutput`)
// so `adk.Runner` receives real-time streaming deltas.
type ResponsesChatModel struct {
	baseURL         string
	apiKey          string
	model           string
	maxOutput       int
	reasoningEffort string
	client          *http.Client
	tools           []*schema.ToolInfo
}

func newResponsesChatModel(
	baseURL, apiKey, modelID string,
	maxOutput int,
	reasoningEffort string,
	timeout time.Duration,
) *ResponsesChatModel {
	if timeout <= 0 {
		timeout = 120 * time.Second
	}
	return &ResponsesChatModel{
		baseURL:         strings.TrimRight(baseURL, "/"),
		apiKey:          strings.TrimSpace(apiKey),
		model:           modelID,
		maxOutput:       maxOutput,
		reasoningEffort: reasoningEffort,
		client:          &http.Client{Timeout: timeout},
	}
}

func (m *ResponsesChatModel) WithTools(tools []*schema.ToolInfo) (einomodel.ToolCallingChatModel, error) {
	next := *m
	next.tools = tools
	return &next, nil
}

func (m *ResponsesChatModel) Generate(ctx context.Context, input []*schema.Message, _ ...einomodel.Option) (*schema.Message, error) {
	ctx = callbacks.OnStart(ctx, &einomodel.CallbackInput{Messages: input})
	msg, err := m.generate(ctx, input)
	if err != nil {
		callbacks.OnError(ctx, err)
		return nil, err
	}
	callbacks.OnEnd(ctx, &einomodel.CallbackOutput{Message: msg, TokenUsage: usageOf(msg)})
	return msg, nil
}

func (m *ResponsesChatModel) Stream(ctx context.Context, input []*schema.Message, _ ...einomodel.Option) (*schema.StreamReader[*schema.Message], error) {
	ctx = callbacks.OnStart(ctx, &einomodel.CallbackInput{Messages: input})
	stream, err := m.stream(ctx, input)
	if err != nil {
		callbacks.OnError(ctx, err)
		return nil, err
	}
	_, stream = callbacks.OnEndWithStreamOutput(ctx, stream)
	return stream, nil
}

func usageOf(msg *schema.Message) *einomodel.TokenUsage {
	if msg == nil || msg.ResponseMeta == nil || msg.ResponseMeta.Usage == nil {
		return nil
	}
	u := msg.ResponseMeta.Usage
	return &einomodel.TokenUsage{
		PromptTokens:     u.PromptTokens,
		CompletionTokens: u.CompletionTokens,
		TotalTokens:      u.TotalTokens,
	}
}

func (m *ResponsesChatModel) generate(ctx context.Context, input []*schema.Message) (*schema.Message, error) {
	payload := m.buildPayload(input, false)
	req, err := m.newRequest(ctx, payload)
	if err != nil {
		return nil, err
	}
	resp, err := m.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("responses HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return parseResponsesOutput(body)
}

func (m *ResponsesChatModel) stream(ctx context.Context, input []*schema.Message) (*schema.StreamReader[*schema.Message], error) {
	payload := m.buildPayload(input, true)
	req, err := m.newRequest(ctx, payload)
	if err != nil {
		return nil, err
	}
	resp, err := m.client.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		resp.Body.Close()
		return nil, fmt.Errorf("responses HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	reader, writer := schema.Pipe[*schema.Message](64)
	async.Go(context.Background(), "eino.responsesSSE", func(_ context.Context) {
		defer resp.Body.Close()
		defer writer.Close()
		m.pumpSSE(resp.Body, writer)
	})
	return reader, nil
}

type responsesCall struct {
	id        string
	name      string
	arguments strings.Builder
}

func (m *ResponsesChatModel) pumpSSE(body io.ReadCloser, writer *schema.StreamWriter[*schema.Message]) {
	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 0, 64*1024), 4<<20)
	calls := map[string]*responsesCall{}
	order := make([]string, 0, 4)
	var usage *schema.TokenUsage

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		var ev struct {
			Type   string `json:"type"`
			Delta  string `json:"delta"`
			ItemID string `json:"item_id"`
			Item   struct {
				Type      string `json:"type"`
				ID        string `json:"id"`
				CallID    string `json:"call_id"`
				Name      string `json:"name"`
				Arguments string `json:"arguments"`
			} `json:"item"`
			Response struct {
				Usage struct {
					InputTokens  int `json:"input_tokens"`
					OutputTokens int `json:"output_tokens"`
					TotalTokens  int `json:"total_tokens"`
				} `json:"usage"`
				Error struct {
					Message string `json:"message"`
				} `json:"error"`
			} `json:"response"`
		}
		if json.Unmarshal([]byte(data), &ev) != nil {
			continue
		}
		switch ev.Type {
		case "response.output_text.delta":
			if ev.Delta != "" {
				writer.Send(&schema.Message{Role: schema.Assistant, Content: ev.Delta}, nil)
			}
		case "response.reasoning_summary_text.delta", "response.reasoning_text.delta":
			if ev.Delta != "" {
				writer.Send(&schema.Message{Role: schema.Assistant, ReasoningContent: ev.Delta}, nil)
			}
		case "response.output_item.added":
			if ev.Item.Type == "function_call" {
				c := &responsesCall{id: ev.Item.CallID, name: ev.Item.Name}
				if c.id == "" {
					c.id = ev.Item.ID
				}
				c.arguments.WriteString(ev.Item.Arguments)
				if _, exists := calls[ev.Item.ID]; !exists {
					order = append(order, ev.Item.ID)
				}
				calls[ev.Item.ID] = c
			}
		case "response.function_call_arguments.delta":
			if c, ok := calls[ev.ItemID]; ok && ev.Delta != "" {
				c.arguments.WriteString(ev.Delta)
			}
		case "response.completed":
			usage = &schema.TokenUsage{
				PromptTokens:     ev.Response.Usage.InputTokens,
				CompletionTokens: ev.Response.Usage.OutputTokens,
				TotalTokens:      ev.Response.Usage.TotalTokens,
			}
		case "response.failed", "error":
			writer.Send(nil, fmt.Errorf("responses error: %s", ev.Response.Error.Message))
			return
		}
	}
	if err := scanner.Err(); err != nil {
		writer.Send(nil, err)
		return
	}
	if len(order) > 0 {
		toolMsg := &schema.Message{Role: schema.Assistant}
		for _, k := range order {
			c := calls[k]
			args := c.arguments.String()
			if strings.TrimSpace(args) == "" {
				args = "{}"
			}
			toolMsg.ToolCalls = append(toolMsg.ToolCalls, schema.ToolCall{
				ID:   c.id,
				Type: "function",
				Function: schema.FunctionCall{
					Name:      c.name,
					Arguments: args,
				},
			})
		}
		writer.Send(toolMsg, nil)
	}
	if usage != nil {
		writer.Send(&schema.Message{
			Role:         schema.Assistant,
			ResponseMeta: &schema.ResponseMeta{Usage: usage},
		}, nil)
	}
}

func (m *ResponsesChatModel) buildPayload(input []*schema.Message, stream bool) map[string]any {
	items := make([]any, 0, len(input))
	var instructions []string
	for _, msg := range input {
		switch msg.Role {
		case schema.System:
			if msg.Content != "" {
				instructions = append(instructions, msg.Content)
			}
		case schema.User:
			content := make([]any, 0, 2)
			for _, part := range msg.MultiContent {
				switch part.Type {
				case schema.ChatMessagePartTypeText:
					if part.Text != "" {
						content = append(content, map[string]any{"type": "input_text", "text": part.Text})
					}
				case schema.ChatMessagePartTypeImageURL:
					if part.ImageURL != nil && part.ImageURL.URL != "" {
						content = append(content, map[string]any{"type": "input_image", "image_url": part.ImageURL.URL})
					}
				}
			}
			if len(content) == 0 {
				content = append(content, map[string]any{"type": "input_text", "text": msg.Content})
			}
			items = append(items, map[string]any{"role": "user", "content": content})
		case schema.Assistant:
			if msg.Content != "" {
				items = append(items, map[string]any{
					"role":    "assistant",
					"content": []any{map[string]any{"type": "output_text", "text": msg.Content}},
				})
			}
			for _, call := range msg.ToolCalls {
				args := call.Function.Arguments
				if strings.TrimSpace(args) == "" {
					args = "{}"
				}
				items = append(items, map[string]any{
					"type":      "function_call",
					"call_id":   call.ID,
					"name":      call.Function.Name,
					"arguments": args,
				})
			}
		case schema.Tool:
			items = append(items, map[string]any{
				"type":    "function_call_output",
				"call_id": msg.ToolCallID,
				"output":  msg.Content,
			})
		}
	}
	payload := map[string]any{
		"model":  m.model,
		"input":  items,
		"stream": stream,
	}
	if len(instructions) > 0 {
		payload["instructions"] = strings.Join(instructions, "\n")
	}
	if m.maxOutput > 0 {
		payload["max_output_tokens"] = m.maxOutput
	}
	if m.reasoningEffort != "" {
		payload["reasoning"] = map[string]any{
			"effort":  m.reasoningEffort,
			"summary": "auto",
		}
	}
	if len(m.tools) > 0 {
		tools := make([]any, 0, len(m.tools))
		for _, tl := range m.tools {
			def := map[string]any{"type": "function", "name": tl.Name, "description": tl.Desc}
			if tl.ParamsOneOf != nil {
				if js, err := tl.ParamsOneOf.ToJSONSchema(); err == nil && js != nil {
					if raw, err := js.MarshalJSON(); err == nil {
						var schemaMap map[string]any
						if json.Unmarshal(raw, &schemaMap) == nil {
							def["parameters"] = schemaMap
						}
					}
				}
			}
			tools = append(tools, def)
		}
		payload["tools"] = tools
	}
	return payload
}

func (m *ResponsesChatModel) newRequest(ctx context.Context, payload map[string]any) (*http.Request, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	endpoint := m.baseURL + "/responses"
	if strings.HasSuffix(m.baseURL, "/responses") {
		endpoint = m.baseURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("Authorization", "Bearer "+m.apiKey)
	return req, nil
}

func parseResponsesOutput(body []byte) (*schema.Message, error) {
	var payload struct {
		Output []struct {
			Type      string `json:"type"`
			CallID    string `json:"call_id"`
			Name      string `json:"name"`
			Arguments string `json:"arguments"`
			Content   []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		} `json:"output"`
		Usage struct {
			InputTokens  int `json:"input_tokens"`
			OutputTokens int `json:"output_tokens"`
			TotalTokens  int `json:"total_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, err
	}
	msg := &schema.Message{Role: schema.Assistant}
	var text strings.Builder
	for _, item := range payload.Output {
		switch item.Type {
		case "message":
			for _, part := range item.Content {
				if part.Type == "output_text" {
					text.WriteString(part.Text)
				}
			}
		case "function_call":
			args := item.Arguments
			if strings.TrimSpace(args) == "" {
				args = "{}"
			}
			msg.ToolCalls = append(msg.ToolCalls, schema.ToolCall{
				ID:   item.CallID,
				Type: "function",
				Function: schema.FunctionCall{
					Name:      item.Name,
					Arguments: args,
				},
			})
		}
	}
	msg.Content = text.String()
	if payload.Usage.TotalTokens > 0 {
		msg.ResponseMeta = &schema.ResponseMeta{
			Usage: &schema.TokenUsage{
				PromptTokens:     payload.Usage.InputTokens,
				CompletionTokens: payload.Usage.OutputTokens,
				TotalTokens:      payload.Usage.TotalTokens,
			},
		}
	}
	return msg, nil
}
