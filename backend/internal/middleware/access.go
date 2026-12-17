package middleware

import (
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/opregistry"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

const (
	ctxPrincipalKey = "aether.principal"
	HeaderTenantID  = "X-Tenant-Id"
)

type Principal struct {
	UserID       string
	TenantID     string
	TenantCode   string
	IsSuperAdmin bool
	LevelRank    int
	RoleIDs      []string // Casbin subjects MUST be formatted as "role:<id>"
	Permissions  map[string]struct{}
}

// CasbinSubjects enforces `role:<role_id>` formatting to prevent cross-tenant role code collisions.
func (p *Principal) CasbinSubjects() []string {
	out := make([]string, 0, len(p.RoleIDs))
	for _, id := range p.RoleIDs {
		out = append(out, "role:"+id)
	}
	return out
}

type PolicyEvaluator interface {
	HasPermission(p *Principal, permCode string) bool
}

// Access is the single fail-closed multi-tenant & RBAC facade across all HTTP controllers.
type Access struct {
	Mode              config.DeploymentMode
	DefaultTenantCode string
	Registry          *opregistry.Registry
	Evaluator         PolicyEvaluator
}

func SetPrincipal(c *gin.Context, p *Principal) {
	c.Set(ctxPrincipalKey, p)
}

func GetPrincipal(c *gin.Context) (*Principal, bool) {
	val, ok := c.Get(ctxPrincipalKey)
	if !ok {
		return nil, false
	}
	p, ok := val.(*Principal)
	return p, ok && p != nil
}

// TenantID extracts the effective tenant ID in fail-closed mode.
// Empty tenant or standalone mismatch always returns an error (never falls through).
func (a *Access) TenantID(c *gin.Context) (string, error) {
	p, ok := GetPrincipal(c)
	if !ok || p.UserID == "" {
		return "", errs.ErrUnauthorized
	}

	headerTenant := strings.TrimSpace(c.GetHeader(HeaderTenantID))

	if a.Mode == config.ModeStandalone {
		if p.TenantCode != a.DefaultTenantCode {
			return "", errs.ErrTenantMismatch
		}
		if headerTenant != "" && headerTenant != p.TenantID && headerTenant != a.DefaultTenantCode {
			return "", errs.ErrTenantMismatch
		}
		if p.TenantID == "" {
			return "", errs.ErrTenantMissing
		}
		return p.TenantID, nil
	}

	// SaaS mode: super_admin may explicitly pass X-Tenant-Id to inspect/assist a target tenant.
	if headerTenant != "" {
		if p.IsSuperAdmin {
			return headerTenant, nil
		}
		if headerTenant != p.TenantID {
			return "", errs.ErrTenantMismatch
		}
	}

	if p.TenantID == "" {
		return "", errs.ErrTenantMissing
	}
	return p.TenantID, nil
}

// OwnsRow performs fail-closed row-level tenant ownership verification.
func (a *Access) OwnsRow(c *gin.Context, rowTenantID string) bool {
	if rowTenantID == "" {
		return false
	}
	tid, err := a.TenantID(c)
	if err != nil {
		return false
	}
	return tid == rowTenantID
}

// CheckRow returns ErrTenantMismatch if the target row belongs to another tenant.
func (a *Access) CheckRow(c *gin.Context, rowTenantID string) error {
	if !a.OwnsRow(c, rowTenantID) {
		return errs.ErrTenantMismatch
	}
	return nil
}

// Require enforces opregistry registration and RBAC permission check on a route.
func (a *Access) Require(permCode string) gin.HandlerFunc {
	reg := a.Registry
	if reg == nil {
		reg = opregistry.Default
	}
	if !reg.Exists(permCode) {
		panic("middleware.Access.Require: unregistered perm_code " + permCode)
	}

	return func(c *gin.Context) {
		p, ok := GetPrincipal(c)
		if !ok || p.UserID == "" {
			response.Fail(c, errs.ErrUnauthorized)
			c.Abort()
			return
		}
		if !p.IsSuperAdmin {
			allowed := false
			if a.Evaluator != nil {
				allowed = a.Evaluator.HasPermission(p, permCode)
			} else if p.Permissions != nil {
				_, allowed = p.Permissions[permCode]
			}
			if !allowed {
				response.Fail(c, errs.ErrForbidden)
				c.Abort()
				return
			}
		}
		c.Next()
	}
}

// PermsProperSubset enforces anti-escalation rule: granted permissions must be a subset of operator's permissions,
// and non-super-admins can never assign platform.* permissions or operate on equal/higher rank accounts.
func PermsProperSubset(operator *Principal, targetLevelRank int, assignSuperAdmin bool, grantedPerms []string) error {
	if operator == nil {
		return errs.ErrUnauthorized
	}
	if assignSuperAdmin {
		return errs.ErrPrivEscalation
	}
	if !operator.IsSuperAdmin {
		if targetLevelRank <= operator.LevelRank {
			return errs.ErrPrivEscalation
		}
		for _, perm := range grantedPerms {
			if strings.HasPrefix(perm, "platform.") {
				return errs.ErrPrivEscalation
			}
			if _, ok := operator.Permissions[perm]; !ok {
				return errs.ErrPrivEscalation
			}
		}
	}
	return nil
}
