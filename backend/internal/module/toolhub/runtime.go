package toolhub

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	careercontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/career/contract"
	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	mcpcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/mcphub/contract"
	bridgecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolbridge/contract"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
	"github.com/google/uuid"
)

// Invocation carries the trusted execution context for a single tool call.
type Invocation struct {
	SessionAttachment func(context.Context, string) (string, int64)
	TraceID           string
	TenantID          string
	UserID            string
	ProjectID         string
	SessionID         string
	Principal         *middleware.Principal
	PermMode          string // workspace_edit | confirm | readonly
	BoundDeviceID     string
	BoundLocalPath    string
	Code              string
	Args              map[string]any
	OnConfirm         func(prompt toolcontract.ConfirmPrompt)
	OnAsk             func(prompt toolcontract.AskPrompt)
	OnDeliverable     func(notice toolcontract.DeliverableNotice)
}

// Runtime is the SINGLE unified entry point for all tool discovery, RBAC checks,
// human-in-the-loop write approvals, execution (Runbox / Career / Remote MCP / Desktop WS), and audit logging.
type Runtime struct {
	resumes    careercontract.Resumes
	store      *database.Store
	career     careercontract.Service
	mcpHub     mcpcontract.Service
	bridge     bridgecontract.Service
	tickets    *bridgecontract.TicketGuard
	sandbox    sandbox.Backend
	files      filecontract.Service
	confirms   *PendingConfirmRegistry
	grants     *SessionGrants
	asks       *AskRegistry
	specs      map[string]toolcontract.ToolSpec
	httpClient *http.Client
}

func NewRuntime(
	store *database.Store,
	career careercontract.Service,
	bridge bridgecontract.Service,
	tickets *bridgecontract.TicketGuard,
) *Runtime {
	specMap := make(map[string]toolcontract.ToolSpec)
	for _, sp := range toolcontract.BuiltinCatalog() {
		specMap[sp.Code] = sp
	}
	return &Runtime{
		store:      store,
		career:     career,
		bridge:     bridge,
		tickets:    tickets,
		confirms:   NewPendingConfirmRegistry(),
		grants:     NewSessionGrants(),
		asks:       NewAskRegistry(),
		specs:      specMap,
		httpClient: &http.Client{Timeout: 25 * time.Second},
	}
}

func (r *Runtime) WithResumes(s careercontract.Resumes) *Runtime { r.resumes = s; return r }

func (r *Runtime) WithSandbox(sb sandbox.Backend, files filecontract.Service) *Runtime {
	r.sandbox = sb
	r.files = files
	return r
}

func (r *Runtime) WithMCPHub(mcp mcpcontract.Service) *Runtime {
	r.mcpHub = mcp
	return r
}

func (r *Runtime) SandboxEnabled() bool {
	return r != nil && r.sandbox != nil && r.sandbox.Enabled()
}

func (r *Runtime) LookupSpec(ctx context.Context, tenantID, code string) (toolcontract.ToolSpec, bool) {
	if sp, ok := r.specs[code]; ok {
		return sp, true
	}
	for _, dyn := range r.dynamicConnectorSpecs(ctx, tenantID) {
		if dyn.Code == code {
			return dyn, true
		}
	}
	return toolcontract.ToolSpec{}, false
}

// ResolveConfirm completes a pending write-operation confirmation from the user UI.
func (r *Runtime) ResolveConfirm(ctx context.Context, tenantID, userID, sessionID, ticketID string, dec ConfirmDecision) error {
	toolCode, err := r.confirms.Resolve(ticketID, tenantID, userID, dec)
	if err != nil {
		return err
	}
	status := "rejected"
	if dec.Approved {
		status = "approved"
		if dec.Remember && sessionID != "" && toolCode != "" {
			r.grants.Allow(tenantID, userID, sessionID, toolCode)
		}
	}
	if r.store != nil && r.store.DB != nil {
		_ = r.store.DB.WithContext(ctx).Exec(`
			UPDATE confirm_tickets
			SET status = ?, decided_by = NULLIF(?, '')::uuid, decided_at = NOW()
			WHERE id = ? AND tenant_id = ?
		`, status, userID, ticketID, tenantID).Error
	}
	return nil
}

// ResolveAsk completes an interactive `assistant_ask_user` prompt from the user UI.
func (r *Runtime) ResolveAsk(tenantID, userID, askID string, dec AskDecision) error {
	return r.asks.Resolve(askID, tenantID, userID, dec)
}

// BuildModelTools returns the minimal meta-tool surface (`search_tools`, `call_tool`, `assistant_ask_user`)
// bound to the current turn's trusted Invocation scope, keeping first-turn prompt ultra-lightweight (fast TTFT).
func (r *Runtime) BuildModelTools(baseInv Invocation) []engine.Tool {
	entryCodes := []string{
		toolcontract.ToolSearchTools,
		toolcontract.ToolCallTool,
		toolcontract.ToolAskUser,
	}
	if r.resumes != nil {
		entryCodes = append(entryCodes, toolcontract.ToolResume)
	}
	if r.SandboxEnabled() {
		entryCodes = append(entryCodes,
			toolcontract.ToolSandboxExec,
			toolcontract.ToolSendFile,
			toolcontract.ToolReadImage,
		)
	}
	out := make([]engine.Tool, 0, len(entryCodes))
	for _, code := range entryCodes {
		spec := r.specs[code]
		c := code
		out = append(out, engine.Tool{
			Code:        spec.Code,
			Title:       spec.Title,
			Description: spec.Description,
			InputSchema: spec.InputSchema,
			Run: func(ctx context.Context, call engine.ToolCall) (string, error) {
				var args map[string]any
				if strings.TrimSpace(call.Arguments) != "" {
					if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
						return "", fmt.Errorf("参数不是合法的 JSON 对象: %v", err)
					}
				}
				if args == nil {
					args = map[string]any{}
				}
				inv := baseInv
				inv.Code = c
				inv.Args = args
				res, err := r.Run(ctx, inv)
				if err != nil {
					return "", err
				}
				raw, _ := json.Marshal(res)
				return string(raw), nil
			},
		})
	}
	return out
}

// Run executes a tool call through the unified security, confirmation, and audit pipeline.
func (r *Runtime) Run(ctx context.Context, inv Invocation) (any, error) {
	if inv.Code == toolcontract.ToolSearchTools {
		return r.searchTools(ctx, inv), nil
	}
	if inv.Code == toolcontract.ToolCallTool {
		targetName, _ := inv.Args["name"].(string)
		targetName = strings.TrimSpace(targetName)
		if targetName == "" {
			return nil, fmt.Errorf("缺少必填参数 name（请先用 search_tools 检索可用工具名）")
		}
		if targetName == toolcontract.ToolSearchTools || targetName == toolcontract.ToolCallTool {
			return nil, fmt.Errorf("元工具不能通过 call_tool 递归调用")
		}
		targetArgs, _ := inv.Args["arguments"].(map[string]any)
		if targetArgs == nil {
			targetArgs = map[string]any{}
		}
		next := inv
		next.Code = targetName
		next.Args = targetArgs
		return r.Run(ctx, next)
	}

	spec, exists := r.LookupSpec(ctx, inv.TenantID, inv.Code)
	if !exists {
		return nil, fmt.Errorf("工具 %q 未注册或当前租户未启用，请先调用 search_tools 查看可用工具", inv.Code)
	}

	if !hasToolPerm(inv.Principal, spec.Perms) {
		return nil, fmt.Errorf("当前账号缺少调用工具 %q 所需的权限", spec.Title)
	}

	if err := r.enforceConnectorRolePolicy(ctx, inv, spec); err != nil {
		return nil, err
	}

	if !spec.ReadOnly && inv.PermMode == "readonly" {
		return nil, fmt.Errorf("当前会话处于「只读模式」，已拦截写操作工具 %s（%s）", spec.Title, spec.Code)
	}

	if inv.Code == toolcontract.ToolAskUser {
		return r.runAskUser(ctx, inv)
	}

	var confirmedTicketID string
	if spec.Confirm && r.needsHumanConfirm(inv, spec) {
		tktID, err := r.waitForConfirm(ctx, inv, spec)
		if err != nil {
			r.recordToolAudit(ctx, inv, spec, "", nil, err, 0)
			return nil, err
		}
		confirmedTicketID = tktID
	} else if spec.Confirm && r.tickets != nil {
		// Auto-approved by session grant or workspace_edit on non-high-risk tool: still mint 1-time ticket for Desktop executor
		tktID := uuid.NewString()
		r.tickets.IssueApproved(bridgecontract.ConfirmTicket{
			ID:        tktID,
			TenantID:  inv.TenantID,
			UserID:    inv.UserID,
			ToolName:  spec.Code,
			ExpiresAt: time.Now().Add(2 * time.Minute),
		})
		confirmedTicketID = tktID
	}

	start := time.Now()
	result, execErr := r.dispatch(ctx, inv, spec, confirmedTicketID)
	elapsed := time.Since(start)
	r.recordToolAudit(ctx, inv, spec, confirmedTicketID, result, execErr, elapsed)
	return result, execErr
}

func (r *Runtime) needsHumanConfirm(inv Invocation, spec toolcontract.ToolSpec) bool {
	if !spec.Confirm {
		return false
	}
	if r.grants.IsAllowed(inv.TenantID, inv.UserID, inv.SessionID, spec.Code) {
		return false
	}
	if inv.PermMode == "workspace_edit" && spec.Risk != "high" {
		return false
	}
	return true
}

func (r *Runtime) waitForConfirm(ctx context.Context, inv Invocation, spec toolcontract.ToolSpec) (string, error) {
	if inv.OnConfirm == nil {
		return "", fmt.Errorf("写工具 %s 需要人工确认，当前非交互通道已自动拦截", spec.Title)
	}
	ticketID, ch := r.confirms.Create(inv.TenantID, inv.UserID, spec.Code)
	defer r.confirms.Discard(ticketID)

	argsBytes, _ := json.Marshal(inv.Args)
	summary := spec.Effect
	if summary == "" {
		summary = fmt.Sprintf("申请执行写操作：%s", spec.Title)
	}
	risk := spec.Risk
	if risk == "" {
		risk = "medium"
	}

	if r.store != nil && r.store.DB != nil && inv.SessionID != "" {
		_ = r.store.DB.WithContext(ctx).Exec(`
			INSERT INTO confirm_tickets (id, tenant_id, session_id, user_id, target_kind, target_name, tool_name, args_json, summary_text, risk_level, status, expires_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, 'pending', ?)
		`, ticketID, inv.TenantID, inv.SessionID, inv.UserID, spec.SourceKind, spec.Title, spec.Code, string(argsBytes), summary, risk, time.Now().Add(interactiveTimeout)).Error
	}

	inv.OnConfirm(toolcontract.ConfirmPrompt{
		TicketID:    ticketID,
		TargetKind:  spec.SourceKind,
		TargetName:  spec.Title,
		ToolName:    spec.Code,
		RiskLevel:   risk,
		Summary:     summary,
		ArgsPreview: truncateStr(string(argsBytes), 400),
		TimeoutSec:  int(interactiveTimeout.Seconds()),
		Arguments:   inv.Args,
	})

	timer := time.NewTimer(interactiveTimeout)
	defer timer.Stop()

	select {
	case dec := <-ch:
		if !dec.Approved {
			if strings.TrimSpace(dec.Note) != "" {
				return "", fmt.Errorf("用户拒绝了该操作，补充说明：%s", strings.TrimSpace(dec.Note))
			}
			return "", fmt.Errorf("用户取消了写操作 %s", spec.Title)
		}
		if r.tickets != nil {
			r.tickets.IssueApproved(bridgecontract.ConfirmTicket{
				ID:        ticketID,
				TenantID:  inv.TenantID,
				UserID:    inv.UserID,
				ToolName:  spec.Code,
				ExpiresAt: time.Now().Add(2 * time.Minute),
			})
		}
		return ticketID, nil
	case <-timer.C:
		return "", fmt.Errorf("等待用户确认超时，写操作 %s 已自动取消", spec.Title)
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (r *Runtime) runAskUser(ctx context.Context, inv Invocation) (any, error) {
	if inv.OnAsk == nil {
		return map[string]any{"cancelled": true, "reason": "non_interactive_channel"}, nil
	}
	title, _ := inv.Args["title"].(string)
	if strings.TrimSpace(title) == "" {
		title = "请确认以下偏好选项"
	}
	rawQs, _ := inv.Args["questions"].([]any)
	questions := make([]toolcontract.AskQuestionSpec, 0, len(rawQs))
	for i, item := range rawQs {
		qm, ok := item.(map[string]any)
		if !ok {
			continue
		}
		qid, _ := qm["id"].(string)
		if qid == "" {
			qid = fmt.Sprintf("q%d", i+1)
		}
		qText, _ := qm["question"].(string)
		multi, _ := qm["multi_select"].(bool)
		var opts []toolcontract.AskQuestionOption
		if rawOpts, ok := qm["options"].([]any); ok {
			for _, ro := range rawOpts {
				if s, ok := ro.(string); ok && strings.TrimSpace(s) != "" {
					opts = append(opts, toolcontract.AskQuestionOption{Value: s, Label: s})
				}
			}
		}
		if qText != "" && len(opts) > 0 {
			questions = append(questions, toolcontract.AskQuestionSpec{
				ID:          qid,
				Question:    qText,
				MultiSelect: multi,
				Options:     opts,
			})
		}
	}
	if len(questions) == 0 {
		return nil, fmt.Errorf("questions 不能为空")
	}

	askID, ch := r.asks.Create(inv.TenantID, inv.UserID)
	defer r.asks.Discard(askID)

	inv.OnAsk(toolcontract.AskPrompt{
		AskID:      askID,
		Title:      title,
		Questions:  questions,
		TimeoutSec: int(interactiveTimeout.Seconds()),
	})

	timer := time.NewTimer(interactiveTimeout)
	defer timer.Stop()

	select {
	case dec := <-ch:
		if dec.Cancelled {
			return map[string]any{"skipped": true, "note": "用户跳过了选择，请按稳妥默认口径继续处理"}, nil
		}
		return map[string]any{"answers": dec.Answers}, nil
	case <-timer.C:
		return map[string]any{"skipped": true, "note": "等待回复超时"}, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (r *Runtime) searchTools(ctx context.Context, inv Invocation) any {
	query, _ := inv.Args["query"].(string)
	domain, _ := inv.Args["domain"].(string)
	detail, _ := inv.Args["detail"].(bool)
	limit := 10
	if l, ok := inv.Args["limit"].(float64); ok && l > 0 && l <= 50 {
		limit = int(l)
	}

	allSpecs := make([]toolcontract.ToolSpec, 0, len(r.specs)+8)
	desktopOnline := r.bridge != nil && r.bridge.OnlineDesktopCount() > 0
	sandboxOnline := r.SandboxEnabled()

	for _, sp := range toolcontract.BuiltinCatalog() {
		if sp.Code == toolcontract.ToolSearchTools || sp.Code == toolcontract.ToolCallTool {
			continue
		}
		if (sp.Code == toolcontract.ToolResume || sp.Code == toolcontract.ToolListResumes || sp.Code == toolcontract.ToolGetResume) && r.resumes == nil {
			continue
		}
		if sp.Domain == "sandbox" && !sandboxOnline && sp.Code != toolcontract.ToolReadImage {
			continue
		}
		if sp.Domain == "desktop" && !desktopOnline && inv.BoundLocalPath == "" {
			continue
		}
		allSpecs = append(allSpecs, sp)
	}
	allSpecs = append(allSpecs, r.dynamicConnectorSpecs(ctx, inv.TenantID)...)

	tokens := splitSearchTokens(query)
	type scoredSpec struct {
		spec  toolcontract.ToolSpec
		score int
	}
	scored := make([]scoredSpec, 0, len(allSpecs))
	for _, sp := range allSpecs {
		if !hasToolPerm(inv.Principal, sp.Perms) {
			continue
		}
		if r.enforceConnectorRolePolicy(ctx, inv, sp) != nil {
			continue
		}
		if domain != "" && sp.Domain != domain {
			continue
		}
		sc := 1
		if len(tokens) > 0 {
			sc = scoreToolSpec(sp, tokens)
			if sc <= 0 {
				continue
			}
		}
		scored = append(scored, scoredSpec{spec: sp, score: sc})
	}

	sort.Slice(scored, func(i, j int) bool {
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		if scored[i].spec.Domain != scored[j].spec.Domain {
			return scored[i].spec.Domain < scored[j].spec.Domain
		}
		return scored[i].spec.Code < scored[j].spec.Code
	})

	matched := make([]toolcontract.ToolSpec, 0, len(scored))
	for _, item := range scored {
		matched = append(matched, item.spec)
	}

	total := len(matched)
	if len(matched) > limit {
		matched = matched[:limit]
	}

	includeSchema := detail || total <= 5
	items := make([]map[string]any, 0, len(matched))
	for _, sp := range matched {
		entry := map[string]any{
			"name":        sp.Code,
			"title":       sp.Title,
			"domain":      sp.Domain,
			"source_kind": sp.SourceKind,
			"read_only":   sp.ReadOnly,
			"confirm":     sp.Confirm,
			"summary":     sp.Description,
		}
		if includeSchema {
			entry["input_schema"] = sp.InputSchema
		}
		items = append(items, entry)
	}

	res := map[string]any{
		"total":            total,
		"desktop_online":   desktopOnline,
		"bound_local_path": inv.BoundLocalPath,
		"tools":            items,
	}
	if total == 0 {
		res["hint"] = "未找到匹配工具；可尝试置空 query 查看全部可用工具，或按 domain (career / connector / dossier / desktop) 筛选"
	}
	return res
}

func (r *Runtime) dynamicConnectorSpecs(ctx context.Context, tenantID string) []toolcontract.ToolSpec {
	if tenantID == "" {
		return nil
	}
	if r.mcpHub != nil {
		discovered, err := r.mcpHub.ListDynamicTools(ctx, tenantID)
		if err == nil {
			out := make([]toolcontract.ToolSpec, 0, len(discovered))
			for _, dt := range discovered {
				cleanCode := strings.ReplaceAll(dt.ServerCode, "-", "_")
				if dt.Name == "__generic_query__" {
					out = append(out, toolcontract.ToolSpec{
						Code:        "mcp_" + cleanCode + "_query",
						Title:       dt.ServerName + " · 数据查询",
						Domain:      "connector",
						SourceKind:  "remote_mcp",
						ReadOnly:    true,
						Perms:       []string{"workspace.connector.read"},
						Description: dt.Description,
						InputSchema: dt.InputSchema,
					})
					continue
				}
				titleSuffix := dt.Title
				if titleSuffix == "" {
					titleSuffix = dt.Name
				}
				fullTitle := dt.ServerName + " · " + titleSuffix
				perms := []string{"workspace.connector.read"}
				var risk, effect string
				if !dt.ReadOnly {
					perms = []string{"workspace.chat.invoke"}
					risk = "medium"
					effect = fmt.Sprintf("将通过外部 MCP 连接器「%s」执行写操作：%s", dt.ServerName, titleSuffix)
				}
				desc := dt.Description
				if desc == "" {
					desc = fmt.Sprintf("调用「%s」外部 MCP 工具 %s", dt.ServerName, dt.Name)
				}
				out = append(out, toolcontract.ToolSpec{
					Code:        "mcp__" + cleanCode + "__" + dt.Name,
					Title:       fullTitle,
					Domain:      "connector",
					SourceKind:  "remote_mcp",
					ReadOnly:    dt.ReadOnly,
					Confirm:     !dt.ReadOnly,
					Risk:        risk,
					Effect:      effect,
					Perms:       perms,
					Description: desc,
					InputSchema: dt.InputSchema,
				})
			}
			return out
		}
	}
	if r.store == nil || r.store.DB == nil {
		return nil
	}
	type mcpRow struct {
		Code        string `gorm:"column:code"`
		Name        string `gorm:"column:name"`
		EndpointURL string `gorm:"column:endpoint_url"`
	}
	var rows []mcpRow
	_ = r.store.DB.WithContext(ctx).Raw(`
		SELECT code, name, endpoint_url
		FROM mcp_servers
		WHERE tenant_id = ? AND enabled = TRUE AND has_mcp = TRUE AND is_builtin = FALSE
	`, tenantID).Scan(&rows).Error

	out := make([]toolcontract.ToolSpec, 0, len(rows))
	for _, rw := range rows {
		cleanCode := strings.ReplaceAll(rw.Code, "-", "_")
		out = append(out, toolcontract.ToolSpec{
			Code:        "mcp_" + cleanCode + "_query",
			Title:       rw.Name + " · 数据查询",
			Domain:      "connector",
			SourceKind:  "remote_mcp",
			ReadOnly:    true,
			Perms:       []string{"workspace.connector.read"},
			Description: fmt.Sprintf("通过外部 MCP 协议调用「%s」业务系统查询实时业务数据（端点：%s）", rw.Name, rw.EndpointURL),
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"tool", "params"},
				"properties": map[string]any{
					"tool":   map[string]any{"type": "string", "description": "外部 MCP 服务器上的具体工具名"},
					"params": map[string]any{"type": "object", "description": "查询参数对象"},
				},
			},
		})
	}
	return out
}

func (r *Runtime) dispatch(ctx context.Context, inv Invocation, spec toolcontract.ToolSpec, ticketID string) (any, error) {
	switch inv.Code {
	case toolcontract.ToolSandboxExec:
		return r.runSandboxExec(ctx, inv)

	case toolcontract.ToolSandboxList:
		return r.runSandboxList(ctx, inv)

	case toolcontract.ToolSandboxRead:
		return r.runSandboxRead(ctx, inv)

	case toolcontract.ToolSandboxWrite:
		return r.runSandboxWrite(ctx, inv)

	case toolcontract.ToolSendFile:
		return r.runSendFile(ctx, inv)

	case toolcontract.ToolReadImage:
		return r.runReadImage(ctx, inv)

	case toolcontract.ToolWebFetch:
		return r.runWebFetch(ctx, inv)

	case toolcontract.ToolResume, toolcontract.ToolListResumes, toolcontract.ToolGetResume:
		return r.resumeTool(ctx, inv)
	case toolcontract.ToolSearchJobs, toolcontract.ToolMatch, toolcontract.ToolRelated:
		if r.career == nil {
			return nil, fmt.Errorf("未配置已发布的岗位数据")
		}
		id, _ := inv.Args["occupation_id"].(string)
		switch inv.Code {
		case toolcontract.ToolSearchJobs:
			query, _ := inv.Args["query"].(string)
			city, _ := inv.Args["city"].(string)
			return r.career.Search(query, city, id, intFromMap(inv.Args, "offset", 0))
		case toolcontract.ToolMatch:
			skills, err := stringList(inv.Args["skills"])
			if err != nil {
				return nil, err
			}
			return r.career.Match(skills)
		default:
			return r.career.Related(ctx,id)
		}
	case toolcontract.ToolConnectorList:
		if r.store == nil || r.store.DB == nil {
			return map[string]any{"connectors": []any{}}, nil
		}
		type cItem struct {
			Code      string `json:"code" gorm:"column:code"`
			Name      string `json:"name" gorm:"column:name"`
			Transport string `json:"transport" gorm:"column:transport"`
			Enabled   bool   `json:"enabled" gorm:"column:enabled"`
		}
		var list []cItem
		_ = r.store.DB.WithContext(ctx).Raw(`
			SELECT code, name, transport, enabled FROM mcp_servers WHERE tenant_id = ? ORDER BY created_at ASC
		`, inv.TenantID).Scan(&list).Error
		return map[string]any{"total": len(list), "connectors": list}, nil

	case toolcontract.ToolDossierList:
		if r.store == nil || r.store.DB == nil {
			return map[string]any{"files": []any{}}, nil
		}
		kw, _ := inv.Args["keyword"].(string)
		type dItem struct {
			ID         string  `json:"id" gorm:"column:id"`
			FileID     *string `json:"file_id,omitempty" gorm:"column:file_id"`
			SourceKind string  `json:"source_kind" gorm:"column:source_kind"`
			FileName   string  `json:"file_name" gorm:"column:file_name"`
			FileExt    string  `json:"file_ext" gorm:"column:file_ext"`
			SizeBytes  int64   `json:"size_bytes" gorm:"column:size_bytes"`
			CreatedAt  string  `json:"created_at" gorm:"column:created_at"`
		}
		var files []dItem
		q := `SELECT id::text AS id, file_id::text AS file_id, source_kind, file_name, file_ext, size_bytes, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS created_at FROM dossier_files WHERE tenant_id = ? AND user_id = ?`
		cleanKw := strings.TrimSpace(kw)
		if cleanKw != "" {
			escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(cleanKw)
			_ = r.store.DB.WithContext(ctx).Raw(q+` AND file_name ILIKE ? ESCAPE '\' ORDER BY created_at DESC LIMIT 20`, inv.TenantID, inv.UserID, "%"+escaped+"%").Scan(&files).Error
		} else {
			_ = r.store.DB.WithContext(ctx).Raw(q+` ORDER BY created_at DESC LIMIT 20`, inv.TenantID, inv.UserID).Scan(&files).Error
		}
		if files == nil {
			files = []dItem{}
		}
		return map[string]any{"total": len(files), "files": files}, nil

	case toolcontract.ToolDossierRead:
		return r.runDossierRead(ctx, inv)

	default:
		if spec.Domain == "desktop" {
			if r.bridge == nil {
				return nil, fmt.Errorf("桌面端反向工具桥未就绪")
			}
			devID := inv.BoundDeviceID
			if devID == "" {
				devID = "default"
			}
			var tktPtr *string
			if ticketID != "" {
				tktPtr = &ticketID
			}
			return r.bridge.InvokeDesktopTool(ctx, inv.TenantID, inv.UserID, devID, sse.DesktopBridgeFrame{
				Type:            "tool.invoke",
				TraceID:         inv.TraceID,
				CallID:          "call_" + uuid.NewString()[:12],
				SessionID:       inv.SessionID,
				ToolName:        spec.Code,
				Arguments:       inv.Args,
				ConfirmTicketID: tktPtr,
				TimeoutMs:       30000,
			})
		}
		if strings.HasPrefix(inv.Code, "mcp__") || strings.HasPrefix(inv.Code, "mcp_") {
			return r.invokeRemoteMCP(ctx, inv)
		}
		return nil, fmt.Errorf("未找到工具 %s 的执行器", inv.Code)
	}
}

func (r *Runtime) runDossierRead(ctx context.Context, inv Invocation) (any, error) {
	if r.files == nil || r.store == nil || r.store.DB == nil {
		return nil, fmt.Errorf("卷宗存储服务未就绪")
	}
	targetID, _ := inv.Args["id"].(string)
	targetID = strings.TrimSpace(targetID)
	if targetID == "" {
		return nil, fmt.Errorf("缺少必填参数 id（请先调用 dossier_list_files 获取）")
	}
	maxChars := intFromMap(inv.Args, "max_chars", 6000)
	if maxChars <= 0 || maxChars > 32000 {
		maxChars = 6000
	}

	// Resolve `dossier_files.id` -> `file_id` (or direct `upload_files.id`) within the same tenant
	var resolvedFileID string
	_ = r.store.DB.WithContext(ctx).Raw(`
		SELECT COALESCE(file_id::text, id::text)
		FROM dossier_files
		WHERE tenant_id = ? AND user_id = ? AND (id::text = ? OR file_id::text = ?)
		LIMIT 1
	`, inv.TenantID, inv.UserID, targetID, targetID).Scan(&resolvedFileID).Error
	if resolvedFileID == "" {
		return nil, fmt.Errorf("未找到对应的本企业归档卷宗 (%s)", targetID)
	}

	meta, data, err := r.files.ReadFile(ctx, inv.TenantID, inv.UserID, resolvedFileID)
	if err != nil {
		return nil, err
	}
	ext := strings.ToLower(strings.TrimPrefix(meta.Ext, "."))
	switch ext {
	case "md", "txt", "csv", "tsv", "json", "html", "xml", "yaml", "yml", "log":
		return map[string]any{
			"file_id":    meta.ID,
			"file_name":  meta.Name,
			"ext":        ext,
			"size_bytes": meta.SizeBytes,
			"content":    truncateStr(string(data), maxChars),
		}, nil
	default:
		if r.SandboxEnabled() && inv.UserID != "" {
			if sbPath, wErr := r.sandbox.SaveFile(ctx, inv.TenantID, inv.UserID, meta.Name, bytes.NewReader(data), int64(len(data))); wErr == nil {
				return map[string]any{
					"file_id":      meta.ID,
					"file_name":    meta.Name,
					"ext":          ext,
					"size_bytes":   meta.SizeBytes,
					"sandbox_path": sbPath,
					"hint":         fmt.Sprintf("已将该卷宗同步至沙箱 %s，可直接调用 sandbox_exec（pdftotext / python3 openpyxl / python-docx）读取明细", sbPath),
				}, nil
			}
		}
		return map[string]any{
			"file_id":    meta.ID,
			"file_name":  meta.Name,
			"ext":        ext,
			"size_bytes": meta.SizeBytes,
			"note":       "该归档文件为二进制文档格式，可在卷宗库在线预览或下载",
		}, nil
	}
}

func (r *Runtime) invokeRemoteMCP(ctx context.Context, inv Invocation) (any, error) {
	if rest, ok := strings.CutPrefix(inv.Code, "mcp__"); ok {
		parts := strings.SplitN(rest, "__", 2)
		if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
			return nil, fmt.Errorf("无效的外部 MCP 工具编码: %s", inv.Code)
		}
		if r.mcpHub == nil {
			return nil, fmt.Errorf("外部 MCP 客户端未初始化")
		}
		return r.mcpHub.CallRemoteTool(ctx, mcpcontract.CallInput{
			TraceID:    inv.TraceID,
			TenantID:   inv.TenantID,
			UserID:     inv.UserID,
			ServerCode: parts[0],
			ToolName:   parts[1],
			Arguments:  inv.Args,
		})
	}

	codePart := strings.TrimSuffix(strings.TrimPrefix(inv.Code, "mcp_"), "_query")
	mcpTool, _ := inv.Args["tool"].(string)
	mcpParams, _ := inv.Args["params"].(map[string]any)
	if r.mcpHub != nil {
		return r.mcpHub.CallRemoteTool(ctx, mcpcontract.CallInput{
			TraceID:    inv.TraceID,
			TenantID:   inv.TenantID,
			UserID:     inv.UserID,
			ServerCode: codePart,
			ToolName:   mcpTool,
			Arguments:  mcpParams,
		})
	}

	if r.store == nil || r.store.DB == nil {
		return nil, fmt.Errorf("数据库未连接")
	}
	var endpointURL string
	_ = r.store.DB.WithContext(ctx).Raw(`
		SELECT endpoint_url FROM mcp_servers
		WHERE tenant_id = ? AND enabled = TRUE AND REPLACE(code, '-', '_') = ?
		LIMIT 1
	`, inv.TenantID, codePart).Scan(&endpointURL).Error
	if endpointURL == "" {
		return nil, fmt.Errorf("未找到已启用的外部 MCP 连接器")
	}
	rpcReq, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      uuid.NewString(),
		"method":  "tools/call",
		"params": map[string]any{
			"name":      mcpTool,
			"arguments": mcpParams,
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpointURL, bytes.NewReader(rpcReq))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Trace-Id", inv.TraceID)
	resp, err := r.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("调用外部 MCP 端点失败: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("外部 MCP 返回 HTTP %d: %s", resp.StatusCode, truncateStr(string(body), 240))
	}
	var out any
	if json.Unmarshal(body, &out) == nil {
		return out, nil
	}
	return map[string]any{"raw": truncateStr(string(body), 1000)}, nil
}

func (r *Runtime) recordToolAudit(
	ctx context.Context,
	inv Invocation,
	spec toolcontract.ToolSpec,
	ticketID string,
	result any,
	execErr error,
	elapsed time.Duration,
) {
	if r.store == nil || r.store.DB == nil || inv.TenantID == "" {
		return
	}

	// Commands, file contents and structured tool arguments can all contain a resume.
	resSummary := spec.Code
	ok := execErr == nil
	_ = r.store.DB.WithContext(context.WithoutCancel(ctx)).Exec(`
		INSERT INTO tool_audit_logs (
			id, tenant_id, user_id, session_id, target_kind, target_name, tool_name,
			is_write, confirm_ticket_id, args_summary, result_summary, duration_ms, ok
		) VALUES (
			?, ?, NULLIF(?, '')::uuid, NULLIF(?, '')::uuid, ?, ?, ?,
			?, NULLIF(?, '')::uuid, ?, ?, ?, ?
		)
	`,
		uuid.NewString(),
		inv.TenantID,
		inv.UserID,
		inv.SessionID,
		spec.SourceKind,
		spec.Title,
		spec.Code,
		!spec.ReadOnly,
		ticketID,
		"{}",
		resSummary,
		int(elapsed.Milliseconds()),
		ok,
	).Error
}

func hasToolPerm(p *middleware.Principal, perms []string) bool {
	if len(perms) == 0 {
		return true
	}
	if p == nil {
		return false
	}
	if p.IsSuperAdmin {
		return true
	}
	for _, req := range perms {
		if _, ok := p.Permissions[req]; ok {
			return true
		}
	}
	return false
}

func connectorServerCodeForSpec(spec toolcontract.ToolSpec) string {
	if spec.Domain == "career" {
		return "builtin-career"
	}
	if rest, ok := strings.CutPrefix(spec.Code, "mcp__"); ok {
		if idx := strings.Index(rest, "__"); idx > 0 {
			return rest[:idx]
		}
	}
	if strings.HasPrefix(spec.Code, "mcp_") && strings.HasSuffix(spec.Code, "_query") {
		return strings.TrimSuffix(strings.TrimPrefix(spec.Code, "mcp_"), "_query")
	}
	return ""
}

// enforceConnectorRolePolicy enforces per-role AI connector access modes (`allow | read_only | deny`)
// configured in `role_ai_policies`, taking the multi-role union across `Principal.RoleIDs`.
func (r *Runtime) enforceConnectorRolePolicy(ctx context.Context, inv Invocation, spec toolcontract.ToolSpec) error {
	if spec.Domain == "career" && r.store != nil && r.store.DB != nil {
		var enabled bool
		if err := r.store.DB.WithContext(ctx).Raw("SELECT enabled FROM mcp_servers WHERE tenant_id = ? AND code = ? AND is_builtin", inv.TenantID, connectorServerCodeForSpec(spec)).Scan(&enabled).Error; err != nil || !enabled {
			return fmt.Errorf("求职工具未启用")
		}
	}
	if r.store == nil || r.store.DB == nil || inv.Principal == nil || inv.Principal.IsSuperAdmin {
		return nil
	}
	if len(inv.Principal.RoleIDs) == 0 || inv.TenantID == "" {
		return nil
	}
	serverKey := connectorServerCodeForSpec(spec)
	if serverKey == "" {
		return nil
	}
	normKey := strings.ReplaceAll(serverKey, "-", "_")

	var modes []string
	if err := r.store.DB.WithContext(ctx).Raw(`
		SELECT rap.access_mode
		FROM role_ai_policies rap
		JOIN mcp_servers m ON m.id = rap.resource_id
		WHERE rap.tenant_id = ? AND rap.resource_type = 'mcp'
		  AND rap.role_id IN ?
		  AND (m.code = ? OR REPLACE(m.code, '-', '_') = ?)
	`, inv.TenantID, inv.Principal.RoleIDs, serverKey, normKey).Scan(&modes).Error; err != nil {
		return err
	}

	if len(modes) == 0 {
		return nil // no explicit restriction configured -> default allowed within RBAC & confirm ticket guard
	}

	bestRank := 0 // 0=deny, 1=read_only, 2=allow
	for _, m := range modes {
		switch m {
		case "allow":
			bestRank = 2
		case "read_only":
			if bestRank < 1 {
				bestRank = 1
			}
		}
	}
	if bestRank == 0 {
		return fmt.Errorf("当前角色已被企业管理员禁止调用连接器工具 %s", spec.Title)
	}
	if bestRank == 1 && !spec.ReadOnly {
		return fmt.Errorf("当前角色对该连接器仅开放「只读查询」范围，已拦截写工具 %s", spec.Title)
	}
	return nil
}

func intFromMap(m map[string]any, key string, fallback int) int {
	if v, ok := m[key].(float64); ok {
		return int(v)
	}
	return fallback
}

func splitSearchTokens(q string) []string {
	raw := strings.FieldsFunc(strings.ToLower(strings.TrimSpace(q)), func(r rune) bool {
		switch r {
		case ' ', '\t', '\n', ',', '，', '、', ';', '；', '/', '|':
			return true
		default:
			return false
		}
	})
	out := make([]string, 0, len(raw))
	for _, tok := range raw {
		if tok != "" {
			out = append(out, tok)
		}
	}
	return out
}

func scoreToolSpec(sp toolcontract.ToolSpec, tokens []string) int {
	code := strings.ToLower(sp.Code)
	title := strings.ToLower(sp.Title)
	dom := strings.ToLower(sp.Domain)
	desc := strings.ToLower(sp.Description)

	score := 0
	for _, tok := range tokens {
		if code == tok {
			score += 12
		} else if strings.Contains(code, tok) {
			score += 6
		}
		if strings.Contains(title, tok) {
			score += 4
		}
		if strings.Contains(dom, tok) {
			score += 3
		}
		if strings.Contains(desc, tok) {
			score += 2
		}
	}
	return score
}

func truncateStr(s string, limit int) string {
	if len(s) <= limit {
		return s
	}
	return s[:limit] + "…"
}
