package contract

import "context"

type ModelSpec struct {
	ModelID             string   `json:"model_id"`
	ModelCode           string   `json:"model_code"`
	DisplayName         string   `json:"display_name"`
	Protocol            string   `json:"protocol"`
	IsBYOK              bool     `json:"is_byok"`
	MaxOutputTokensCap  int      `json:"max_output_tokens_cap"`
	Capabilities        []string `json:"capabilities"`
}

// Service exposes multi-protocol upstream model routing without leaking API keys.
type Service interface {
	ResolveTenantModel(ctx context.Context, tenantID string, requestedModelCode string) (*ModelSpec, error)
}
