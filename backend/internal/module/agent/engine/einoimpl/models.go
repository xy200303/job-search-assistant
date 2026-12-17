package einoimpl

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"

	einoclaude "github.com/cloudwego/eino-ext/components/model/claude"
	einogemini "github.com/cloudwego/eino-ext/components/model/gemini"
	einoopenai "github.com/cloudwego/eino-ext/components/model/openai"
	einomodel "github.com/cloudwego/eino/components/model"
	einoschema "github.com/cloudwego/eino/schema"
	"google.golang.org/genai"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
)

func normalizeOpenAIBase(raw string) string {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	u, err := url.Parse(trimmed)
	if err == nil && (u.Path == "" || u.Path == "/") {
		return trimmed + "/v1"
	}
	return trimmed
}

func newToolCallingModel(ctx context.Context, in engine.TurnInput) (einomodel.ToolCallingChatModel, error) {
	timeout := 120 * time.Second
	maxOutput := in.MaxTokens
	if maxOutput <= 0 {
		maxOutput = 4096
	}
	hasReasoningCap := slices.Contains(in.Capabilities, "reasoning")

	switch in.Protocol {
	case "", "openai_chat":
		baseURL := normalizeOpenAIBase(in.UpstreamBaseURL)
		cfg := &einoopenai.ChatModelConfig{
			APIKey:    strings.TrimSpace(in.UpstreamAPIKey),
			BaseURL:   baseURL,
			Model:     in.ModelCode,
			Timeout:   timeout,
			MaxTokens: &maxOutput,
		}
		lowerModel := strings.ToLower(in.ModelCode)
		if strings.HasPrefix(lowerModel, "o1") || strings.HasPrefix(lowerModel, "o3") || strings.HasPrefix(lowerModel, "o4") {
			cfg.MaxTokens = nil
			cfg.MaxCompletionTokens = &maxOutput
			if hasReasoningCap {
				cfg.ReasoningEffort = einoopenai.ReasoningEffortLevelMedium
			}
		}
		return einoopenai.NewChatModel(ctx, cfg)

	case "anthropic_messages":
		baseURL := strings.TrimRight(strings.TrimSpace(in.UpstreamBaseURL), "/")
		baseURL = strings.TrimSuffix(baseURL, "/v1")
		cfg := &einoclaude.Config{
			APIKey:         strings.TrimSpace(in.UpstreamAPIKey),
			BaseURL:        &baseURL,
			Model:          in.ModelCode,
			MaxTokens:      maxOutput,
			RequestTimeout: timeout,
		}
		if hasReasoningCap && maxOutput > 2048 {
			budget := min(4096, maxOutput/2)
			cfg.Thinking = &einoclaude.Thinking{
				Enable:       true,
				BudgetTokens: budget,
			}
		}
		return einoclaude.NewChatModel(ctx, cfg)

	case "gemini":
		baseURL := strings.TrimRight(strings.TrimSpace(in.UpstreamBaseURL), "/")
		baseURL = strings.TrimSuffix(baseURL, "/v1beta")
		baseURL = strings.TrimSuffix(baseURL, "/v1")
		clientCfg := &genai.ClientConfig{
			APIKey: strings.TrimSpace(in.UpstreamAPIKey),
		}
		if baseURL != "" && !strings.Contains(baseURL, "generativelanguage.googleapis.com") {
			clientCfg.HTTPOptions = genai.HTTPOptions{BaseURL: baseURL}
		}
		client, err := genai.NewClient(ctx, clientCfg)
		if err != nil {
			return nil, err
		}
		cfg := &einogemini.Config{
			Client:    client,
			Model:     strings.TrimPrefix(in.ModelCode, "models/"),
			MaxTokens: &maxOutput,
		}
		if hasReasoningCap {
			budget := int32(4096)
			cfg.ThinkingConfig = &genai.ThinkingConfig{
				ThinkingBudget:  &budget,
				IncludeThoughts: true,
			}
		}
		return einogemini.NewChatModel(ctx, cfg)

	case "openai_responses":
		baseURL := normalizeOpenAIBase(in.UpstreamBaseURL)
		effort := ""
		if hasReasoningCap {
			effort = "medium"
		}
		return newResponsesChatModel(
			baseURL,
			strings.TrimSpace(in.UpstreamAPIKey),
			in.ModelCode,
			maxOutput,
			effort,
			timeout,
		), nil

	default:
		return nil, fmt.Errorf("不支持的模型协议 %q", in.Protocol)
	}
}

// classicMessages converts protocol-neutral HistoryMessage items into Eino schema.Message,
// enforcing Content vs MultiContent mutual exclusion and explicit MIMEType for Gemini.
func classicMessages(messages []engine.HistoryMessage) []*einoschema.Message {
	items := make([]*einoschema.Message, 0, len(messages))
	for _, msg := range messages {
		item := &einoschema.Message{
			Role:       einoschema.RoleType(msg.Role),
			Content:    msg.Content,
			Name:       msg.Name,
			ToolCallID: msg.ToolCallID,
		}
		for _, call := range msg.ToolCalls {
			args := call.Arguments
			if strings.TrimSpace(args) == "" {
				args = "{}"
			}
			item.ToolCalls = append(item.ToolCalls, einoschema.ToolCall{
				ID:   call.ID,
				Type: "function",
				Function: einoschema.FunctionCall{
					Name:      call.Name,
					Arguments: args,
				},
			})
		}
		if len(msg.Images) > 0 {
			item.Content = ""
			if msg.Content != "" {
				item.MultiContent = append(item.MultiContent, einoschema.ChatMessagePart{
					Type: einoschema.ChatMessagePartTypeText,
					Text: msg.Content,
				})
			}
			for _, img := range msg.Images {
				item.MultiContent = append(item.MultiContent, imagePart(img))
			}
		}
		items = append(items, item)
	}
	return items
}

func imagePart(dataURL string) einoschema.ChatMessagePart {
	mimeType := ""
	if rest, ok := strings.CutPrefix(dataURL, "data:"); ok {
		if idx := strings.Index(rest, ";"); idx > 0 {
			mimeType = rest[:idx]
		}
	}
	return einoschema.ChatMessagePart{
		Type: einoschema.ChatMessagePartTypeImageURL,
		ImageURL: &einoschema.ChatMessageImageURL{
			URL:      dataURL,
			MIMEType: mimeType,
		},
	}
}

func einoParams(input map[string]any) map[string]*einoschema.ParameterInfo {
	properties, _ := input["properties"].(map[string]any)
	required := map[string]bool{}
	for _, name := range toStringSlice(input["required"]) {
		required[name] = true
	}
	params := make(map[string]*einoschema.ParameterInfo, len(properties))
	for name, raw := range properties {
		prop, _ := raw.(map[string]any)
		params[name] = einoParam(prop, required[name])
	}
	return params
}

func einoParam(prop map[string]any, required bool) *einoschema.ParameterInfo {
	desc, _ := prop["description"].(string)
	pType, _ := prop["type"].(string)
	param := &einoschema.ParameterInfo{Desc: desc, Required: required}
	switch pType {
	case "integer":
		param.Type = einoschema.Integer
	case "number":
		param.Type = einoschema.Number
	case "boolean":
		param.Type = einoschema.Boolean
	case "array":
		param.Type = einoschema.Array
		if items, ok := prop["items"].(map[string]any); ok {
			param.ElemInfo = einoParam(items, false)
		}
	case "object":
		param.Type = einoschema.Object
		param.SubParams = einoParams(prop)
	default:
		param.Type = einoschema.String
	}
	return param
}

func toStringSlice(val any) []string {
	switch v := val.(type) {
	case []string:
		return v
	case []any:
		out := make([]string, 0, len(v))
		for _, it := range v {
			if s, ok := it.(string); ok {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}
