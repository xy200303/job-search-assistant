package router_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/router"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func replaceDBName(rawDSN, newDB string) (string, error) {
	u, err := url.Parse(rawDSN)
	if err != nil {
		return "", err
	}
	u.Path = "/" + newDB
	return u.String(), nil
}

func TestP0RealPostgresMigrationAndGovernanceClosedLoop(t *testing.T) {
	adminDSN := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if adminDSN == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping real PostgreSQL migration & closed-loop smoke test")
	}

	adminDB, err := gorm.Open(postgres.Open(adminDSN), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatalf("connect admin postgres: %v", err)
	}
	adminSQL, err := adminDB.DB()
	if err != nil {
		t.Fatalf("unwrap admin sql.DB: %v", err)
	}
	t.Cleanup(func() {
		_ = adminSQL.Close()
	})

	tempDBName := fmt.Sprintf("aether_p0_test_%d", time.Now().UnixNano())
	if err := adminDB.Exec(fmt.Sprintf(`CREATE DATABASE %s`, tempDBName)).Error; err != nil {
		t.Fatalf("create scratch database %s: %v", tempDBName, err)
	}
	t.Cleanup(func() {
		_ = adminDB.Exec(fmt.Sprintf(`DROP DATABASE IF EXISTS %s WITH (FORCE)`, tempDBName)).Error
	})

	testDSN, err := replaceDBName(adminDSN, tempDBName)
	if err != nil {
		t.Fatalf("build scratch dsn: %v", err)
	}

	cfg, err := config.LoadFromEnv()
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	cfg.DeploymentMode = config.ModeSaaS
	cfg.DatabaseDSN = testDSN
	cfg.Upload.LocalDir = t.TempDir()

	ctx := context.Background()

	// 1. Empty DB migration (00001..00006) + idempotent re-run & double SeedBaseline verification
	store, err := database.OpenAndMigrate(ctx, testDSN)
	if err != nil {
		t.Fatalf("OpenAndMigrate on empty PostgreSQL 18 failed: %v", err)
	}
	t.Cleanup(func() {
		if sqlDB, dbErr := store.DB.DB(); dbErr == nil {
			_ = sqlDB.Close()
		}
	})

	if err := database.SeedBaseline(ctx, store, cfg); err != nil {
		t.Fatalf("first SeedBaseline failed: %v", err)
	}
	if err := database.SeedBaseline(ctx, store, cfg); err != nil {
		t.Fatalf("second idempotent SeedBaseline failed: %v", err)
	}

	sessions := redisstore.NewMemory()
	eng, ctr := router.WireWithDeps(cfg, store, sessions)

	doJSON := func(method, path, token, tenantHeader string, body any) (*httptest.ResponseRecorder, map[string]any) {
		t.Helper()
		var rawBody []byte
		if body != nil {
			rawBody, _ = json.Marshal(body)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(rawBody))
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if tenantHeader != "" {
			req.Header.Set("X-Tenant-Id", tenantHeader)
		}
		w := httptest.NewRecorder()
		eng.ServeHTTP(w, req)
		var parsed map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &parsed)
		return w, parsed
	}

	// 2. Prometheus /metrics exposition check
	wMetrics := httptest.NewRecorder()
	eng.ServeHTTP(wMetrics, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if wMetrics.Code != http.StatusOK || !strings.Contains(wMetrics.Body.String(), "aether_up 1") {
		t.Fatalf("unexpected /metrics response: %d %s", wMetrics.Code, wMetrics.Body.String())
	}

	// 3. Real password login against seeded super_admin
	wLogin, loginResp := doJSON(http.MethodPost, "/api/v1/auth/login", "", "", map[string]any{
		"phone":    cfg.AdminPhone,
		"password": cfg.AdminPassword,
		"channel":  "web",
	})
	if wLogin.Code != http.StatusOK {
		t.Fatalf("super_admin login failed: %d %s", wLogin.Code, wLogin.Body.String())
	}
	loginData := loginResp["data"].(map[string]any)
	adminToken := loginData["access_token"].(string)
	primaryTenantID := loginData["tenant"].(map[string]any)["id"].(string)

	// 4. Assistant Push Policies GET + PUT persistence
	wPolPut, _ := doJSON(http.MethodPut, "/api/v1/assistants/policies", adminToken, primaryTenantID, map[string]any{
		"alert_push":  true,
		"report_push": false,
		"quiet_hours": true,
	})
	if wPolPut.Code != http.StatusOK {
		t.Fatalf("PUT /assistants/policies failed: %d %s", wPolPut.Code, wPolPut.Body.String())
	}
	wPolGet, polGetResp := doJSON(http.MethodGet, "/api/v1/assistants/policies", adminToken, primaryTenantID, nil)
	if wPolGet.Code != http.StatusOK || polGetResp["data"].(map[string]any)["report_push"] != false {
		t.Fatalf("GET /assistants/policies did not persist report_push=false: %s", wPolGet.Body.String())
	}

	// 5. IAM Org, Post, Role, User full CRUD + session revocation on disable
	wOrgCreate, orgCreateResp := doJSON(http.MethodPost, "/api/v1/admin/org-units", adminToken, primaryTenantID, map[string]any{
		"parent_id": database.SeedOrgRootID,
		"code":      "DEPT_OPS_01",
		"name":      "品质运营部",
		"unit_type": "dept",
	})
	if wOrgCreate.Code != http.StatusOK {
		t.Fatalf("create org failed: %d %s", wOrgCreate.Code, wOrgCreate.Body.String())
	}
	orgID := orgCreateResp["data"].(map[string]any)["id"].(string)

	wOrgUpd, _ := doJSON(http.MethodPut, "/api/v1/admin/org-units/"+orgID, adminToken, primaryTenantID, map[string]any{
		"parent_id": database.SeedOrgRootID,
		"code":      "DEPT_OPS_01",
		"name":      "品质运营中心",
		"unit_type": "dept",
	})
	if wOrgUpd.Code != http.StatusOK {
		t.Fatalf("update org failed: %d %s", wOrgUpd.Code, wOrgUpd.Body.String())
	}

	wPostCreate, postResp := doJSON(http.MethodPost, "/api/v1/admin/posts", adminToken, primaryTenantID, map[string]any{
		"code":       "OPS_DIRECTOR",
		"name":       "运营总监",
		"sort_order": 2,
	})
	if wPostCreate.Code != http.StatusOK {
		t.Fatalf("create post failed: %d %s", wPostCreate.Code, wPostCreate.Body.String())
	}
	postID := postResp["data"].(map[string]any)["id"].(string)

	wPostUpd, _ := doJSON(http.MethodPut, "/api/v1/admin/posts/"+postID, adminToken, primaryTenantID, map[string]any{
		"code":       "OPS_DIRECTOR",
		"name":       "高级运营总监",
		"sort_order": 3,
		"status":     "disabled",
	})
	if wPostUpd.Code != http.StatusOK {
		t.Fatalf("update post failed: %d %s", wPostUpd.Code, wPostUpd.Body.String())
	}

	wRoleCreate, roleResp := doJSON(http.MethodPost, "/api/v1/admin/roles", adminToken, primaryTenantID, map[string]any{
		"code":       "ops_auditor",
		"name":       "运营审计员",
		"data_scope": "org_and_sub",
		"level_rank": 35,
	})
	if wRoleCreate.Code != http.StatusOK {
		t.Fatalf("create role failed: %d %s", wRoleCreate.Code, wRoleCreate.Body.String())
	}
	roleID := roleResp["data"].(map[string]any)["id"].(string)

	wUserCreate, userResp := doJSON(http.MethodPost, "/api/v1/admin/users", adminToken, primaryTenantID, map[string]any{
		"phone":          "13912345678",
		"name":           "李经理",
		"password":       "Passw0rd!23",
		"primary_org_id": orgID,
		"role_ids":       []string{roleID},
	})
	if wUserCreate.Code != http.StatusOK {
		t.Fatalf("create user failed: %d %s", wUserCreate.Code, wUserCreate.Body.String())
	}
	newUserID := userResp["data"].(map[string]any)["id"].(string)

	// Login as new user, then disable via UpdateUser and confirm immediate Redis session revocation
	wSubLogin, subLoginResp := doJSON(http.MethodPost, "/api/v1/auth/login", "", "", map[string]any{
		"phone":    "13912345678",
		"password": "Passw0rd!23",
		"channel":  "web",
	})
	if wSubLogin.Code != http.StatusOK {
		t.Fatalf("sub-user login failed: %d %s", wSubLogin.Code, wSubLogin.Body.String())
	}
	subToken := subLoginResp["data"].(map[string]any)["access_token"].(string)

	t.Run("personal resume revisions", func(t *testing.T) {
		const path = "/api/v1/resumes"
		call := func(method, suffix, token string, input any, status int) any {
			t.Helper()
			recorder, envelope := doJSON(method, path+suffix, token, primaryTenantID, input)
			if recorder.Code != status {
				t.Fatalf("%s resume got %d, want %d (%v)", method, recorder.Code, status, envelope["err_key"])
			}
			return envelope["data"]
		}
		call("GET", "", "", nil, 401)
		call("POST", "/photo/enhance", adminToken, map[string]any{"photo": "bad"}, 403)
		call("POST", "/photo/enhance", adminToken, map[string]any{"consent": true, "photo": "bad"}, 400)
		call("POST", "", adminToken, map[string]any{"title": "QA", "photo": "data:image/png;base64,YWJj"}, 400)
		input := map[string]any{"title": "QA", "content": map[string]any{"skills": []string{"Go"}}}
		created := call("POST", "", adminToken, input, 200).(map[string]any)
		id := created["id"].(string)
		t.Run("photo persistence and removal", func(t *testing.T) {
			pathID := "/" + id
			photo := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
			payload := map[string]any{"title": "Photo", "photo": photo}
			other := call("POST", "", adminToken, payload, 200).(map[string]any)
			otherID := "/" + other["id"].(string)
			if call("GET", pathID, adminToken, nil, 200).(map[string]any)["photo"] != nil {
				t.Fatal("unrelated resume got photo")
			}
			delete(payload, "photo")
			payload["revision"] = 1
			call("PUT", otherID, adminToken, payload, 200)
			got, _ := call("GET", otherID, adminToken, nil, 200).(map[string]any)["photo"].(string)
			if !strings.HasPrefix(got, "data:image/jpeg;base64,") {
				t.Fatal("photo lost on text edit")
			}
			res, _ := doJSON("GET", path+otherID, subToken, primaryTenantID, nil)
			if res.Code != 403 && res.Code != 404 {
				t.Fatal("other user read portrait")
			}
			payload["revision"] = 2
			payload["photo"] = ""
			call("PUT", otherID, adminToken, payload, 200)
			if call("GET", otherID, adminToken, nil, 200).(map[string]any)["photo"] != nil {
				t.Fatal("photo still visible")
			}
		})
		if created["draft"] != false || created["revision"] != float64(1) {
			t.Fatal("manual revision")
		}
		if err := store.DB.Exec(`INSERT INTO personal_resume_versions (resume_id,revision,tenant_id,user_id,title,content,draft)
			SELECT resume_id,2,tenant_id,user_id,'Agent',content,true FROM personal_resume_versions WHERE resume_id=?`, id).Error; err != nil {
			t.Fatal(err)
		}
		if call("GET", "/"+id+"?confirmed=true", adminToken, nil, 200).(map[string]any)["title"] != "QA" {
			t.Fatal("draft replaced confirmed resume")
		}
		rows := call("GET", "", adminToken, nil, 200).([]any)
		if len(rows) != 2 || rows[0].(map[string]any)["draft"] != true {
			t.Fatal("latest draft missing")
		}
		input["revision"] = 1
		call("PUT", "/"+id, adminToken, input, 409)
		input["revision"] = 2
		if call("PUT", "/"+id, adminToken, input, 200).(map[string]any)["revision"] != float64(3) {
			t.Fatal("confirmation failed")
		}
		for _, method := range []string{"GET", "PUT"} {
			recorder, _ := doJSON(method, path+"/"+id, subToken, primaryTenantID, input)
			if recorder.Code != 403 && recorder.Code != 404 {
				t.Fatalf("cross-user %s returned %d", method, recorder.Code)
			}
		}
	})

	t.Run("personal session isolation", func(t *testing.T) {
		messages := agent.NewStore(store, ctr.FileLink)
		begin := func(owner, id string) (string, error) {
			sid, _, _, err := messages.BeginTurn(ctx, primaryTenantID, owner, id, "", "hello", nil, nil, nil)
			return sid, err
		}
		id, err := begin(newUserID, "")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := begin(database.SeedUserSuperAdminID, id); err == nil {
			t.Fatal("cross-user session accepted")
		}
		if _, err := begin(newUserID, id); err != nil {
			t.Fatal(err)
		}
		if err := messages.DeleteSession(ctx, id); err != nil {
			t.Fatal(err)
		}
		if _, err := begin(newUserID, id); err == nil {
			t.Fatal("deleted session accepted")
		}
		for _, route := range eng.Routes() {
			if strings.HasPrefix(route.Path, "/api/v1/career") {
				t.Fatalf("obsolete route: %s", route.Path)
			}
		}
	})
	wUserDisable, _ := doJSON(http.MethodPut, "/api/v1/admin/users/"+newUserID, adminToken, primaryTenantID, map[string]any{
		"status": "disabled",
	})
	if wUserDisable.Code != http.StatusOK {
		t.Fatalf("disable user failed: %d %s", wUserDisable.Code, wUserDisable.Body.String())
	}
	wSubMe, _ := doJSON(http.MethodGet, "/api/v1/auth/me", subToken, "", nil)
	if wSubMe.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after disabling user revokes session, got %d", wSubMe.Code)
	}

	// 6. Billing 3D Monthly Quota Interception + Zombie Hold Sweep + Daily Ledger Aggregation
	wQuotaCreate, quotaCreateResp := doJSON(http.MethodPost, "/api/v1/admin/billing/quotas", adminToken, primaryTenantID, map[string]any{
		"scope_type":    "user",
		"scope_id":      newUserID,
		"monthly_limit": "5.00",
	})
	if wQuotaCreate.Code != http.StatusOK {
		t.Fatalf("create quota failed: %d %s", wQuotaCreate.Code, wQuotaCreate.Body.String())
	}
	quotaID := quotaCreateResp["data"].(map[string]any)["id"].(string)

	// Insert a non-BYOK usage log of ¥6.50 for newUserID and verify QueryScopeMonthSpend + Reserve 402 interception
	endpointID := uuid.NewString()
	paidModelID := uuid.NewString()
	if err := store.DB.Exec(`
		INSERT INTO ai_endpoints (id, owner_tenant_id, code, name, task_kind, protocol, config_json, credential_ciphertext, enabled)
		VALUES (?, NULL, 'test-paid-ep', 'Test Paid Endpoint', 'llm_chat', 'openai_chat', '{"base_url":"https://api.example.com/v1"}'::jsonb, '\x01'::bytea, TRUE)
	`, endpointID).Error; err != nil {
		t.Fatalf("insert test endpoint: %v", err)
	}
	if err := store.DB.Exec(`
		INSERT INTO ai_models (id, endpoint_id, model_code, display_name, tier, capabilities, max_output_tokens_cap, cost_input_yuan, cost_output_yuan, sale_input_pts, sale_output_pts, enabled)
		VALUES (?, ?, 'gpt-test-paid', 'GPT Test Paid', 'standard', ARRAY['tool_call'], 8192, 1.0, 2.0, 2.0, 4.0, TRUE)
	`, paidModelID, endpointID).Error; err != nil {
		t.Fatalf("insert test model: %v", err)
	}
	_ = store.DB.Exec(`
		INSERT INTO llm_usage_logs (id, tenant_id, user_id, client_kind, model_code, is_byok, prompt_tokens, completion_tokens, cached_tokens, cost_yuan, sale_points, latency_ms, status, created_at)
		VALUES (?, ?, ?, 'web', 'gpt-test-paid', FALSE, 1000, 500, 0, 3.00, 6.50, 420, 'succeeded', NOW())
	`, uuid.NewString(), primaryTenantID, newUserID).Error

	wQuotasList, quotasListResp := doJSON(http.MethodGet, "/api/v1/admin/billing/quotas", adminToken, primaryTenantID, nil)
	if wQuotasList.Code != http.StatusOK || !strings.Contains(wQuotasList.Body.String(), `"used_this_month":"6.50"`) {
		t.Fatalf("expected used_this_month=6.50 in ListQuotas, got: %s", wQuotasList.Body.String())
	}
	_ = quotasListResp

	if _, reserveErr := ctr.BillingSvc.Reserve(ctx, primaryTenantID, newUserID, paidModelID, 200, 512); reserveErr == nil || !strings.Contains(reserveErr.Error(), "预算") {
		t.Fatalf("expected monthly quota exceeded error on Reserve, got: %v", reserveErr)
	}

	// Disable quota via PATCH and verify Reserve succeeds, then expire hold & sweep
	wQuotaToggle, _ := doJSON(http.MethodPatch, "/api/v1/admin/billing/quotas/"+quotaID, adminToken, primaryTenantID, map[string]any{
		"enabled": false,
	})
	if wQuotaToggle.Code != http.StatusOK {
		t.Fatalf("toggle quota failed: %d %s", wQuotaToggle.Code, wQuotaToggle.Body.String())
	}
	holdReceipt, reserveErr := ctr.BillingSvc.Reserve(ctx, primaryTenantID, newUserID, paidModelID, 200, 512)
	if reserveErr != nil || holdReceipt.HoldID == "" {
		t.Fatalf("expected Reserve to succeed after disabling quota, got err=%v", reserveErr)
	}
	_ = store.DB.Exec(`UPDATE wallet_holds SET expires_at = NOW() - INTERVAL '2 minutes' WHERE id = ?`, holdReceipt.HoldID).Error
	if swept := ctr.BillingSvc.SweepExpiredHolds(ctx); swept != 1 {
		t.Fatalf("expected SweepExpiredHolds to release 1 expired hold, got %d", swept)
	}

	// Insert yesterday's usage log and verify AggregateDailyLedger writes daily_consume row idempotently
	_ = store.DB.Exec(`
		INSERT INTO llm_usage_logs (id, tenant_id, user_id, client_kind, model_code, is_byok, prompt_tokens, completion_tokens, cached_tokens, cost_yuan, sale_points, latency_ms, status, created_at)
		VALUES (?, ?, ?, 'scheduler', 'gpt-test-paid', FALSE, 800, 400, 0, 1.00, 2.25, 310, 'succeeded', NOW() - INTERVAL '1 day')
	`, uuid.NewString(), primaryTenantID, newUserID).Error
	if agg1 := ctr.BillingSvc.AggregateDailyLedger(ctx); agg1 < 1 {
		t.Fatalf("expected AggregateDailyLedger >= 1 on first run, got %d", agg1)
	}
	if agg2 := ctr.BillingSvc.AggregateDailyLedger(ctx); agg2 != 0 {
		t.Fatalf("expected AggregateDailyLedger == 0 on idempotent second run, got %d", agg2)
	}

	// 7. Multi-Tenant Data Dictionary Partial Unique Index + Custom SysConfig + 3-Tab Audit Logs
	wTenant2, tenant2Resp := doJSON(http.MethodPost, "/api/v1/platform/tenants", adminToken, "", map[string]any{
		"code":           "wuhan-ct-second",
		"name":           "武汉城投第二物业",
		"plan_code":      "enterprise",
		"daily_auto_cap": "120.00",
	})
	if wTenant2.Code != http.StatusOK {
		t.Fatalf("create second tenant failed: %d %s", wTenant2.Code, wTenant2.Body.String())
	}
	secondTenantID := tenant2Resp["data"].(map[string]any)["id"].(string)

	wDictType, _ := doJSON(http.MethodPost, "/api/v1/admin/dicts/types", adminToken, primaryTenantID, map[string]any{
		"code":   "dossier_archive_tag",
		"name":   "卷宗归档标签",
		"status": "enabled",
	})
	if wDictType.Code != http.StatusOK {
		t.Fatalf("create dict type failed: %d %s", wDictType.Code, wDictType.Body.String())
	}
	// Both Tenant 1 and Tenant 2 add the exact same custom value "annual_bid" under "dossier_archive_tag"
	wDictItemT1, _ := doJSON(http.MethodPost, "/api/v1/admin/dicts/dossier_archive_tag/items?scope=tenant", adminToken, primaryTenantID, map[string]any{
		"label":      "年度招投标",
		"value":      "annual_bid",
		"sort_order": 1,
		"tag_color":  "processing",
	})
	wDictItemT2, _ := doJSON(http.MethodPost, "/api/v1/admin/dicts/dossier_archive_tag/items?scope=tenant", adminToken, secondTenantID, map[string]any{
		"label":      "年度招投标(二部)",
		"value":      "annual_bid",
		"sort_order": 1,
		"tag_color":  "success",
	})
	if wDictItemT1.Code != http.StatusOK || wDictItemT2.Code != http.StatusOK {
		t.Fatalf("multi-tenant dict partial unique index failed: T1=%d (%s), T2=%d (%s)",
			wDictItemT1.Code, wDictItemT1.Body.String(), wDictItemT2.Code, wDictItemT2.Body.String())
	}

	// Custom SysConfig create & delete + builtin protection
	wCfgCreate, _ := doJSON(http.MethodPut, "/api/v1/admin/sys-configs/custom.report_title/baseline", adminToken, "", map[string]any{
		"key":            "custom.report_title",
		"config_group":   "infra",
		"value":          "城投周报",
		"value_type":     "string",
		"allow_override": true,
		"description":    "自定义简报标题",
	})
	if wCfgCreate.Code != http.StatusOK {
		t.Fatalf("create custom sys_config failed: %d %s", wCfgCreate.Code, wCfgCreate.Body.String())
	}
	wBuiltinDel, _ := doJSON(http.MethodDelete, "/api/v1/admin/sys-configs/client.min_desktop_version", adminToken, "", nil)
	if wBuiltinDel.Code == http.StatusOK {
		t.Fatalf("expected builtin sys_config deletion to be blocked")
	}
	wCfgDel, _ := doJSON(http.MethodDelete, "/api/v1/admin/sys-configs/custom.report_title", adminToken, "", nil)
	if wCfgDel.Code != http.StatusOK {
		t.Fatalf("delete custom sys_config failed: %d %s", wCfgDel.Code, wCfgDel.Body.String())
	}

	// 8. Connectors Role Policy, Event Rule & Desktop Device CRUD + Audit Tools & Tickets endpoints
	wRuleCreate, ruleCreateResp := doJSON(http.MethodPost, "/api/v1/admin/events/rules", adminToken, primaryTenantID, map[string]any{
		"source_code":  "epinxing-cloud",
		"pattern":      "fee.arrears.*",
		"min_severity": "warning",
		"action_mode":  "agent_triage",
		"window_sec":   90,
	})
	if wRuleCreate.Code != http.StatusOK {
		t.Fatalf("create event rule failed: %d %s", wRuleCreate.Code, wRuleCreate.Body.String())
	}
	ruleID := ruleCreateResp["data"].(map[string]any)["id"].(string)

	wRuleDel, _ := doJSON(http.MethodDelete, "/api/v1/admin/events/rules/"+ruleID, adminToken, primaryTenantID, nil)
	if wRuleDel.Code != http.StatusOK {
		t.Fatalf("delete event rule failed: %d %s", wRuleDel.Code, wRuleDel.Body.String())
	}

	wDevCreate, devCreateResp := doJSON(http.MethodPost, "/api/v1/admin/connectors/devices", adminToken, primaryTenantID, map[string]any{
		"name":            "招投标核算工作站-01",
		"owner":           "13912345678",
		"fingerprint":     "fp_win11_p0_smoke_01",
		"authorized_dirs": []string{`D:\城投招投标\2026`},
	})
	if wDevCreate.Code != http.StatusOK {
		t.Fatalf("register desktop device failed: %d %s", wDevCreate.Code, wDevCreate.Body.String())
	}
	devID := devCreateResp["data"].(map[string]any)["id"].(string)

	wDevStatus, _ := doJSON(http.MethodPatch, "/api/v1/admin/connectors/devices/"+devID+"/status", adminToken, primaryTenantID, map[string]any{
		"status": "paused",
	})
	if wDevStatus.Code != http.StatusOK {
		t.Fatalf("toggle desktop device status failed: %d %s", wDevStatus.Code, wDevStatus.Body.String())
	}

	wDevDel, _ := doJSON(http.MethodDelete, "/api/v1/admin/connectors/devices/"+devID, adminToken, primaryTenantID, nil)
	if wDevDel.Code != http.StatusOK {
		t.Fatalf("delete desktop device failed: %d %s", wDevDel.Code, wDevDel.Body.String())
	}

	wAuditOps, auditOpsResp := doJSON(http.MethodGet, "/api/v1/admin/audit/operations", adminToken, primaryTenantID, nil)
	wAuditTools, _ := doJSON(http.MethodGet, "/api/v1/admin/audit/tools", adminToken, primaryTenantID, nil)
	wAuditTickets, _ := doJSON(http.MethodGet, "/api/v1/admin/audit/tickets", adminToken, primaryTenantID, nil)
	if wAuditOps.Code != http.StatusOK || wAuditTools.Code != http.StatusOK || wAuditTickets.Code != http.StatusOK {
		t.Fatalf("audit endpoints failed: ops=%d tools=%d tickets=%d", wAuditOps.Code, wAuditTools.Code, wAuditTickets.Code)
	}
	if totalOps, _ := auditOpsResp["data"].(map[string]any)["total"].(float64); totalOps < 5 {
		t.Fatalf("expected sys_operation_logs total >= 5 from admin mutations, got %v (%s)", totalOps, wAuditOps.Body.String())
	}

	// Clean up user, role, post, org, and empty tenant2
	if w, _ := doJSON(http.MethodDelete, "/api/v1/admin/users/"+newUserID, adminToken, primaryTenantID, nil); w.Code != http.StatusOK {
		t.Fatalf("delete user failed: %d %s", w.Code, w.Body.String())
	}
	if w, _ := doJSON(http.MethodDelete, "/api/v1/admin/roles/"+roleID, adminToken, primaryTenantID, nil); w.Code != http.StatusOK {
		t.Fatalf("delete role failed: %d %s", w.Code, w.Body.String())
	}
	if w, _ := doJSON(http.MethodDelete, "/api/v1/admin/posts/"+postID, adminToken, primaryTenantID, nil); w.Code != http.StatusOK {
		t.Fatalf("delete post failed: %d %s", w.Code, w.Body.String())
	}
	if w, _ := doJSON(http.MethodDelete, "/api/v1/admin/org-units/"+orgID, adminToken, primaryTenantID, nil); w.Code != http.StatusOK {
		t.Fatalf("delete org failed: %d %s", w.Code, w.Body.String())
	}
	if w, _ := doJSON(http.MethodDelete, "/api/v1/platform/tenants/"+secondTenantID, adminToken, "", nil); w.Code != http.StatusOK {
		t.Fatalf("delete empty second tenant failed: %d %s", w.Code, w.Body.String())
	}
}
