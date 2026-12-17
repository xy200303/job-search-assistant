package gateway

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

var slugSanitizer = regexp.MustCompile(`[^a-z0-9-]+`)

type DiscoveredModelDTO struct {
	ID           string   `json:"id"`
	DisplayName  string   `json:"display_name"`
	Capabilities []string `json:"capabilities"`
}

type InlineModelInput struct {
	ID             string   `json:"id"`
	ModelCode      string   `json:"model_code"`
	DisplayName    string   `json:"display_name"`
	Capabilities   []string `json:"capabilities"`
	CostInputYuan  string   `json:"cost_input_yuan"`
	CostOutputYuan string   `json:"cost_output_yuan"`
	InputPrice     string   `json:"input_price"`
	OutputPrice    string   `json:"output_price"`
	RpmLimit       int      `json:"rpm_limit"`
}

func buildModelsProbeURL(rawBase, protocol, apiKey string) (string, error) {
	trimmed := strings.TrimRight(strings.TrimSpace(rawBase), "/")
	if !strings.HasPrefix(trimmed, "http://") && !strings.HasPrefix(trimmed, "https://") {
		return "", fmt.Errorf("API 地址必须以 http:// 或 https:// 开头")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", err
	}

	switch protocol {
	case "anthropic_messages":
		if strings.HasSuffix(trimmed, "/v1") {
			return trimmed + "/models", nil
		}
		return trimmed + "/v1/models", nil
	case "gemini":
		if strings.Contains(trimmed, "/openai") {
			return trimmed + "/models", nil
		}
		base := trimmed
		if !strings.Contains(base, "/v1beta") && !strings.Contains(base, "/v1") {
			base += "/v1beta"
		}
		return fmt.Sprintf("%s/models?key=%s", base, url.QueryEscape(apiKey)), nil
	default:
		if u.Path == "" || u.Path == "/" {
			return trimmed + "/v1/models", nil
		}
		if strings.HasSuffix(trimmed, "/models") {
			return trimmed, nil
		}
		return trimmed + "/models", nil
	}
}

func inferModelCapabilities(modelID string) []string {
	lower := strings.ToLower(modelID)
	caps := []string{"tool_call"}
	if strings.Contains(lower, "reason") || strings.Contains(lower, "-r1") || strings.Contains(lower, "/r1") ||
		strings.HasPrefix(lower, "o1") || strings.HasPrefix(lower, "o3") || strings.HasPrefix(lower, "o4") ||
		strings.Contains(lower, "thinking") || strings.Contains(lower, "t1") {
		caps = append(caps, "reasoning")
	}
	if strings.Contains(lower, "vl") || strings.Contains(lower, "vision") || strings.Contains(lower, "4o") ||
		strings.Contains(lower, "gpt-4.1") || strings.Contains(lower, "claude-3") || strings.Contains(lower, "claude-sonnet") ||
		strings.Contains(lower, "claude-opus") || strings.Contains(lower, "gemini") {
		caps = append(caps, "vision")
	}
	caps = append(caps, "structured_output")
	return caps
}

func (h *Handler) resolveInputOrStoredCredentials(ctx context.Context, endpointID, inProtocol, inBaseURL, inAPIKey string) (protocol, baseURL, apiKey string, err error) {
	protocol = strings.TrimSpace(inProtocol)
	baseURL = strings.TrimSpace(inBaseURL)
	apiKey = strings.TrimSpace(inAPIKey)

	if endpointID != "" && (apiKey == "" || baseURL == "" || protocol == "") {
		var row struct {
			Protocol   string `gorm:"column:protocol"`
			ConfigJSON string `gorm:"column:config_json"`
			CredCipher []byte `gorm:"column:credential_ciphertext"`
		}
		_ = h.svc.store.DB.WithContext(ctx).Raw(`
			SELECT protocol, config_json::text AS config_json, credential_ciphertext
			FROM ai_endpoints WHERE id = ?
		`, endpointID).Scan(&row).Error
		if protocol == "" {
			protocol = row.Protocol
		}
		if baseURL == "" {
			var cfgMap map[string]any
			_ = json.Unmarshal([]byte(row.ConfigJSON), &cfgMap)
			baseURL, _ = cfgMap["base_url"].(string)
		}
		if apiKey == "" && len(row.CredCipher) > 0 {
			if plain, decErr := crypto.DecryptAESGCM(h.svc.cfg.CryptoMasterKey, row.CredCipher); decErr == nil {
				apiKey = strings.TrimSpace(string(plain))
			}
		}
	}
	if protocol == "" {
		protocol = "openai_chat"
	}
	if baseURL == "" || apiKey == "" {
		return "", "", "", errs.New(http.StatusBadRequest, 40021, "err.endpoint.unconfigured", "请先填写 API 地址与 API Key", nil)
	}
	return protocol, baseURL, apiKey, nil
}

func (h *Handler) doUpstreamModelsRequest(ctx context.Context, protocol, baseURL, apiKey string) ([]DiscoveredModelDTO, int, int64, error) {
	probeURL, err := buildModelsProbeURL(baseURL, protocol, apiKey)
	if err != nil {
		return nil, 0, 0, errs.New(http.StatusBadRequest, 40022, "err.endpoint.url", err.Error(), nil)
	}

	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, probeURL, nil)
	if err != nil {
		return nil, 0, 0, errs.New(http.StatusBadRequest, 40022, "err.endpoint.url", err.Error(), nil)
	}
	req.Header.Set("Accept", "application/json")
	switch protocol {
	case "anthropic_messages":
		req.Header.Set("x-api-key", apiKey)
		req.Header.Set("anthropic-version", "2023-06-01")
		req.Header.Set("Authorization", "Bearer "+apiKey)
	case "gemini":
		if strings.Contains(probeURL, "/openai/") {
			req.Header.Set("Authorization", "Bearer "+apiKey)
		}
	default:
		req.Header.Set("Authorization", "Bearer "+apiKey)
	}

	resp, err := h.svc.httpClient.Do(req)
	latency := time.Since(start).Milliseconds()
	if err != nil {
		return nil, 0, latency, errs.New(http.StatusBadGateway, 50201, "err.endpoint.unreachable", fmt.Sprintf("连接上游失败 (%dms): %v", latency, err), nil)
	}
	defer resp.Body.Close()

	rawBody, _ := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if resp.StatusCode >= 400 {
		snippet := strings.TrimSpace(string(rawBody))
		if len(snippet) > 360 {
			snippet = snippet[:360]
		}
		return nil, resp.StatusCode, latency, errs.New(
			http.StatusBadGateway,
			50202,
			"err.endpoint.auth_failed",
			fmt.Sprintf("上游返回 HTTP %d (%dms): %s", resp.StatusCode, latency, snippet),
			nil,
		)
	}

	// Parse OpenAI / Anthropic `{ data: [{ id, display_name }] }` OR Gemini `{ models: [{ name, displayName }] }`
	var parsed struct {
		Data []struct {
			ID          string `json:"id"`
			DisplayName string `json:"display_name"`
		} `json:"data"`
		Models []struct {
			Name        string `json:"name"`
			DisplayName string `json:"displayName"`
		} `json:"models"`
	}
	_ = json.Unmarshal(rawBody, &parsed)

	seen := make(map[string]struct{})
	models := make([]DiscoveredModelDTO, 0, len(parsed.Data)+len(parsed.Models))
	for _, it := range parsed.Data {
		id := strings.TrimSpace(it.ID)
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		disp := strings.TrimSpace(it.DisplayName)
		if disp == "" {
			disp = id
		}
		models = append(models, DiscoveredModelDTO{
			ID:           id,
			DisplayName:  disp,
			Capabilities: inferModelCapabilities(id),
		})
	}
	for _, gm := range parsed.Models {
		id := strings.TrimPrefix(strings.TrimSpace(gm.Name), "models/")
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		disp := strings.TrimSpace(gm.DisplayName)
		if disp == "" {
			disp = id
		}
		models = append(models, DiscoveredModelDTO{
			ID:           id,
			DisplayName:  disp,
			Capabilities: inferModelCapabilities(id),
		})
	}

	sort.Slice(models, func(i, j int) bool {
		return models[i].ID < models[j].ID
	})
	return models, resp.StatusCode, latency, nil
}

// FetchUpstreamModels pulls the live model list from an upstream provider before or after saving.
func (h *Handler) FetchUpstreamModels(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	var req struct {
		EndpointID string `json:"endpoint_id"`
		Protocol   string `json:"protocol"`
		BaseURL    string `json:"base_url"`
		APIKey     string `json:"api_key"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请求参数格式错误", nil))
		return
	}

	proto, baseURL, apiKey, err := h.resolveInputOrStoredCredentials(c.Request.Context(), req.EndpointID, req.Protocol, req.BaseURL, req.APIKey)
	if err != nil {
		response.Fail(c, err)
		return
	}

	models, statusCode, latency, err := h.doUpstreamModelsRequest(c.Request.Context(), proto, baseURL, apiKey)
	if err != nil {
		response.Fail(c, err)
		return
	}

	response.OK(c, gin.H{
		"status_code": statusCode,
		"latency_ms":  latency,
		"models":      models,
	})
}

// ProbeIntegration tests connectivity for unsaved or saved provider credentials (`⚡ 测试全部`).
func (h *Handler) ProbeIntegration(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	var req struct {
		EndpointID string   `json:"endpoint_id"`
		Protocol   string   `json:"protocol"`
		BaseURL    string   `json:"base_url"`
		APIKey     string   `json:"api_key"`
		ModelCodes []string `json:"model_codes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请求参数格式错误", nil))
		return
	}

	proto, baseURL, apiKey, err := h.resolveInputOrStoredCredentials(c.Request.Context(), req.EndpointID, req.Protocol, req.BaseURL, req.APIKey)
	if err != nil {
		response.Fail(c, err)
		return
	}

	discovered, statusCode, latency, err := h.doUpstreamModelsRequest(c.Request.Context(), proto, baseURL, apiKey)
	if err != nil {
		response.Fail(c, err)
		return
	}

	discSet := make(map[string]struct{}, len(discovered))
	for _, m := range discovered {
		discSet[m.ID] = struct{}{}
	}
	type modelCheck struct {
		ModelCode string `json:"model_code"`
		Verified  bool   `json:"verified"`
	}
	checks := make([]modelCheck, 0, len(req.ModelCodes))
	for _, mc := range req.ModelCodes {
		clean := strings.TrimSpace(mc)
		if clean == "" {
			continue
		}
		_, found := discSet[clean]
		checks = append(checks, modelCheck{
			ModelCode: clean,
			Verified:  len(discSet) == 0 || found,
		})
	}

	response.OK(c, gin.H{
		"ok":               true,
		"status_code":      statusCode,
		"latency_ms":       latency,
		"discovered_count": len(discovered),
		"checks":           checks,
	})
}

func generateEndpointCode(rawCode, presetID, name, suffixSeed string) string {
	candidate := strings.ToLower(strings.TrimSpace(rawCode))
	if candidate == "" {
		candidate = strings.ToLower(strings.TrimSpace(presetID))
	}
	if candidate == "" || candidate == "custom" {
		candidate = strings.ToLower(strings.TrimSpace(name))
	}
	candidate = slugSanitizer.ReplaceAllString(candidate, "-")
	candidate = strings.Trim(candidate, "-")
	if candidate == "" {
		candidate = "provider"
	}
	if suffixSeed != "" && len(suffixSeed) >= 4 {
		return candidate + "-" + suffixSeed[:4]
	}
	return candidate
}

func syncEndpointModelsTx(tx *gorm.DB, endpointID, tenantID string, defaultZeroPrice bool, items []InlineModelInput) error {
	keepCodes := make([]string, 0, len(items))

	var hasDefault int64
	if tenantID != "" {
		_ = tx.Raw(`SELECT COUNT(1) FROM tenant_model_bindings WHERE tenant_id = ? AND is_default = TRUE`, tenantID).Scan(&hasDefault).Error
	}

	for idx, it := range items {
		code := strings.TrimSpace(it.ModelCode)
		if code == "" {
			continue
		}
		keepCodes = append(keepCodes, code)
		disp := strings.TrimSpace(it.DisplayName)
		if disp == "" {
			disp = code
		}
		caps := it.Capabilities
		if len(caps) == 0 {
			caps = inferModelCapabilities(code)
		}
		capsJSON, _ := json.Marshal(caps)

		defaultSaleIn := "2.00"
		defaultSaleOut := "6.00"
		defaultCostIn := "1.00"
		defaultCostOut := "3.00"
		if defaultZeroPrice {
			defaultSaleIn, defaultSaleOut, defaultCostIn, defaultCostOut = "0", "0", "0", "0"
		}

		costIn := it.CostInputYuan
		if strings.TrimSpace(costIn) == "" {
			costIn = defaultCostIn
		}
		costOut := it.CostOutputYuan
		if strings.TrimSpace(costOut) == "" {
			costOut = defaultCostOut
		}
		saleIn := it.InputPrice
		if strings.TrimSpace(saleIn) == "" {
			saleIn = defaultSaleIn
		}
		saleOut := it.OutputPrice
		if strings.TrimSpace(saleOut) == "" {
			saleOut = defaultSaleOut
		}
		rpm := it.RpmLimit
		if rpm <= 0 {
			rpm = 120
		}

		var existingModelID string
		_ = tx.Raw(`SELECT id::text FROM ai_models WHERE endpoint_id = ? AND model_code = ? LIMIT 1`, endpointID, code).Scan(&existingModelID).Error
		if existingModelID == "" {
			existingModelID = uuid.NewString()
			if err := tx.Exec(`
				INSERT INTO ai_models (id, endpoint_id, model_code, display_name, tier, capabilities, max_output_tokens_cap, cost_input_yuan, cost_output_yuan, sale_input_pts, sale_output_pts, enabled)
				VALUES (?, ?, ?, ?, 'standard', ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), 8192, ?::numeric, ?::numeric, ?::numeric, ?::numeric, TRUE)
			`, existingModelID, endpointID, code, disp, string(capsJSON), cleanDec(costIn), cleanDec(costOut), cleanDec(saleIn), cleanDec(saleOut)).Error; err != nil {
				return err
			}
		} else {
			if err := tx.Exec(`
				UPDATE ai_models
				SET display_name = ?,
				    capabilities = ARRAY(SELECT jsonb_array_elements_text(?::jsonb)),
				    cost_input_yuan = ?::numeric,
				    cost_output_yuan = ?::numeric,
				    sale_input_pts = ?::numeric,
				    sale_output_pts = ?::numeric
				WHERE id = ?
			`, disp, string(capsJSON), cleanDec(costIn), cleanDec(costOut), cleanDec(saleIn), cleanDec(saleOut), existingModelID).Error; err != nil {
				return err
			}
		}

		if tenantID != "" {
			makeDef := hasDefault == 0 && idx == 0
			if makeDef {
				hasDefault = 1
			}
			_ = tx.Exec(`
				INSERT INTO tenant_model_bindings (id, tenant_id, model_id, is_default, rpm_limit, enabled)
				VALUES (?, ?, ?, ?, ?, TRUE)
				ON CONFLICT (tenant_id, model_id) DO UPDATE SET rpm_limit = EXCLUDED.rpm_limit
			`, uuid.NewString(), tenantID, existingModelID, makeDef, rpm).Error
		}
	}

	if len(keepCodes) == 0 {
		_ = tx.Exec(`DELETE FROM tenant_model_bindings WHERE model_id IN (SELECT id FROM ai_models WHERE endpoint_id = ?)`, endpointID).Error
		_ = tx.Exec(`DELETE FROM ai_models WHERE endpoint_id = ?`, endpointID).Error
	} else {
		_ = tx.Exec(`DELETE FROM tenant_model_bindings WHERE model_id IN (SELECT id FROM ai_models WHERE endpoint_id = ? AND model_code NOT IN ?)`, endpointID, keepCodes).Error
		_ = tx.Exec(`DELETE FROM ai_models WHERE endpoint_id = ? AND model_code NOT IN ?`, endpointID, keepCodes).Error
	}
	return nil
}
