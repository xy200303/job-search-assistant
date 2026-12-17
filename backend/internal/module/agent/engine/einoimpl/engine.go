package einoimpl

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/cloudwego/eino/adk"
	"github.com/cloudwego/eino/components/tool"
	"github.com/cloudwego/eino/compose"
	"github.com/cloudwego/eino/schema"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
)

const (
	maxIterations  = 40
	maxRelayImages = 4
)

// EinoEngine is the ONLY package in the repository permitted to import github.com/cloudwego/eino*.
type EinoEngine struct{}

func New() *EinoEngine {
	return &EinoEngine{}
}

var _ engine.Engine = (*EinoEngine)(nil)

type imageRelay struct {
	mu     sync.Mutex
	images []string
}

func (r *imageRelay) Push(dataURL string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.images) >= maxRelayImages {
		return false
	}
	r.images = append(r.images, dataURL)
	return true
}

func (r *imageRelay) drain() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.images) == 0 {
		return nil
	}
	out := r.images
	r.images = nil
	return out
}

// roundMiddleware hooks into ADK's official state rewrite seam before every model invocation:
// 1) Injects any tool-read images as a User MultiContent message (never stuffing MBs of Base64 into Role=Tool).
// 2) Triggers optional per-step billing pre-hold (`cb.OnStepBefore`) for multi-step ReAct loops.
type roundMiddleware struct {
	*adk.BaseChatModelAgentMiddleware
	relay     *imageRelay
	vision    bool
	stepCount int
	cb        *engine.TurnCallbacks
}

func (m *roundMiddleware) BeforeModelRewriteState(
	ctx context.Context,
	state *adk.ChatModelAgentState,
	_ *adk.ModelContext,
) (context.Context, *adk.ChatModelAgentState, error) {
	m.stepCount++
	if m.vision && m.relay != nil {
		if imgs := m.relay.drain(); len(imgs) > 0 {
			parts := []schema.ChatMessagePart{
				{Type: schema.ChatMessagePartTypeText, Text: "以下是工具读取到的现场图片，请结合图像内容回答："},
			}
			for _, img := range imgs {
				parts = append(parts, imagePart(img))
			}
			state.Messages = append(state.Messages, &schema.Message{
				Role:         schema.User,
				MultiContent: parts,
			})
		}
	}
	if m.cb != nil && m.cb.OnStepBefore != nil {
		est := 128
		for _, msg := range state.Messages {
			est += estimateTokens(msg.Content)
		}
		if err := m.cb.OnStepBefore(ctx, m.stepCount, est); err != nil {
			return ctx, state, err
		}
	}
	return ctx, state, nil
}

type adkTool struct {
	def engine.Tool
}

func (t *adkTool) Info(_ context.Context) (*schema.ToolInfo, error) {
	return &schema.ToolInfo{
		Name:        t.def.Code,
		Desc:        t.def.Description,
		ParamsOneOf: schema.NewParamsOneOfByParams(einoParams(t.def.InputSchema)),
	}, nil
}

func (t *adkTool) InvokableRun(ctx context.Context, argumentsInJSON string, _ ...tool.Option) (string, error) {
	if strings.TrimSpace(argumentsInJSON) == "" {
		argumentsInJSON = "{}"
	}
	out, err := t.def.Run(ctx, engine.ToolCall{
		Name:      t.def.Code,
		Arguments: argumentsInJSON,
	})
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(ctx.Err(), context.Canceled) {
			return "", ctx.Err()
		}
		// Never return non-nil business errors to ADK Runner (which aborts the whole turn);
		// return readable failure text so the model can adjust or inform the user cleanly.
		return engine.ToolFailurePrefix + err.Error(), nil
	}
	return out, nil
}

func (e *EinoEngine) ExecuteTurn(ctx context.Context, in engine.TurnInput, cb *engine.TurnCallbacks) (engine.TurnReply, error) {
	var reply engine.TurnReply
	if strings.TrimSpace(in.UpstreamAPIKey) == "" || !strings.HasPrefix(in.UpstreamBaseURL, "http") {
		return reply, fmt.Errorf("当前模型接入点尚未配置有效的 API 地址或 API Key，请前往「管理后台 → Agent管理 → 模型管理」完成配置")
	}

	chatModel, err := newToolCallingModel(ctx, in)
	if err != nil {
		return reply, err
	}

	einoTools := make([]tool.BaseTool, 0, len(in.Tools))
	canCallTools := slices.Contains(in.Capabilities, "tool_call") || len(in.Capabilities) == 0
	if canCallTools {
		for _, def := range in.Tools {
			einoTools = append(einoTools, &adkTool{def: def})
		}
	}

	vision := slices.Contains(in.Capabilities, "vision")
	relay := &imageRelay{}
	mw := &roundMiddleware{
		BaseChatModelAgentMiddleware: &adk.BaseChatModelAgentMiddleware{},
		relay:                        relay,
		vision:                       vision,
		cb:                           cb,
	}
	runCtx := engine.WithImageRelay(ctx, relay)

	agentCfg := &adk.ChatModelAgentConfig{
		Name:          "aether-pm-hub-agent",
		Description:   "物业业务中枢智能体",
		Instruction:   in.Instruction,
		Model:         chatModel,
		MaxIterations: maxIterations,
		Handlers:      []adk.ChatModelAgentMiddleware{mw},
	}
	if len(einoTools) > 0 {
		agentCfg.ToolsConfig = adk.ToolsConfig{
			ToolsNodeConfig: compose.ToolsNodeConfig{Tools: einoTools},
		}
	}

	adkAgent, err := adk.NewChatModelAgent(ctx, agentCfg)
	if err != nil {
		return reply, err
	}

	runner := adk.NewRunner(ctx, adk.RunnerConfig{
		Agent:           adkAgent,
		EnableStreaming: true,
	})
	iter := runner.Run(runCtx, classicMessages(in.Messages))

	toolStartTimes := make(map[string]time.Time)
	roundIdx := 0

	for {
		event, ok := iter.Next()
		if !ok {
			break
		}
		if event == nil {
			continue
		}
		if event.Err != nil {
			if errors.Is(ctx.Err(), context.Canceled) {
				return reply, ctx.Err()
			}
			return reply, event.Err
		}
		if event.Output == nil || event.Output.MessageOutput == nil {
			continue
		}
		variant := event.Output.MessageOutput

		// Tool execution output emitted by ADK ToolsNode
		if variant.Role == schema.Tool {
			if variant.Message != nil && cb != nil && cb.OnToolFinished != nil {
				callID := variant.Message.ToolCallID
				var elapsed int64
				if st, exists := toolStartTimes[callID]; exists {
					elapsed = time.Since(st).Milliseconds()
					delete(toolStartTimes, callID)
				}
				content := variant.Message.Content
				failed := strings.HasPrefix(content, engine.ToolFailurePrefix)
				if err := cb.OnToolFinished(callID, variant.ToolName, content, failed, elapsed); err != nil {
					return reply, err
				}
			}
			continue
		}

		// Non-streaming fallback if upstream ignored `stream: true`
		if !variant.IsStreaming || variant.MessageStream == nil {
			if variant.Message != nil {
				roundIdx++
				if variant.Message.ReasoningContent != "" {
					reply.Thinking = variant.Message.ReasoningContent
					if cb != nil && cb.OnThinkingDelta != nil {
						_ = cb.OnThinkingDelta(variant.Message.ReasoningContent)
					}
				}
				if variant.Message.Content != "" {
					reply.Text = variant.Message.Content
					if cb != nil && cb.OnTextDelta != nil {
						_ = cb.OnTextDelta(variant.Message.Content)
					}
				}
				var pTok, cTok int
				if variant.Message.ResponseMeta != nil && variant.Message.ResponseMeta.Usage != nil {
					pTok = variant.Message.ResponseMeta.Usage.PromptTokens
					cTok = variant.Message.ResponseMeta.Usage.CompletionTokens
				}
				if pTok <= 0 {
					pTok = estimateTokens(in.Instruction) + 64
				}
				if cTok <= 0 {
					cTok = estimateTokens(variant.Message.ReasoningContent + variant.Message.Content)
				}
				reply.TotalPromptTokens += pTok
				reply.TotalCompletionTokens += cTok
				hasCalls := len(variant.Message.ToolCalls) > 0
				if cb != nil && cb.OnStepUsage != nil {
					cb.OnStepUsage(roundIdx, pTok, cTok, hasCalls)
				}
				for _, tc := range variant.Message.ToolCalls {
					args := tc.Function.Arguments
					if strings.TrimSpace(args) == "" {
						args = "{}"
					}
					toolStartTimes[tc.ID] = time.Now()
					if cb != nil && cb.OnToolStarted != nil {
						_ = cb.OnToolStarted(engine.ToolCall{
							ID:        tc.ID,
							Name:      tc.Function.Name,
							Arguments: args,
						})
					}
				}
			}
			continue
		}

		// Streaming round consumption
		roundIdx++
		var (
			textBuf      strings.Builder
			reasoningBuf strings.Builder
			roundPrompt  int
			roundCompl   int
		)
		calls := newStreamToolCalls()

		for {
			chunk, recvErr := variant.MessageStream.Recv()
			if errors.Is(recvErr, io.EOF) {
				break
			}
			if recvErr != nil {
				if errors.Is(ctx.Err(), context.Canceled) {
					return reply, ctx.Err()
				}
				return reply, recvErr
			}
			if chunk == nil {
				continue
			}
			if chunk.ReasoningContent != "" {
				reasoningBuf.WriteString(chunk.ReasoningContent)
				if cb != nil && cb.OnThinkingDelta != nil {
					if err := cb.OnThinkingDelta(chunk.ReasoningContent); err != nil {
						return reply, err
					}
				}
			}
			if chunk.Content != "" {
				textBuf.WriteString(chunk.Content)
				if cb != nil && cb.OnTextDelta != nil {
					if err := cb.OnTextDelta(chunk.Content); err != nil {
						return reply, err
					}
				}
			}
			if chunk.ResponseMeta != nil && chunk.ResponseMeta.Usage != nil {
				if chunk.ResponseMeta.Usage.PromptTokens > 0 {
					roundPrompt = chunk.ResponseMeta.Usage.PromptTokens
				}
				if chunk.ResponseMeta.Usage.CompletionTokens > 0 {
					roundCompl = chunk.ResponseMeta.Usage.CompletionTokens
				}
			}
			calls.merge(chunk.ToolCalls)
		}

		mergedCalls := calls.list()
		if roundPrompt <= 0 {
			roundPrompt = estimateTokens(in.Instruction) + 64
		}
		if roundCompl <= 0 {
			roundCompl = estimateTokens(reasoningBuf.String() + textBuf.String())
			for _, mc := range mergedCalls {
				roundCompl += estimateTokens(mc.Function.Arguments)
			}
		}
		reply.TotalPromptTokens += roundPrompt
		reply.TotalCompletionTokens += roundCompl
		if cb != nil && cb.OnStepUsage != nil {
			cb.OnStepUsage(roundIdx, roundPrompt, roundCompl, len(mergedCalls) > 0)
		}

		if len(mergedCalls) > 0 {
			for _, tc := range mergedCalls {
				toolStartTimes[tc.ID] = time.Now()
				if cb != nil && cb.OnToolStarted != nil {
					if err := cb.OnToolStarted(engine.ToolCall{
						ID:        tc.ID,
						Name:      tc.Function.Name,
						Arguments: tc.Function.Arguments,
					}); err != nil {
						return reply, err
					}
				}
			}
			continue
		}

		reply.Text = textBuf.String()
		reply.Thinking = reasoningBuf.String()
	}

	return reply, nil
}

// streamToolCalls merges fragmented streaming tool call deltas by `*chunk.Index` (or `chunk.ID` fallback)
// and guarantees non-empty `"{}"` JSON arguments so downstream unmarshaling never fails.
type streamToolCalls struct {
	order []int
	calls map[int]*schema.ToolCall
}

func newStreamToolCalls() *streamToolCalls {
	return &streamToolCalls{calls: make(map[int]*schema.ToolCall)}
}

func (s *streamToolCalls) merge(chunks []schema.ToolCall) {
	for _, chunk := range chunks {
		key := len(s.order)
		if chunk.Index != nil {
			key = *chunk.Index
		} else if chunk.ID != "" {
			key = -1
			for idx, existing := range s.calls {
				if existing.ID == chunk.ID {
					key = idx
					break
				}
			}
			if key < 0 {
				key = len(s.order)
			}
		}
		call, exists := s.calls[key]
		if !exists {
			call = &schema.ToolCall{}
			s.calls[key] = call
			s.order = append(s.order, key)
		}
		if chunk.ID != "" && call.ID == "" {
			call.ID = chunk.ID
		}
		if chunk.Type != "" && call.Type == "" {
			call.Type = chunk.Type
		}
		if chunk.Function.Name != "" && call.Function.Name == "" {
			call.Function.Name = chunk.Function.Name
		}
		call.Function.Arguments += chunk.Function.Arguments
	}
}

func (s *streamToolCalls) list() []schema.ToolCall {
	out := make([]schema.ToolCall, 0, len(s.order))
	for _, key := range s.order {
		c := s.calls[key]
		if c == nil || c.Function.Name == "" {
			continue
		}
		if strings.TrimSpace(c.Function.Arguments) == "" {
			c.Function.Arguments = "{}"
		}
		out = append(out, *c)
	}
	return out
}

func estimateTokens(s string) int {
	n := utf8.RuneCountInString(s)
	if n < 8 {
		return 8
	}
	return max(8, (n*2)/3)
}
