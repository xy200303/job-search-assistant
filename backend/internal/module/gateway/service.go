package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	gatewaycontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/gateway/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type ResolvedUpstream struct {
	Spec    gatewaycontract.ModelSpec
	BaseURL string
	APIKey  string
}

type Service struct {
	store      *database.Store
	cfg        *config.Config
	httpClient *http.Client
}

var _ gatewaycontract.Service = (*Service)(nil)

func NewService(store *database.Store, cfg *config.Config) *Service {
	return &Service{
		store: store,
		cfg:   cfg,
		httpClient: &http.Client{
			Timeout: 15 * time.Second,
		},
	}
}

func (s *Service) ResolveTenantModel(ctx context.Context, tenantID string, requestedModelCode string) (*gatewaycontract.ModelSpec, error) {
	up, err := s.ResolveUpstream(ctx, tenantID, requestedModelCode)
	if err != nil {
		return nil, err
	}
	return &up.Spec, nil
}

func (s *Service) ResolveUpstream(ctx context.Context, tenantID string, requestedModelCode string) (*ResolvedUpstream, error) {
	type mRow struct {
		ModelID       string `gorm:"column:model_id"`
		ModelCode     string `gorm:"column:model_code"`
		DisplayName   string `gorm:"column:display_name"`
		Protocol      string `gorm:"column:protocol"`
		OwnerTenantID string `gorm:"column:owner_tenant_id"`
		MaxOutputCap  int    `gorm:"column:max_output_tokens_cap"`
		CapsJSON      string `gorm:"column:caps_json"`
		ConfigJSON    string `gorm:"column:config_json"`
		CredCipher    []byte `gorm:"column:credential_ciphertext"`
	}

	var r mRow
	db := s.store.DB.WithContext(ctx)
	query := `
		SELECT m.id::text AS model_id, m.model_code, m.display_name, e.protocol,
		       COALESCE(e.owner_tenant_id::text, '') AS owner_tenant_id,
		       m.max_output_tokens_cap, array_to_json(m.capabilities)::text AS caps_json,
		       e.config_json::text AS config_json, e.credential_ciphertext
		FROM ai_models m
		JOIN ai_endpoints e ON e.id = m.endpoint_id
		LEFT JOIN tenant_model_bindings b ON b.model_id = m.id AND b.tenant_id = ?
		WHERE m.enabled = TRUE AND e.enabled = TRUE
		  AND (e.owner_tenant_id IS NULL OR e.owner_tenant_id = ?)
	`
	if requestedModelCode != "" {
		_ = db.Raw(query+` AND m.model_code = ? LIMIT 1`, tenantID, tenantID, requestedModelCode).Scan(&r).Error
	}
	if r.ModelID == "" {
		_ = db.Raw(query+` ORDER BY COALESCE(b.is_default, FALSE) DESC, m.model_code ASC LIMIT 1`, tenantID, tenantID).Scan(&r).Error
	}
	if r.ModelID == "" {
		return nil, errs.New(http.StatusBadRequest, 40020, "err.model.unavailable", "尚未配置可用大模型，请前往「管理后台 → Agent管理 → 模型管理」添加供应商与模型", nil)
	}

	var cfgMap map[string]any
	_ = json.Unmarshal([]byte(r.ConfigJSON), &cfgMap)
	baseURL, _ := cfgMap["base_url"].(string)
	if baseURL == "" {
		baseURL = s.cfg.UpstreamLLM.BaseURL
	}

	apiKey := ""
	if len(r.CredCipher) > 0 {
		if plain, decErr := crypto.DecryptAESGCM(s.cfg.CryptoMasterKey, r.CredCipher); decErr == nil {
			apiKey = strings.TrimSpace(string(plain))
		}
	}
	if apiKey == "" {
		apiKey = strings.TrimSpace(s.cfg.UpstreamLLM.APIKey)
	}

	var caps []string
	_ = json.Unmarshal([]byte(r.CapsJSON), &caps)

	return &ResolvedUpstream{
		Spec: gatewaycontract.ModelSpec{
			ModelID:            r.ModelID,
			ModelCode:          r.ModelCode,
			DisplayName:        r.DisplayName,
			Protocol:           r.Protocol,
			IsBYOK:             r.OwnerTenantID != "",
			MaxOutputTokensCap: r.MaxOutputCap,
			Capabilities:       caps,
		},
		BaseURL: baseURL,
		APIKey:  apiKey,
	}, nil
}

type Handler struct {
	svc    *Service
	access *middleware.Access
}

func NewHandler(svc *Service, access *middleware.Access) *Handler {
	return &Handler{svc: svc, access: access}
}

// ---- Endpoints (Model Providers) CRUD & Real Connectivity Probe ----

func (h *Handler) ListEndpoints(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	tid, _ := h.access.TenantID(c)

	var q response.PageQuery
	_ = c.ShouldBindQuery(&q)
	q.Normalize()

	type epRow struct {
		ID            string `gorm:"column:id"`
		OwnerTenantID string `gorm:"column:owner_tenant_id"`
		Code          string `gorm:"column:code"`
		Name          string `gorm:"column:name"`
		Protocol      string `gorm:"column:protocol"`
		ConfigJSON    string `gorm:"column:config_json"`
		CredCipher    []byte `gorm:"column:credential_ciphertext"`
		Enabled       bool   `gorm:"column:enabled"`
		ModelCount    int64  `gorm:"column:model_count"`
		UpdatedAt     string `gorm:"column:updated_at"`
	}
	var rows []epRow
	db := h.svc.store.DB.WithContext(c.Request.Context())
	if p != nil && p.IsSuperAdmin && c.Query("scope") == "platform" {
		_ = db.Raw(`
			SELECT e.id::text AS id, COALESCE(e.owner_tenant_id::text, '') AS owner_tenant_id,
			       e.code, e.name, e.protocol, e.config_json::text AS config_json, e.credential_ciphertext,
			       e.enabled, (SELECT COUNT(1) FROM ai_models m WHERE m.endpoint_id = e.id) AS model_count,
			       to_char(e.created_at, 'YYYY-MM-DD HH24:MI') AS updated_at
			FROM ai_endpoints e
			WHERE e.owner_tenant_id IS NULL
			ORDER BY e.created_at ASC
		`).Scan(&rows).Error
	} else {
		_ = db.Raw(`
			SELECT e.id::text AS id, COALESCE(e.owner_tenant_id::text, '') AS owner_tenant_id,
			       e.code, e.name, e.protocol, e.config_json::text AS config_json, e.credential_ciphertext,
			       e.enabled, (SELECT COUNT(1) FROM ai_models m WHERE m.endpoint_id = e.id) AS model_count,
			       to_char(e.created_at, 'YYYY-MM-DD HH24:MI') AS updated_at
			FROM ai_endpoints e
			WHERE e.owner_tenant_id IS NULL OR e.owner_tenant_id::text = ?
			ORDER BY e.created_at ASC
		`, tid).Scan(&rows).Error
	}

	type epDTO struct {
		ID         string `json:"id"`
		Code       string `json:"code"`
		PresetID   string `json:"preset_id"`
		Name       string `json:"name"`
		OwnerScope string `json:"owner_scope"`
		Protocol   string `json:"protocol"`
		BaseURL    string `json:"base_url"`
		MaskedKey  string `json:"masked_key"`
		Enabled    bool   `json:"enabled"`
		ModelCount int64  `json:"model_count"`
		UpdatedAt  string `json:"updated_at"`
	}
	list := make([]epDTO, 0, len(rows))
	for _, r := range rows {
		var cfgMap map[string]any
		_ = json.Unmarshal([]byte(r.ConfigJSON), &cfgMap)
		baseURL, _ := cfgMap["base_url"].(string)
		presetID, _ := cfgMap["preset_id"].(string)
		masked := "未配置密钥"
		if len(r.CredCipher) > 0 {
			if plain, err := crypto.DecryptAESGCM(h.svc.cfg.CryptoMasterKey, r.CredCipher); err == nil {
				s := strings.TrimSpace(string(plain))
				if len(s) >= 8 {
					masked = "AES-GCM •••• " + s[len(s)-4:]
				} else if s != "" {
					masked = "AES-GCM •••• 已加密"
				}
			}
		}
		list = append(list, epDTO{
			ID:         r.ID,
			Code:       r.Code,
			PresetID:   presetID,
			Name:       r.Name,
			OwnerScope: "platform",
			Protocol:   r.Protocol,
			BaseURL:    baseURL,
			MaskedKey:  masked,
			Enabled:    r.Enabled,
			ModelCount: r.ModelCount,
			UpdatedAt:  r.UpdatedAt,
		})
	}
	response.OK(c, response.PageOf(q, list, int64(len(list))))
}

func (h *Handler) canManageEndpoints(p *middleware.Principal) bool {
	if p == nil {
		return false
	}
	if h.svc.cfg.DeploymentMode == config.ModeSaaS {
		return p.IsSuperAdmin
	}
	return true
}

func (h *Handler) CreateEndpoint(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	tid, _ := h.access.TenantID(c)

	var req struct {
		Code     string              `json:"code"`
		PresetID string              `json:"preset_id"`
		Name     string              `json:"name" binding:"required"`
		Protocol string              `json:"protocol"`
		BaseURL  string              `json:"base_url" binding:"required"`
		APIKey   string              `json:"api_key" binding:"required"`
		Models   *[]InlineModelInput `json:"models"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请填写完整的接入名称、API 地址与 API Key", nil))
		return
	}
	if req.Protocol == "" {
		req.Protocol = "openai_chat"
	}

	cipherBytes, err := crypto.EncryptAESGCM(h.svc.cfg.CryptoMasterKey, []byte(strings.TrimSpace(req.APIKey)))
	if err != nil {
		response.Fail(c, err)
		return
	}
	cfgBytes, _ := json.Marshal(map[string]any{
		"base_url":  strings.TrimSpace(req.BaseURL),
		"preset_id": strings.TrimSpace(req.PresetID),
	})
	id := uuid.NewString()

	db := h.svc.store.DB.WithContext(c.Request.Context())
	code := generateEndpointCode(req.Code, req.PresetID, req.Name, "")
	var existing int64
	_ = db.Raw(`SELECT COUNT(1) FROM ai_endpoints WHERE code = ?`, code).Scan(&existing).Error
	if existing > 0 {
		code = generateEndpointCode(req.Code, req.PresetID, req.Name, strings.ReplaceAll(id, "-", ""))
	}

	defaultZeroPrice := h.svc.cfg.DeploymentMode == config.ModeStandalone
	if err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`
			INSERT INTO ai_endpoints (id, owner_tenant_id, code, name, task_kind, protocol, config_json, credential_ciphertext, enabled)
			VALUES (?, NULL, ?, ?, 'llm_chat', ?, ?::jsonb, ?, TRUE)
		`, id, code, strings.TrimSpace(req.Name), req.Protocol, string(cfgBytes), cipherBytes).Error; err != nil {
			return err
		}
		if req.Models != nil {
			return syncEndpointModelsTx(tx, id, tid, defaultZeroPrice, *req.Models)
		}
		return nil
	}); err != nil {
		response.Fail(c, errs.New(http.StatusConflict, 40901, "err.conflict", err.Error(), nil))
		return
	}
	response.OK(c, gin.H{"id": id, "code": code})
}

func (h *Handler) UpdateEndpoint(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	tid, _ := h.access.TenantID(c)
	epID := c.Param("id")

	var req struct {
		PresetID *string             `json:"preset_id"`
		Name     *string             `json:"name"`
		Protocol *string             `json:"protocol"`
		BaseURL  *string             `json:"base_url"`
		APIKey   *string             `json:"api_key"`
		Enabled  *bool               `json:"enabled"`
		Models   *[]InlineModelInput `json:"models"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	defaultZeroPrice := h.svc.cfg.DeploymentMode == config.ModeStandalone
	err := h.svc.store.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if req.Name != nil {
			_ = tx.Exec(`UPDATE ai_endpoints SET name = ? WHERE id = ?`, strings.TrimSpace(*req.Name), epID).Error
		}
		if req.Protocol != nil {
			_ = tx.Exec(`UPDATE ai_endpoints SET protocol = ? WHERE id = ?`, strings.TrimSpace(*req.Protocol), epID).Error
		}
		if req.BaseURL != nil || req.PresetID != nil {
			var curCfg string
			_ = tx.Raw(`SELECT config_json::text FROM ai_endpoints WHERE id = ?`, epID).Scan(&curCfg).Error
			meta := map[string]any{}
			_ = json.Unmarshal([]byte(curCfg), &meta)
			if req.BaseURL != nil {
				meta["base_url"] = strings.TrimSpace(*req.BaseURL)
			}
			if req.PresetID != nil {
				meta["preset_id"] = strings.TrimSpace(*req.PresetID)
			}
			cfgBytes, _ := json.Marshal(meta)
			_ = tx.Exec(`UPDATE ai_endpoints SET config_json = ?::jsonb WHERE id = ?`, string(cfgBytes), epID).Error
		}
		if req.APIKey != nil && strings.TrimSpace(*req.APIKey) != "" {
			if cipherBytes, encErr := crypto.EncryptAESGCM(h.svc.cfg.CryptoMasterKey, []byte(strings.TrimSpace(*req.APIKey))); encErr == nil {
				_ = tx.Exec(`UPDATE ai_endpoints SET credential_ciphertext = ? WHERE id = ?`, cipherBytes, epID).Error
			}
		}
		if req.Enabled != nil {
			_ = tx.Exec(`UPDATE ai_endpoints SET enabled = ? WHERE id = ?`, *req.Enabled, epID).Error
		}
		if req.Models != nil {
			return syncEndpointModelsTx(tx, epID, tid, defaultZeroPrice, *req.Models)
		}
		return nil
	})
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteEndpoint(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	epID := c.Param("id")

	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Exec(`DELETE FROM tenant_model_bindings WHERE model_id IN (SELECT id FROM ai_models WHERE endpoint_id = ?)`, epID).Error
	_ = db.Exec(`DELETE FROM ai_models WHERE endpoint_id = ?`, epID).Error
	_ = db.Exec(`DELETE FROM ai_endpoints WHERE id = ?`, epID).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) TestEndpoint(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	epID := c.Param("id")
	proto, baseURL, apiKey, err := h.resolveInputOrStoredCredentials(c.Request.Context(), epID, "", "", "")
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
		"ok":               true,
		"status_code":      statusCode,
		"latency_ms":       latency,
		"discovered_count": len(models),
	})
}

// ---- AI Models CRUD ----

func (h *Handler) ListWorkspaceModels(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	includeDisabled := c.Query("all") == "1"

	type modelRow struct {
		ID           string `gorm:"column:id"`
		EndpointID   string `gorm:"column:endpoint_id"`
		ProviderCode string `gorm:"column:provider_code"`
		ProviderName string `gorm:"column:provider_name"`
		ModelCode    string `gorm:"column:model_code"`
		DisplayName  string `gorm:"column:display_name"`
		MaxOutputCap int    `gorm:"column:max_output_tokens_cap"`
		IsDefault    bool   `gorm:"column:is_default"`
		Enabled      bool   `gorm:"column:enabled"`
		RpmLimit     int    `gorm:"column:rpm_limit"`
		CostInput    string `gorm:"column:cost_input"`
		CostOutput   string `gorm:"column:cost_output"`
		InputPrice   string `gorm:"column:input_price"`
		OutputPrice  string `gorm:"column:output_price"`
		CapsJSON     string `gorm:"column:caps_json"`
	}

	whereEnabled := `m.enabled = TRUE AND e.enabled = TRUE AND`
	if includeDisabled {
		whereEnabled = ``
	}

	var rows []modelRow
	_ = h.svc.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT m.id::text AS id, e.id::text AS endpoint_id, e.code AS provider_code, e.name AS provider_name,
		       m.model_code, m.display_name, m.max_output_tokens_cap,
		       COALESCE(b.is_default, FALSE) AS is_default,
		       m.enabled AS enabled,
		       COALESCE(b.rpm_limit, 120) AS rpm_limit,
		       ROUND(m.cost_input_yuan, 2)::text AS cost_input,
		       ROUND(m.cost_output_yuan, 2)::text AS cost_output,
		       ROUND(COALESCE(b.custom_input_pts, m.sale_input_pts), 2)::text AS input_price,
		       ROUND(COALESCE(b.custom_output_pts, m.sale_output_pts), 2)::text AS output_price,
		       array_to_json(m.capabilities)::text AS caps_json
		FROM ai_models m
		JOIN ai_endpoints e ON e.id = m.endpoint_id
		LEFT JOIN tenant_model_bindings b ON b.model_id = m.id AND b.tenant_id = ?
		WHERE `+whereEnabled+` (e.owner_tenant_id IS NULL OR e.owner_tenant_id = ?)
		ORDER BY COALESCE(b.is_default, FALSE) DESC, m.model_code ASC
	`, tid, tid).Scan(&rows).Error

	type modelDTO struct {
		ID            string   `json:"id"`
		EndpointID    string   `json:"endpoint_id"`
		ProviderCode  string   `json:"provider_code"`
		ProviderName  string   `json:"provider_name"`
		ModelCode     string   `json:"model_code"`
		DisplayName   string   `json:"display_name"`
		ContextWindow string   `json:"context_window"`
		IsDefault     bool     `json:"is_default"`
		Enabled       bool     `json:"enabled"`
		RpmLimit      int      `json:"rpm_limit"`
		CostInput     string   `json:"cost_input_yuan"`
		CostOutput    string   `json:"cost_output_yuan"`
		InputPrice    string   `json:"input_price"`
		OutputPrice   string   `json:"output_price"`
		Capabilities  []string `json:"capabilities"`
	}
	list := make([]modelDTO, 0, len(rows))
	for _, rw := range rows {
		var cList []string
		_ = json.Unmarshal([]byte(rw.CapsJSON), &cList)
		if cList == nil {
			cList = []string{}
		}
		ctxWin := "128K"
		if rw.MaxOutputCap >= 32000 {
			ctxWin = "256K"
		}
		list = append(list, modelDTO{
			ID:            rw.ID,
			EndpointID:    rw.EndpointID,
			ProviderCode:  rw.ProviderCode,
			ProviderName:  rw.ProviderName,
			ModelCode:     rw.ModelCode,
			DisplayName:   rw.DisplayName,
			ContextWindow: ctxWin,
			IsDefault:     rw.IsDefault,
			Enabled:       rw.Enabled,
			RpmLimit:      rw.RpmLimit,
			CostInput:     rw.CostInput,
			CostOutput:    rw.CostOutput,
			InputPrice:    rw.InputPrice,
			OutputPrice:   rw.OutputPrice,
			Capabilities:  cList,
		})
	}
	response.OK(c, list)
}

func (h *Handler) CreateModel(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		ProviderCode   string   `json:"provider_code" binding:"required"`
		ModelCode      string   `json:"model_code" binding:"required"`
		DisplayName    string   `json:"display_name"`
		Capabilities   []string `json:"capabilities"`
		CostInputYuan  string   `json:"cost_input_yuan"`
		CostOutputYuan string   `json:"cost_output_yuan"`
		InputPriceYuan string   `json:"input_price"`
		OutputPrice    string   `json:"output_price"`
		RpmLimit       int      `json:"rpm_limit"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	if strings.TrimSpace(req.DisplayName) == "" {
		req.DisplayName = req.ModelCode
	}
	if req.RpmLimit <= 0 {
		req.RpmLimit = 120
	}
	costIn := cleanDec(req.CostInputYuan)
	costOut := cleanDec(req.CostOutputYuan)
	saleIn := cleanDec(req.InputPriceYuan)
	saleOut := cleanDec(req.OutputPrice)

	db := h.svc.store.DB.WithContext(c.Request.Context())
	var epID string
	_ = db.Raw(`
		SELECT id::text FROM ai_endpoints
		WHERE code = ? AND (owner_tenant_id IS NULL OR owner_tenant_id::text = ?)
		LIMIT 1
	`, strings.TrimSpace(req.ProviderCode), tid).Scan(&epID).Error
	if epID == "" {
		response.Fail(c, errs.New(http.StatusBadRequest, 40025, "err.endpoint.not_found", "未找到对应的模型接入点，请先创建模型接入", nil))
		return
	}

	var existingCount int64
	_ = db.Raw(`SELECT COUNT(1) FROM tenant_model_bindings WHERE tenant_id = ? AND is_default = TRUE`, tid).Scan(&existingCount).Error
	makeDefault := existingCount == 0

	modelID := uuid.NewString()
	capsJSON, _ := json.Marshal(req.Capabilities)
	if len(req.Capabilities) == 0 {
		capsJSON = []byte("[]")
	}
	if err := db.Exec(`
		INSERT INTO ai_models (id, endpoint_id, model_code, display_name, tier, capabilities, max_output_tokens_cap, cost_input_yuan, cost_output_yuan, sale_input_pts, sale_output_pts, enabled)
		VALUES (?, ?, ?, ?, 'standard', ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), 8192, ?::numeric, ?::numeric, ?::numeric, ?::numeric, TRUE)
	`, modelID, epID, strings.TrimSpace(req.ModelCode), strings.TrimSpace(req.DisplayName), string(capsJSON), costIn, costOut, saleIn, saleOut).Error; err != nil {
		response.Fail(c, err)
		return
	}

	_ = db.Exec(`
		INSERT INTO tenant_model_bindings (id, tenant_id, model_id, is_default, rpm_limit, enabled)
		VALUES (?, ?, ?, ?, ?, TRUE)
		ON CONFLICT (tenant_id, model_id) DO UPDATE SET is_default = EXCLUDED.is_default, rpm_limit = EXCLUDED.rpm_limit
	`, uuid.NewString(), tid, modelID, makeDefault, req.RpmLimit).Error

	response.OK(c, gin.H{"id": modelID, "is_default": makeDefault})
}

func (h *Handler) UpdateModel(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	modelID := c.Param("id")
	var req struct {
		DisplayName    *string  `json:"display_name"`
		Capabilities   []string `json:"capabilities"`
		CostInputYuan  *string  `json:"cost_input_yuan"`
		CostOutputYuan *string  `json:"cost_output_yuan"`
		InputPriceYuan *string  `json:"input_price"`
		OutputPrice    *string  `json:"output_price"`
		RpmLimit       *int     `json:"rpm_limit"`
		Enabled        *bool    `json:"enabled"`
		IsDefault      *bool    `json:"is_default"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	wantsGlobalEdit := req.DisplayName != nil || req.Capabilities != nil ||
		req.CostInputYuan != nil || req.CostOutputYuan != nil ||
		req.InputPriceYuan != nil || req.OutputPrice != nil || req.Enabled != nil
	if wantsGlobalEdit && !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}

	db := h.svc.store.DB.WithContext(c.Request.Context())
	if req.DisplayName != nil {
		_ = db.Exec(`UPDATE ai_models SET display_name = ? WHERE id = ?`, strings.TrimSpace(*req.DisplayName), modelID).Error
	}
	if req.Capabilities != nil {
		capsJSON, _ := json.Marshal(req.Capabilities)
		_ = db.Exec(`UPDATE ai_models SET capabilities = ARRAY(SELECT jsonb_array_elements_text(?::jsonb)) WHERE id = ?`, string(capsJSON), modelID).Error
	}
	if req.CostInputYuan != nil {
		_ = db.Exec(`UPDATE ai_models SET cost_input_yuan = ?::numeric WHERE id = ?`, cleanDec(*req.CostInputYuan), modelID).Error
	}
	if req.CostOutputYuan != nil {
		_ = db.Exec(`UPDATE ai_models SET cost_output_yuan = ?::numeric WHERE id = ?`, cleanDec(*req.CostOutputYuan), modelID).Error
	}
	if req.InputPriceYuan != nil {
		_ = db.Exec(`UPDATE ai_models SET sale_input_pts = ?::numeric WHERE id = ?`, cleanDec(*req.InputPriceYuan), modelID).Error
	}
	if req.OutputPrice != nil {
		_ = db.Exec(`UPDATE ai_models SET sale_output_pts = ?::numeric WHERE id = ?`, cleanDec(*req.OutputPrice), modelID).Error
	}
	if req.Enabled != nil {
		_ = db.Exec(`UPDATE ai_models SET enabled = ? WHERE id = ?`, *req.Enabled, modelID).Error
	}
	if req.RpmLimit != nil {
		_ = db.Exec(`
			INSERT INTO tenant_model_bindings (id, tenant_id, model_id, rpm_limit, enabled)
			VALUES (?, ?, ?, ?, TRUE)
			ON CONFLICT (tenant_id, model_id) DO UPDATE SET rpm_limit = EXCLUDED.rpm_limit
		`, uuid.NewString(), tid, modelID, *req.RpmLimit).Error
	}
	if req.IsDefault != nil && *req.IsDefault {
		_ = db.Exec(`UPDATE tenant_model_bindings SET is_default = FALSE WHERE tenant_id = ?`, tid).Error
		_ = db.Exec(`
			INSERT INTO tenant_model_bindings (id, tenant_id, model_id, is_default, rpm_limit, enabled)
			VALUES (?, ?, ?, TRUE, 120, TRUE)
			ON CONFLICT (tenant_id, model_id) DO UPDATE SET is_default = TRUE, enabled = TRUE
		`, uuid.NewString(), tid, modelID).Error
		if h.canManageEndpoints(p) {
			_ = db.Exec(`UPDATE ai_models SET enabled = TRUE WHERE id = ?`, modelID).Error
		}
	}
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteModel(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	if !h.canManageEndpoints(p) {
		response.Fail(c, errs.ErrForbidden)
		return
	}
	modelID := c.Param("id")
	db := h.svc.store.DB.WithContext(c.Request.Context())
	_ = db.Exec(`DELETE FROM tenant_model_bindings WHERE model_id = ?`, modelID).Error
	_ = db.Exec(`DELETE FROM ai_models WHERE id = ?`, modelID).Error
	response.OK(c, gin.H{"deleted": true})
}

func cleanDec(s string) string {
	v := strings.TrimSpace(strings.ReplaceAll(s, ",", ""))
	if v == "" {
		return "0"
	}
	return v
}
