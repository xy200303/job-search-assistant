package contract

import (
	"context"

	"github.com/casbin/casbin/v2"
)

type UserIdentity struct {
	UserID       string   `json:"user_id"`
	TenantID     string   `json:"tenant_id"`
	TenantCode   string   `json:"tenant_code"`
	Name         string   `json:"name"`
	Locale       string   `json:"locale"`
	IsSuperAdmin bool     `json:"is_super_admin"`
	RoleIDs      []string `json:"role_ids"`
	Permissions  []string `json:"permissions"`
}

// Service exposes IAM / RBAC / external identity mapping contracts across domains.
type Service interface {
	VerifySession(ctx context.Context, accessToken string) (*UserIdentity, error)
	ResolveExternalIdentity(ctx context.Context, tenantID, userID, connectorCode string) (string, error)
	Enforcer() *casbin.SyncedEnforcer
}
