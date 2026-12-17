package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"github.com/gin-gonic/gin"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestCrossTenantRejectionFailClosed(t *testing.T) {
	acc := &middleware.Access{
		Mode:              config.ModeSaaS,
		DefaultTenantCode: "default",
	}

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/projects", nil)
	c.Request.Header.Set(middleware.HeaderTenantID, "tenant-b")

	middleware.SetPrincipal(c, &middleware.Principal{
		UserID:     "user-a",
		TenantID:   "tenant-a",
		TenantCode: "chengtou-a",
	})

	// Attempting to spoof X-Tenant-Id for tenant-b must fail.
	if _, err := acc.TenantID(c); err == nil {
		t.Fatal("expected cross-tenant header spoof to be rejected")
	}

	// Without spoofed header, row belonging to tenant-b must still be rejected.
	c.Request.Header.Del(middleware.HeaderTenantID)
	if err := acc.CheckRow(c, "tenant-b"); err == nil {
		t.Fatal("expected row ownership check for tenant-b to fail")
	}
	if err := acc.CheckRow(c, "tenant-a"); err != nil {
		t.Fatalf("expected own tenant row to pass, got %v", err)
	}
}

func TestStandaloneTenantLock(t *testing.T) {
	acc := &middleware.Access{
		Mode:              config.ModeStandalone,
		DefaultTenantCode: "default",
	}

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/projects", nil)
	c.Request.Header.Set(middleware.HeaderTenantID, "other-tenant")

	middleware.SetPrincipal(c, &middleware.Principal{
		UserID:     "user-1",
		TenantID:   "tid-default",
		TenantCode: "default",
	})

	if _, err := acc.TenantID(c); err == nil {
		t.Fatal("expected standalone mismatched tenant header to be rejected")
	}
}

func TestPrivilegeEscalationGuard(t *testing.T) {
	tenantAdmin := &middleware.Principal{
		UserID:       "admin-1",
		TenantID:     "tenant-a",
		IsSuperAdmin: false,
		LevelRank:    10,
		Permissions: map[string]struct{}{
			"system.user.manage": {},
			"workspace.chat.invoke": {},
		},
	}

	// Cannot assign super_admin.
	if err := middleware.PermsProperSubset(tenantAdmin, 20, true, []string{"workspace.chat.invoke"}); err == nil {
		t.Fatal("expected super_admin assignment to be rejected")
	}

	// Cannot operate on equal or higher rank (10 <= 10).
	if err := middleware.PermsProperSubset(tenantAdmin, 10, false, []string{"workspace.chat.invoke"}); err == nil {
		t.Fatal("expected equal-rank operation to be rejected")
	}

	// Cannot grant permissions operator does not possess.
	if err := middleware.PermsProperSubset(tenantAdmin, 20, false, []string{"tenant.billing.quota"}); err == nil {
		t.Fatal("expected granting unowned permission to be rejected")
	}

	// Valid proper subset on lower-rank role must succeed.
	if err := middleware.PermsProperSubset(tenantAdmin, 20, false, []string{"workspace.chat.invoke"}); err != nil {
		t.Fatalf("expected valid subset assignment to pass, got %v", err)
	}
}
