package mcphub

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	mcpcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/mcphub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
)

const mcpProtocolVersion = "2025-03-26"

// Service implements real Streamable HTTP / JSON-RPC 2.0 MCP client discovery and execution.
type Service struct {
	store      *database.Store
	cfg        *config.Config
	httpClient *http.Client
}

var _ mcpcontract.Service = (*Service)(nil)

func NewService(store *database.Store, cfg *config.Config) *Service {
	return &Service{
		store:      store,
		cfg:        cfg,
		httpClient: &http.Client{Timeout: 25 * time.Second},
	}
}

type rpcEnvelope struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

type rpcHeaders struct {
	AuthBearer   string
	SessionID    string
	TraceID      string
	LegacyMethod string
	LegacyUser   string
	LegacySecret string
}

func validateMCPEndpoint(rawURL string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", errs.New(http.StatusBadRequest, 40001, "err.param", "无效的 MCP 端点地址（需为 http:// 或 https://）", nil)
	}
	return u.String(), nil
}

// ProbeEndpoint executes standard MCP Streamable HTTP `initialize` -> `notifications/initialized` -> `tools/list`.
func (s *Service) ProbeEndpoint(ctx context.Context, endpointURL, authSecret string) (*mcpcontract.ProbeResult, error) {
	cleanURL, err := validateMCPEndpoint(endpointURL)
	if err != nil {
		return nil, err
	}
	start := time.Now()
	hdrs := rpcHeaders{AuthBearer: strings.TrimSpace(authSecret)}

	initRaw, sessID, initErr := s.doRPC(ctx, cleanURL, "initialize", map[string]any{
		"protocolVersion": mcpProtocolVersion,
		"capabilities":    map[string]any{},
		"clientInfo": map[string]any{
			"name":    "aether-pm-hub",
			"version": "1.0.0",
		},
	}, hdrs, false)

	serverInfo := ""
	if initErr == nil {
		if sessID != "" {
			hdrs.SessionID = sessID
		}
		var initObj struct {
			ServerInfo struct {
				Name    string `json:"name"`
				Version string `json:"version"`
			} `json:"serverInfo"`
		}
		if json.Unmarshal(initRaw, &initObj) == nil && initObj.ServerInfo.Name != "" {
			serverInfo = strings.TrimSpace(initObj.ServerInfo.Name + " " + initObj.ServerInfo.Version)
		}
		// Best-effort `notifications/initialized` per MCP lifecycle spec
		_, _, _ = s.doRPC(ctx, cleanURL, "notifications/initialized", map[string]any{}, hdrs, true)
	}

	listRaw, _, listErr := s.doRPC(ctx, cleanURL, "tools/list", map[string]any{}, hdrs, false)
	latencyMs := max(1, int(time.Since(start).Milliseconds()))
	if listErr != nil {
		if initErr != nil {
			return &mcpcontract.ProbeResult{
				OK:        false,
				LatencyMs: latencyMs,
				Tools:     []mcpcontract.DiscoveredTool{},
				Error:     initErr.Error(),
			}, initErr
		}
		return &mcpcontract.ProbeResult{
			OK:        false,
			LatencyMs: latencyMs,
			Tools:     []mcpcontract.DiscoveredTool{},
			Error:     listErr.Error(),
		}, listErr
	}

	tools := parseToolsList(listRaw)
	return &mcpcontract.ProbeResult{
		OK:         true,
		LatencyMs:  latencyMs,
		ToolsCount: len(tools),
		ServerInfo: serverInfo,
		Tools:      tools,
	}, nil
}

// ProbeConnector probes a persisted `mcp_servers` row and updates `discovered_tools_json`, `tools_count`, and `avg_latency_ms`.
func (s *Service) ProbeConnector(ctx context.Context, tenantID, connectorID string) (*mcpcontract.ProbeResult, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, fmt.Errorf("database unavailable")
	}
	type srvRow struct {
		ID         string `gorm:"column:id"`
		Code       string `gorm:"column:code"`
		Name       string `gorm:"column:name"`
		Endpoint   string `gorm:"column:endpoint_url"`
		HasMCP     bool   `gorm:"column:has_mcp"`
		IsBuiltin  bool   `gorm:"column:is_builtin"`
		AuthCipher []byte `gorm:"column:auth_ciphertext"`
	}
	var row srvRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, code, name, endpoint_url, has_mcp, is_builtin, auth_ciphertext
		FROM mcp_servers
		WHERE id = ? AND tenant_id = ?
		LIMIT 1
	`, connectorID, tenantID).Scan(&row).Error
	if row.ID == "" {
		return nil, errs.New(http.StatusNotFound, 40401, "err.not_found", "连接器不存在", nil)
	}
	if row.IsBuiltin || strings.HasPrefix(row.Endpoint, "builtin://") {
		result := &mcpcontract.ProbeResult{OK: true, ServerInfo: "Career"}
		for _, spec := range toolcontract.BuiltinCatalog() {
			if spec.Domain == "career" {
				result.Tools = append(result.Tools, mcpcontract.DiscoveredTool{ServerCode: row.Code, ServerName: row.Name, Name: spec.Code, Title: spec.Title, Description: spec.Description, ReadOnly: spec.ReadOnly, InputSchema: spec.InputSchema})
			}
		}
		result.ToolsCount = len(result.Tools)
		return result, nil
	}
	if !row.HasMCP || strings.TrimSpace(row.Endpoint) == "" {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "该连接器未配置 MCP 端点地址", nil)
	}

	authSecret := s.decryptServerSecret(row.AuthCipher)
	probeCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()

	res, err := s.ProbeEndpoint(probeCtx, row.Endpoint, authSecret)
	if err != nil {
		return res, err
	}
	for i := range res.Tools {
		res.Tools[i].ServerCode = row.Code
		res.Tools[i].ServerName = row.Name
		res.Tools[i].EndpointURL = row.Endpoint
	}
	rawTools, _ := json.Marshal(res.Tools)
	_ = s.store.DB.WithContext(ctx).Exec(`
		UPDATE mcp_servers
		SET discovered_tools_json = ?::jsonb, tools_count = ?, avg_latency_ms = ?
		WHERE id = ? AND tenant_id = ?
	`, string(rawTools), len(res.Tools), res.LatencyMs, row.ID, tenantID).Error

	return res, nil
}

// ListDynamicTools returns discovered MCP tools across all enabled external MCP servers of a tenant.
func (s *Service) ListDynamicTools(ctx context.Context, tenantID string) ([]mcpcontract.DiscoveredTool, error) {
	if s.store == nil || s.store.DB == nil || tenantID == "" {
		return nil, nil
	}
	type mcpRow struct {
		Code          string `gorm:"column:code"`
		Name          string `gorm:"column:name"`
		EndpointURL   string `gorm:"column:endpoint_url"`
		WhitelistRaw  string `gorm:"column:whitelist_raw"`
		DiscoveredRaw string `gorm:"column:discovered_raw"`
	}
	var rows []mcpRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT code, name, endpoint_url,
		       COALESCE(array_to_json(tool_whitelist)::text, '[]') AS whitelist_raw,
		       COALESCE(discovered_tools_json::text, '[]') AS discovered_raw
		FROM mcp_servers
		WHERE tenant_id = ? AND enabled = TRUE AND has_mcp = TRUE AND is_builtin = FALSE
		ORDER BY created_at ASC
	`, tenantID).Scan(&rows).Error

	var out []mcpcontract.DiscoveredTool
	for _, rw := range rows {
		var whitelist []string
		_ = json.Unmarshal([]byte(rw.WhitelistRaw), &whitelist)
		wlSet := make(map[string]struct{}, len(whitelist))
		for _, w := range whitelist {
			if strings.TrimSpace(w) != "" {
				wlSet[strings.TrimSpace(w)] = struct{}{}
			}
		}

		var discovered []mcpcontract.DiscoveredTool
		_ = json.Unmarshal([]byte(rw.DiscoveredRaw), &discovered)
		for _, dt := range discovered {
			if dt.Name == "" {
				continue
			}
			if len(wlSet) > 0 {
				if _, ok := wlSet[dt.Name]; !ok {
					continue
				}
			}
			dt.ServerCode = rw.Code
			dt.ServerName = rw.Name
			dt.EndpointURL = rw.EndpointURL
			out = append(out, dt)
		}

		// Fallback generic query wrapper when an external server hasn't been probed yet
		if len(discovered) == 0 && strings.TrimSpace(rw.EndpointURL) != "" {
			out = append(out, mcpcontract.DiscoveredTool{
				ServerCode:  rw.Code,
				ServerName:  rw.Name,
				EndpointURL: rw.EndpointURL,
				Name:        "__generic_query__",
				Title:       "数据查询",
				Description: fmt.Sprintf("通过外部 MCP 协议调用「%s」业务系统查询实时业务数据（端点：%s）", rw.Name, rw.EndpointURL),
				ReadOnly:    true,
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
	}
	return out, nil
}

// CallRemoteTool invokes `tools/call` on the target MCP server with server Bearer auth + optional user legacy credentials.
func (s *Service) CallRemoteTool(ctx context.Context, in mcpcontract.CallInput) (any, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, fmt.Errorf("数据库未连接")
	}
	type srvRow struct {
		ID           string `gorm:"column:id"`
		Code         string `gorm:"column:code"`
		EndpointURL  string `gorm:"column:endpoint_url"`
		AuthCipher   []byte `gorm:"column:auth_ciphertext"`
		AvgLatencyMs int    `gorm:"column:avg_latency_ms"`
	}
	var srv srvRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, code, endpoint_url, auth_ciphertext, avg_latency_ms
		FROM mcp_servers
		WHERE tenant_id = ? AND enabled = TRUE AND has_mcp = TRUE
		  AND (code = ? OR REPLACE(code, '-', '_') = ?)
		LIMIT 1
	`, in.TenantID, in.ServerCode, strings.ReplaceAll(in.ServerCode, "-", "_")).Scan(&srv).Error
	if srv.EndpointURL == "" {
		return nil, fmt.Errorf("未找到已启用的外部 MCP 连接器 %q", in.ServerCode)
	}

	hdrs := rpcHeaders{
		AuthBearer: s.decryptServerSecret(srv.AuthCipher),
		TraceID:    in.TraceID,
	}
	if in.UserID != "" {
		type credRow struct {
			Method string `gorm:"column:auth_method"`
			Cipher []byte `gorm:"column:credential_ciphertext"`
		}
		var cr credRow
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT auth_method, credential_ciphertext
			FROM user_connector_credentials
			WHERE tenant_id = ? AND user_id = ? AND connector_code = ? AND session_status = 'valid'
			LIMIT 1
		`, in.TenantID, in.UserID, srv.Code).Scan(&cr).Error
		if len(cr.Cipher) > 0 && s.cfg != nil {
			if plain, err := crypto.DecryptAESGCM(s.cfg.CryptoMasterKey, cr.Cipher); err == nil {
				parts := strings.SplitN(string(plain), ":", 2)
				if len(parts) == 2 {
					hdrs.LegacyMethod = cr.Method
					hdrs.LegacyUser = parts[0]
					hdrs.LegacySecret = parts[1]
				}
			}
		}
	}

	args := in.Arguments
	if args == nil {
		args = map[string]any{}
	}

	start := time.Now()
	// Initialize session header if server requires stateful MCP session
	if _, sessID, initErr := s.doRPC(ctx, srv.EndpointURL, "initialize", map[string]any{
		"protocolVersion": mcpProtocolVersion,
		"capabilities":    map[string]any{},
		"clientInfo":      map[string]any{"name": "aether-pm-hub", "version": "1.0.0"},
	}, hdrs, false); initErr == nil && sessID != "" {
		hdrs.SessionID = sessID
		_, _, _ = s.doRPC(ctx, srv.EndpointURL, "notifications/initialized", map[string]any{}, hdrs, true)
	}

	rawRes, _, err := s.doRPC(ctx, srv.EndpointURL, "tools/call", map[string]any{
		"name":      in.ToolName,
		"arguments": args,
	}, hdrs, false)
	elapsedMs := max(1, int(time.Since(start).Milliseconds()))

	if srv.ID != "" {
		newAvg := elapsedMs
		if srv.AvgLatencyMs > 0 {
			newAvg = (srv.AvgLatencyMs*3 + elapsedMs) / 4
		}
		_ = s.store.DB.WithContext(context.WithoutCancel(ctx)).Exec(`
			UPDATE mcp_servers SET avg_latency_ms = ? WHERE id = ? AND tenant_id = ?
		`, newAvg, srv.ID, in.TenantID).Error
	}

	if err != nil {
		return nil, err
	}
	return unwrapToolCallResult(rawRes)
}

func (s *Service) decryptServerSecret(cipherBytes []byte) string {
	if len(cipherBytes) == 0 || s.cfg == nil {
		return ""
	}
	plain, err := crypto.DecryptAESGCM(s.cfg.CryptoMasterKey, cipherBytes)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(plain))
}

func (s *Service) doRPC(
	ctx context.Context,
	endpointURL string,
	method string,
	params map[string]any,
	hdrs rpcHeaders,
	isNotification bool,
) (json.RawMessage, string, error) {
	payload := map[string]any{
		"jsonrpc": "2.0",
		"method":  method,
		"params":  params,
	}
	if !isNotification {
		payload["id"] = uuid.NewString()
	}
	bodyBytes, _ := json.Marshal(payload)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpointURL, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if hdrs.AuthBearer != "" {
		if strings.HasPrefix(strings.ToLower(hdrs.AuthBearer), "bearer ") {
			req.Header.Set("Authorization", hdrs.AuthBearer)
		} else {
			req.Header.Set("Authorization", "Bearer "+hdrs.AuthBearer)
		}
	}
	if hdrs.SessionID != "" {
		req.Header.Set("Mcp-Session-Id", hdrs.SessionID)
	}
	if hdrs.TraceID != "" {
		req.Header.Set("X-Trace-Id", hdrs.TraceID)
	}
	if hdrs.LegacyUser != "" {
		req.Header.Set("X-Legacy-Auth-Method", hdrs.LegacyMethod)
		req.Header.Set("X-Legacy-Account", hdrs.LegacyUser)
		req.Header.Set("X-Legacy-Secret", hdrs.LegacySecret)
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("连接外部 MCP 端点失败: %v", err)
	}
	defer resp.Body.Close()

	sessID := strings.TrimSpace(resp.Header.Get("Mcp-Session-Id"))
	rawBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, sessID, fmt.Errorf("MCP 端点返回 HTTP %d: %s", resp.StatusCode, truncateRunes(strings.TrimSpace(string(rawBody)), 240))
	}
	if isNotification || len(bytes.TrimSpace(rawBody)) == 0 {
		return nil, sessID, nil
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	jsonPayload := rawBody
	if strings.Contains(ct, "text/event-stream") || bytes.HasPrefix(bytes.TrimSpace(rawBody), []byte("event:")) || bytes.HasPrefix(bytes.TrimSpace(rawBody), []byte("data:")) {
		if extracted := extractLastSSEData(rawBody); len(extracted) > 0 {
			jsonPayload = extracted
		}
	}

	var env rpcEnvelope
	if err := json.Unmarshal(jsonPayload, &env); err != nil {
		return jsonPayload, sessID, nil
	}
	if env.Error != nil {
		return nil, sessID, fmt.Errorf("MCP RPC 错误 (%d): %s", env.Error.Code, env.Error.Message)
	}
	if len(env.Result) > 0 {
		return env.Result, sessID, nil
	}
	return jsonPayload, sessID, nil
}

func extractLastSSEData(raw []byte) []byte {
	scanner := bufio.NewScanner(bytes.NewReader(raw))
	scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
	var lastData []byte
	var cur strings.Builder
	flush := func() {
		s := strings.TrimSpace(cur.String())
		cur.Reset()
		if s != "" && s != "[DONE]" && strings.HasPrefix(s, "{") {
			lastData = []byte(s)
		}
	}
	for scanner.Scan() {
		line := scanner.Text()
		if strings.TrimSpace(line) == "" {
			flush()
			continue
		}
		if after, ok := strings.CutPrefix(line, "data:"); ok {
			if cur.Len() > 0 {
				cur.WriteByte('\n')
			}
			cur.WriteString(strings.TrimSpace(after))
		}
	}
	flush()
	return lastData
}

func parseToolsList(raw json.RawMessage) []mcpcontract.DiscoveredTool {
	var parsed struct {
		Tools []struct {
			Name        string         `json:"name"`
			Title       string         `json:"title"`
			Description string         `json:"description"`
			InputSchema map[string]any `json:"inputSchema"`
			SchemaAlt   map[string]any `json:"input_schema"`
			Annotations *struct {
				Title           string `json:"title"`
				ReadOnlyHint    *bool  `json:"readOnlyHint"`
				DestructiveHint *bool  `json:"destructiveHint"`
			} `json:"annotations"`
		} `json:"tools"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return []mcpcontract.DiscoveredTool{}
	}
	out := make([]mcpcontract.DiscoveredTool, 0, len(parsed.Tools))
	for _, item := range parsed.Tools {
		name := strings.TrimSpace(item.Name)
		if name == "" {
			continue
		}
		title := strings.TrimSpace(item.Title)
		if title == "" && item.Annotations != nil {
			title = strings.TrimSpace(item.Annotations.Title)
		}
		schema := item.InputSchema
		if len(schema) == 0 && len(item.SchemaAlt) > 0 {
			schema = item.SchemaAlt
		}
		if len(schema) == 0 {
			schema = map[string]any{"type": "object", "properties": map[string]any{}}
		}
		readOnly := inferReadOnly(name)
		if item.Annotations != nil {
			if item.Annotations.ReadOnlyHint != nil {
				readOnly = *item.Annotations.ReadOnlyHint
			} else if item.Annotations.DestructiveHint != nil && *item.Annotations.DestructiveHint {
				readOnly = false
			}
		}
		out = append(out, mcpcontract.DiscoveredTool{
			Name:        name,
			Title:       title,
			Description: strings.TrimSpace(item.Description),
			ReadOnly:    readOnly,
			InputSchema: schema,
		})
	}
	return out
}

func inferReadOnly(toolName string) bool {
	lower := strings.ToLower(toolName)
	writePrefixes := []string{
		"create_", "update_", "delete_", "remove_", "write_",
		"submit_", "approve_", "reject_", "cancel_", "dispatch_",
		"close_", "assign_", "modify_", "patch_", "post_", "put_",
	}
	for _, p := range writePrefixes {
		if strings.HasPrefix(lower, p) || strings.Contains(lower, "_"+strings.TrimSuffix(p, "_")) {
			return false
		}
	}
	return true
}

func unwrapToolCallResult(raw json.RawMessage) (any, error) {
	var mcpRes struct {
		IsError           bool           `json:"isError"`
		StructuredContent map[string]any `json:"structuredContent"`
		Content           []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.Unmarshal(raw, &mcpRes); err == nil && (len(mcpRes.Content) > 0 || len(mcpRes.StructuredContent) > 0 || mcpRes.IsError) {
		var texts []string
		for _, c := range mcpRes.Content {
			if strings.TrimSpace(c.Text) != "" {
				texts = append(texts, strings.TrimSpace(c.Text))
			}
		}
		joined := strings.Join(texts, "\n")
		if mcpRes.IsError {
			if joined == "" {
				joined = "外部 MCP 工具返回执行失败"
			}
			return nil, fmt.Errorf("%s", joined)
		}
		if len(mcpRes.StructuredContent) > 0 {
			return mcpRes.StructuredContent, nil
		}
		if len(texts) == 1 {
			var structured any
			if json.Unmarshal([]byte(texts[0]), &structured) == nil {
				return structured, nil
			}
		}
		return map[string]any{"result": joined}, nil
	}

	var generic any
	if err := json.Unmarshal(raw, &generic); err == nil {
		return generic, nil
	}
	return map[string]any{"raw": truncateRunes(string(raw), 2000)}, nil
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return string(r[:maxLen]) + "…"
}
