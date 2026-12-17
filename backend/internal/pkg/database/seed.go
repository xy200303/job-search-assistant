package database

import (
	"context"
	"encoding/json"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/opregistry"
	"golang.org/x/crypto/bcrypt"
)

// Fixed deterministic UUIDs for essential system bootstrap entities (zero fake demo business data).
const (
	SeedTenantPrimaryID = "0193a800-0000-7000-8000-000000000001"

	SeedRoleSuperAdminID     = "0193a800-0001-7000-8000-000000000001"
	SeedRoleTenantAdminID    = "0193a800-0001-7000-8000-000000000002"
	SeedRoleProjectManagerID = "0193a800-0001-7000-8000-000000000003"
	SeedRoleFinanceAuditorID = "0193a800-0001-7000-8000-000000000004"
	SeedRoleStudentID        = "0193a800-0001-7000-8000-000000000005"

	SeedOrgRootID        = "0193a800-0002-7000-8000-000000000001"
	SeedUserSuperAdminID = "0193a800-0004-7000-8000-000000000001"

	SeedEnvEndpointID = "0193a800-0005-7000-8000-000000000001"
	SeedEnvModelID    = "0193a800-0006-7000-8000-000000000001"
)

// SeedBaseline idempotently initializes ONLY essential system bootstrap entities:
// default tenant, builtin RBAC roles/permissions, root org, initial admin account, standard dicts,
// and optional env-configured real upstream LLM. Zero demo/mock business records are seeded.
func SeedBaseline(ctx context.Context, store *Store, cfg *config.Config) error {
	db := store.DB.WithContext(ctx)

	primaryCode := cfg.DefaultTenantCode
	if strings.TrimSpace(primaryCode) == "" {
		primaryCode = "default"
	}

	// 1. Default Primary Tenant
	if err := db.Exec(`
		INSERT INTO tenants (id, code, name, status, plan_code, daily_automation_points_limit)
		VALUES ($1, $2, '默认企业工作空间', 'active', 'enterprise', 500.000000)
		ON CONFLICT (id) DO NOTHING
	`, SeedTenantPrimaryID, primaryCode).Error; err != nil {
		return err
	}

	// 2. Builtin RBAC Roles & Role Permissions
	if err := db.Exec(`
		INSERT INTO sys_roles (id, tenant_id, code, name, data_scope, level_rank, is_builtin, status)
		VALUES
			($1, NULL, 'super_admin', '平台超级管理员', 'all', 1, TRUE, 'enabled'),
			($2, $5, 'tenant_admin', '企业管理员', 'all', 2, TRUE, 'enabled'),
			($3, $5, 'project_manager', '物业项目经理', 'org_and_sub', 5, TRUE, 'enabled'),
			($4, $5, 'finance_auditor', '财务精算专员', 'org_only', 6, TRUE, 'enabled'),
			($6, $5, 'student', '学生', 'self', 10, TRUE, 'enabled')
		ON CONFLICT (id) DO NOTHING
	`, SeedRoleSuperAdminID, SeedRoleTenantAdminID, SeedRoleProjectManagerID, SeedRoleFinanceAuditorID, SeedTenantPrimaryID, SeedRoleStudentID).Error; err != nil {
		return err
	}

	allOps := opregistry.Default.List()
	for _, op := range allOps {
		_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedRoleSuperAdminID, op.PermCode)
		if op.Scope != "platform_admin" {
			_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedRoleTenantAdminID, op.PermCode)
		}
		if op.Scope == "workspace" {
			_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedRoleProjectManagerID, op.PermCode)
			_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedRoleFinanceAuditorID, op.PermCode)
		}
		if op.Scope == "student" {
			_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedRoleStudentID, op.PermCode)
		}
	}
	_ = db.Exec(`INSERT INTO sys_role_perms (role_id, perm_code) VALUES ($1, 'tenant.billing.read') ON CONFLICT DO NOTHING`, SeedRoleFinanceAuditorID)

	// 3. Root Organization Node
	if err := db.Exec(`
		INSERT INTO org_units (id, tenant_id, parent_id, code, name, unit_type, sort_order)
		VALUES ($1, $2, NULL, 'HQ', '集团总部', 'group', 1)
		ON CONFLICT (id) DO NOTHING
	`, SeedOrgRootID, SeedTenantPrimaryID).Error; err != nil {
		return err
	}

	// 4. Initial System Administrator Account
	pwdHash, err := bcrypt.GenerateFromPassword([]byte(cfg.AdminPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	if err := db.Exec(`
		INSERT INTO users (id, tenant_id, phone, name, password_hash, primary_org_id, org_unit_ids, post_id, locale, status)
		VALUES ($1, $2, $3, $4, $5, $6, ARRAY[$6::uuid], NULL, 'zh-CN', 'active')
		ON CONFLICT (phone) DO NOTHING
	`, SeedUserSuperAdminID, SeedTenantPrimaryID, cfg.AdminPhone, cfg.AdminName, string(pwdHash), SeedOrgRootID).Error; err != nil {
		return err
	}
	_ = db.Exec(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedUserSuperAdminID, SeedRoleSuperAdminID)
	_ = db.Exec(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, SeedUserSuperAdminID, SeedRoleTenantAdminID)

	// 5. Initial Wallet (with ¥1,000.00 bootstrap credit so hosted models can be tested immediately)
	if err := db.Exec(`
		INSERT INTO tenant_wallets (tenant_id, balance_points, frozen_points, credit_limit_points, alert_threshold_points)
		VALUES ($1, 1000.000000, 0.000000, 0.000000, 100.000000)
		ON CONFLICT (tenant_id) DO NOTHING
	`, SeedTenantPrimaryID).Error; err != nil {
		return err
	}
	_ = db.Exec(`
		INSERT INTO wallet_ledger (id, tenant_id, change_type, amount_points, balance_after_points, operator_id, remark)
		VALUES ('0193a800-0009-7000-8000-000000000001', $1, 'grant', 1000.000000, 1000.000000, $2, '系统初始化算力金')
		ON CONFLICT (id) DO NOTHING
	`, SeedTenantPrimaryID, SeedUserSuperAdminID)

	// 6. Optional Env-Configured Real Upstream LLM (ONLY created if UPSTREAM_LLM_API_KEY is actually provided)
	if strings.TrimSpace(cfg.UpstreamLLM.APIKey) != "" && strings.HasPrefix(cfg.UpstreamLLM.BaseURL, "http") {
		encKey, encErr := crypto.EncryptAESGCM(cfg.CryptoMasterKey, []byte(cfg.UpstreamLLM.APIKey))
		if encErr == nil {
			epCfg, _ := json.Marshal(map[string]any{"base_url": cfg.UpstreamLLM.BaseURL})
			modelCode := strings.TrimSpace(cfg.UpstreamLLM.Model)
			if modelCode == "" {
				modelCode = "deepseek-chat"
			}
			_ = db.Exec(`
				INSERT INTO ai_endpoints (id, owner_tenant_id, code, name, task_kind, protocol, config_json, credential_ciphertext, enabled)
				VALUES ($1, NULL, 'env-upstream', '环境变量默认模型接入点', 'llm_chat', 'openai_chat', $2, $3, TRUE)
				ON CONFLICT (id) DO UPDATE SET config_json = EXCLUDED.config_json, credential_ciphertext = EXCLUDED.credential_ciphertext
			`, SeedEnvEndpointID, string(epCfg), encKey)
			_ = db.Exec(`
				INSERT INTO ai_models (id, endpoint_id, model_code, display_name, tier, capabilities, max_output_tokens_cap, cost_input_yuan, cost_output_yuan, sale_input_pts, sale_output_pts, enabled)
				VALUES ($1, $2, $3, $3, 'standard', ARRAY['tool_call','structured_output'], 8192, 1.000000, 2.000000, 2.000000, 4.000000, TRUE)
				ON CONFLICT (id) DO NOTHING
			`, SeedEnvModelID, SeedEnvEndpointID, modelCode)
			_ = db.Exec(`
				INSERT INTO tenant_model_bindings (id, tenant_id, model_id, is_default, rpm_limit, enabled)
				VALUES ('0193a800-000b-7000-8000-000000000001', $1, $2, TRUE, 120, TRUE)
				ON CONFLICT (tenant_id, model_id) DO NOTHING
			`, SeedTenantPrimaryID, SeedEnvModelID)
		}
	}

	// 7. Builtin Stateless Property Financial Engine Connector ONLY
	_ = db.Exec(`
		INSERT INTO mcp_servers (id, tenant_id, code, name, endpoint_url, transport, auth_ciphertext, source_type, target_system_url, user_auth_mode, auth_scopes_json, has_mcp, has_event_stream, event_action_mode, event_window_sec, tools_count, avg_latency_ms, is_builtin, enabled)
		VALUES ('0193a800-0010-7000-8000-000000000003', $1, 'builtin-propcalc', '物业招投标与保本费精算引擎', 'builtin://internal/module/propcalc', 'Cloud Built-in', NULL, 'builtin', 'builtin://propcalc', 'none', '[]', TRUE, FALSE, 'notify_only', 60, 6, 18, TRUE, TRUE)
		ON CONFLICT (tenant_id, code) DO NOTHING
	`, SeedTenantPrimaryID)

	// 8. Standard System Configs & Dictionaries
	_ = db.Exec(`
		INSERT INTO sys_configs (key, config_group, value_text, value_type, allow_override, description) VALUES
			('auth.register_enabled', 'security', 'true', 'bool', TRUE, '是否允许新用户自助注册账号'),
			('auth.register_allow_create_tenant', 'security', 'false', 'bool', FALSE, '自助注册时是否允许创建独立企业空间（SaaS模式）'),
			('auth.sms_login_enabled', 'security', 'false', 'bool', TRUE, '是否允许员工使用腾讯云短信验证码登录'),
			('auth.wechat_login_enabled', 'security', 'true', 'bool', TRUE, '是否开启微信扫码登录入口（底层 AppID/AppSecret 由环境变量注入）')
		ON CONFLICT (key) DO NOTHING
	`)
	_ = db.Exec(`
		INSERT INTO sys_dict_types (code, name, status) VALUES
			('event_severity', '主动事件严重级别', 'enabled'),
			('project_format', '物业业态分类', 'enabled')
		ON CONFLICT (code) DO NOTHING
	`)
	_ = db.Exec(`
		INSERT INTO sys_dict_data (id, type_code, label, value, sort_order, status, tag_color) VALUES
			('0193a800-000c-7000-8000-000000000001', 'event_severity', '紧急告警', 'critical', 1, 'enabled', 'error'),
			('0193a800-000c-7000-8000-000000000002', 'event_severity', '重要预警', 'warning', 2, 'enabled', 'warning'),
			('0193a800-000c-7000-8000-000000000003', 'project_format', '高层住宅', 'residential', 1, 'enabled', 'processing'),
			('0193a800-000c-7000-8000-000000000004', 'project_format', '商业写字楼', 'commercial', 2, 'enabled', 'cyan')
		ON CONFLICT (type_code, value) DO NOTHING
	`)

	return nil
}
