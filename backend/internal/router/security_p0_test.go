package router_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/jwt"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/router"
)

func TestP0SessionRevocationAndCrossTenantRejection(t *testing.T) {
	cfg, err := config.LoadFromEnv()
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	sessions := redisstore.NewMemory()
	eng, _ := router.WireWithDeps(cfg, nil, sessions)

	ctx := context.Background()
	now := time.Now()
	jti := "jti_test_001"

	_ = sessions.SaveSession(ctx, "web", "user_a", jti, redisstore.SessionPayload{
		UserID:       "user_a",
		TenantID:     "tenant_a",
		TenantCode:   "ct-a",
		Channel:      "web",
		Name:         "Alice",
		Locale:       "zh-CN",
		IsSuperAdmin: false,
		LevelRank:    5,
		RoleIDs:      []string{"role_pm"},
		Permissions:  []string{"career.coach.invoke"},
	}, time.Hour)

	tok, err := jwt.Sign(cfg.JWTSecret, jwt.Claims{
		UserID:     "user_a",
		TenantID:   "tenant_a",
		TenantCode: "ct-a",
		Channel:    "web",
		JTI:        jti,
		IssuedAt:   now.Unix(),
		ExpiresAt:  now.Add(time.Hour).Unix(),
	})
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}

	// 1. Cross-tenant header spoofing by Tenant A user targeting Tenant B MUST be 100% rejected (40302)
	for _, path := range []string{"/api/v1/responses", "/api/v1/connectors", "/v1/bridge/ws", "/v1/events/ingest", "/api/v1/scheduled-tasks"} {
		for _, route := range eng.Routes() {
			if route.Path == path {
				t.Fatalf("legacy route mounted: %s", path)
			}
		}
	}
	reqCross := httptest.NewRequest(http.MethodGet, "/api/v1/career/chats", nil)
	reqCross.Header.Set("Authorization", "Bearer "+tok)
	reqCross.Header.Set("X-Tenant-Id", "tenant_b")
	wCross := httptest.NewRecorder()
	eng.ServeHTTP(wCross, reqCross)
	if wCross.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant spoofing, got %d (%s)", wCross.Code, wCross.Body.String())
	}

	// 2. Unauthorized RBAC route (`platform.tenant.manage`) MUST be rejected (40303)
	reqEscal := httptest.NewRequest(http.MethodGet, "/api/v1/platform/tenants", nil)
	reqEscal.Header.Set("Authorization", "Bearer "+tok)
	wEscal := httptest.NewRecorder()
	eng.ServeHTTP(wEscal, reqEscal)
	if wEscal.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-super-admin platform route, got %d", wEscal.Code)
	}

	// 3. Logout immediately deletes Redis session; reusing the unexpired JWT MUST be rejected (40100)
	reqOut := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqOut.Header.Set("Authorization", "Bearer "+tok)
	wOut := httptest.NewRecorder()
	eng.ServeHTTP(wOut, reqOut)
	if wOut.Code != http.StatusOK {
		t.Fatalf("expected 200 on logout, got %d", wOut.Code)
	}

	reqReplay := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqReplay.Header.Set("Authorization", "Bearer "+tok)
	wReplay := httptest.NewRecorder()
	eng.ServeHTTP(wReplay, reqReplay)
	if wReplay.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after Redis session deletion, got %d", wReplay.Code)
	}
}
