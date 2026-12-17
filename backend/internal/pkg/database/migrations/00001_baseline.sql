-- +goose Up

-- 1. 租户与组织权限域
CREATE TABLE tenants (
    id                            UUID PRIMARY KEY,
    parent_tenant_id              UUID REFERENCES tenants(id),
    code                          VARCHAR(64) NOT NULL UNIQUE,
    name                          VARCHAR(128) NOT NULL,
    status                        VARCHAR(16) NOT NULL DEFAULT 'active',
    plan_code                     VARCHAR(32) NOT NULL DEFAULT 'standard',
    daily_automation_points_limit NUMERIC(20, 6) NOT NULL DEFAULT 500.000000,
    created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE org_units (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    parent_id       UUID REFERENCES org_units(id),
    code            VARCHAR(64) NOT NULL,
    external_code   VARCHAR(128),
    name            VARCHAR(128) NOT NULL,
    unit_type       VARCHAR(24) NOT NULL,
    sort_order      INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);
CREATE INDEX idx_org_units_tenant ON org_units(tenant_id, parent_id);

CREATE TABLE sys_posts (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    code                    VARCHAR(64) NOT NULL,
    name                    VARCHAR(64) NOT NULL,
    default_role_ids        UUID[] NOT NULL DEFAULT '{}',
    default_monthly_points  NUMERIC(20, 6),
    sort_order              INT NOT NULL DEFAULT 0,
    status                  VARCHAR(16) NOT NULL DEFAULT 'enabled',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE users (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    phone           VARCHAR(32) NOT NULL,
    name            VARCHAR(64) NOT NULL,
    password_hash   TEXT NOT NULL,
    primary_org_id  UUID REFERENCES org_units(id),
    org_unit_ids    UUID[] NOT NULL DEFAULT '{}',
    post_id         UUID REFERENCES sys_posts(id),
    locale          VARCHAR(16) NOT NULL DEFAULT 'zh-CN',
    status          VARCHAR(16) NOT NULL DEFAULT 'active',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, phone)
);

CREATE TABLE sys_roles (
    id              UUID PRIMARY KEY,
    tenant_id       UUID REFERENCES tenants(id),
    code            VARCHAR(64) NOT NULL,
    name            VARCHAR(64) NOT NULL,
    data_scope      VARCHAR(24) NOT NULL DEFAULT 'self',
    level_rank      INT NOT NULL DEFAULT 10,
    is_builtin      BOOLEAN NOT NULL DEFAULT FALSE,
    status          VARCHAR(16) NOT NULL DEFAULT 'enabled',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_roles (
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id         UUID NOT NULL REFERENCES sys_roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE sys_role_perms (
    role_id         UUID NOT NULL REFERENCES sys_roles(id) ON DELETE CASCADE,
    perm_code       VARCHAR(128) NOT NULL,
    PRIMARY KEY (role_id, perm_code)
);

CREATE TABLE role_ai_policies (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role_id         UUID NOT NULL REFERENCES sys_roles(id) ON DELETE CASCADE,
    resource_type   VARCHAR(24) NOT NULL,
    resource_id     UUID NOT NULL,
    access_mode     VARCHAR(24) NOT NULL DEFAULT 'read_only',
    allowed_tools   TEXT[] NOT NULL DEFAULT '{}',
    UNIQUE (role_id, resource_type, resource_id)
);

CREATE TABLE user_external_identities (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    connector_code      VARCHAR(64) NOT NULL,
    external_account_id VARCHAR(128) NOT NULL,
    UNIQUE (tenant_id, user_id, connector_code)
);

-- 2. AI 接入点、租户模型授权、高精度算力积分钱包与防打穿计费域
CREATE TABLE ai_endpoints (
    id                      UUID PRIMARY KEY,
    owner_tenant_id         UUID REFERENCES tenants(id),
    code                    VARCHAR(64) NOT NULL,
    name                    VARCHAR(128) NOT NULL,
    task_kind               VARCHAR(32) NOT NULL CHECK (task_kind IN ('llm_chat','speech_realtime','http_algorithm','builtin')),
    protocol                VARCHAR(32) NOT NULL,
    config_json             JSONB NOT NULL DEFAULT '{}',
    credential_ciphertext   BYTEA NOT NULL,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_models (
    id                      UUID PRIMARY KEY,
    endpoint_id             UUID NOT NULL REFERENCES ai_endpoints(id),
    model_code              VARCHAR(128) NOT NULL,
    display_name            VARCHAR(128) NOT NULL,
    tier                    VARCHAR(24) NOT NULL,
    billing_unit            VARCHAR(24) NOT NULL DEFAULT 'per_1m_tokens',
    capabilities            TEXT[] NOT NULL DEFAULT '{}',
    max_output_tokens_cap   INT NOT NULL DEFAULT 8192,
    cost_input_yuan         NUMERIC(20, 6) NOT NULL DEFAULT 0,
    cost_output_yuan        NUMERIC(20, 6) NOT NULL DEFAULT 0,
    cost_cached_yuan        NUMERIC(20, 6) NOT NULL DEFAULT 0,
    sale_input_pts          NUMERIC(20, 6) NOT NULL DEFAULT 0,
    sale_output_pts         NUMERIC(20, 6) NOT NULL DEFAULT 0,
    sale_cached_pts         NUMERIC(20, 6) NOT NULL DEFAULT 0,
    cost_unit_yuan          NUMERIC(20, 6) NOT NULL DEFAULT 0,
    sale_unit_pts           NUMERIC(20, 6) NOT NULL DEFAULT 0,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE tenant_model_bindings (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    model_id                UUID NOT NULL REFERENCES ai_models(id),
    is_default              BOOLEAN NOT NULL DEFAULT FALSE,
    custom_input_pts        NUMERIC(20, 6),
    custom_output_pts       NUMERIC(20, 6),
    custom_cached_pts       NUMERIC(20, 6),
    rpm_limit               INT NOT NULL DEFAULT 60,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (tenant_id, model_id)
);

CREATE TABLE tenant_wallets (
    tenant_id               UUID PRIMARY KEY REFERENCES tenants(id),
    balance_points          NUMERIC(20, 6) NOT NULL DEFAULT 0,
    frozen_points           NUMERIC(20, 6) NOT NULL DEFAULT 0,
    credit_limit_points     NUMERIC(20, 6) NOT NULL DEFAULT 0,
    alert_threshold_points  NUMERIC(20, 6) NOT NULL DEFAULT 2000,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE wallet_grants (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    initial_points          NUMERIC(20, 6) NOT NULL,
    remaining_points        NUMERIC(20, 6) NOT NULL,
    expires_at              TIMESTAMPTZ NOT NULL,
    remark                  TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_grants_active ON wallet_grants(tenant_id, expires_at) WHERE remaining_points > 0;

CREATE TABLE wallet_holds (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL,
    user_id                 UUID,
    model_id                UUID NOT NULL,
    reserved_points         NUMERIC(20, 6) NOT NULL,
    settled_points          NUMERIC(20, 6) NOT NULL DEFAULT 0,
    status                  VARCHAR(16) NOT NULL DEFAULT 'held',
    expires_at              TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    settled_at              TIMESTAMPTZ
);
CREATE INDEX idx_holds_expire ON wallet_holds(expires_at) WHERE status = 'held';

CREATE TABLE quota_policies (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    scope_type              VARCHAR(16) NOT NULL,
    scope_id                UUID NOT NULL,
    monthly_points_limit    NUMERIC(20, 6) NOT NULL,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, scope_type, scope_id)
);

CREATE TABLE wallet_ledger (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    change_type             VARCHAR(24) NOT NULL,
    amount_points           NUMERIC(20, 6) NOT NULL,
    balance_after_points    NUMERIC(20, 6) NOT NULL,
    operator_id             UUID,
    remark                  TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE llm_usage_logs (
    id                      UUID NOT NULL,
    tenant_id               UUID NOT NULL,
    user_id                 UUID,
    session_id              UUID,
    hold_id                 UUID,
    is_byok                 BOOLEAN NOT NULL DEFAULT FALSE,
    client_kind             VARCHAR(16) NOT NULL,
    model_code              VARCHAR(128) NOT NULL,
    prompt_tokens           INT NOT NULL DEFAULT 0,
    completion_tokens       INT NOT NULL DEFAULT 0,
    cached_tokens           INT NOT NULL DEFAULT 0,
    is_estimated            BOOLEAN NOT NULL DEFAULT FALSE,
    cost_yuan               NUMERIC(20, 6) NOT NULL DEFAULT 0,
    sale_points             NUMERIC(20, 6) NOT NULL DEFAULT 0,
    latency_ms              INT NOT NULL DEFAULT 0,
    status                  VARCHAR(16) NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

-- 3. 外部 MCP 注册与桌面反向设备域
CREATE TABLE mcp_servers (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    code                    VARCHAR(64) NOT NULL,
    name                    VARCHAR(128) NOT NULL,
    endpoint_url            TEXT NOT NULL,
    transport               VARCHAR(24) NOT NULL DEFAULT 'streamable_http',
    auth_ciphertext         BYTEA,
    allowed_roles           TEXT[] NOT NULL DEFAULT '{}',
    tool_whitelist          TEXT[] NOT NULL DEFAULT '{}',
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE desktop_devices (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    owner_user_id           UUID NOT NULL REFERENCES users(id),
    name                    VARCHAR(128) NOT NULL,
    machine_fingerprint     VARCHAR(128) NOT NULL,
    online_status           VARCHAR(16) NOT NULL DEFAULT 'offline',
    registered_tools_json   JSONB NOT NULL DEFAULT '[]',
    authorized_dirs_json    JSONB NOT NULL DEFAULT '[]',
    last_heartbeat_at       TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, machine_fingerprint)
);

-- 4. 项目、统一会话与写操作确认域
CREATE TABLE projects (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    user_id                 UUID NOT NULL REFERENCES users(id),
    name                    VARCHAR(128) NOT NULL,
    description             TEXT,
    bound_mcp_codes         TEXT[] NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_projects_user ON projects(tenant_id, user_id, updated_at DESC);

CREATE TABLE agent_sessions (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    user_id                 UUID NOT NULL REFERENCES users(id),
    project_id              UUID REFERENCES projects(id) ON DELETE SET NULL,
    title                   VARCHAR(256) NOT NULL DEFAULT '新对话',
    pinned                  BOOLEAN NOT NULL DEFAULT FALSE,
    source_kind             VARCHAR(24) NOT NULL DEFAULT 'chat',
    source_ref_id           UUID,
    last_message_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_sessions_user ON agent_sessions(tenant_id, user_id, pinned DESC, last_message_at DESC);

CREATE TABLE agent_messages (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL,
    session_id              UUID NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
    seq                     INT NOT NULL,
    role                    VARCHAR(16) NOT NULL,
    status                  VARCHAR(16) NOT NULL DEFAULT 'completed',
    items_json              JSONB NOT NULL DEFAULT '[]',
    usage_json              JSONB,
    incomplete_reason       VARCHAR(32),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (session_id, seq)
);

CREATE TABLE confirm_tickets (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL,
    session_id              UUID NOT NULL,
    user_id                 UUID NOT NULL,
    target_kind             VARCHAR(24) NOT NULL,
    target_name             VARCHAR(128) NOT NULL,
    tool_name               VARCHAR(128) NOT NULL,
    args_json               JSONB NOT NULL,
    summary_text            TEXT NOT NULL,
    risk_level              VARCHAR(16) NOT NULL DEFAULT 'medium',
    status                  VARCHAR(16) NOT NULL DEFAULT 'pending',
    decided_by              UUID,
    decided_at              TIMESTAMPTZ,
    expires_at              TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. 主动事件网关域
CREATE TABLE event_sources (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    code                    VARCHAR(64) NOT NULL,
    name                    VARCHAR(128) NOT NULL,
    hmac_secret_ciphertext  BYTEA NOT NULL,
    bound_mcp_codes         TEXT[] NOT NULL DEFAULT '{}',
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE event_rules (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    source_code             VARCHAR(64) NOT NULL,
    event_type_pattern      VARCHAR(128) NOT NULL,
    min_severity            VARCHAR(16) NOT NULL DEFAULT 'info',
    action_mode             VARCHAR(24) NOT NULL,
    coalesce_window_sec     INT NOT NULL DEFAULT 60,
    target_roles            TEXT[] NOT NULL DEFAULT '{}',
    skill_code              VARCHAR(64),
    quiet_hours_defer       BOOLEAN NOT NULL DEFAULT TRUE,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE event_logs (
    id                      UUID NOT NULL,
    tenant_id               UUID NOT NULL,
    source_code             VARCHAR(64) NOT NULL,
    idempotency_key         VARCHAR(256) NOT NULL,
    event_type              VARCHAR(128) NOT NULL,
    severity                VARCHAR(16) NOT NULL,
    subject_json            JSONB NOT NULL DEFAULT '{}',
    summary                 TEXT NOT NULL,
    payload_json            JSONB NOT NULL DEFAULT '{}',
    status                  VARCHAR(24) NOT NULL DEFAULT 'received',
    triage_session_id       UUID,
    occurred_at             TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
CREATE UNIQUE INDEX uq_event_dedup ON event_logs(tenant_id, source_code, idempotency_key, created_at);

-- 6. 助理微信通道、定时任务与卷宗库域
CREATE TABLE assistant_channels (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    user_id                 UUID REFERENCES users(id),
    channel_type            VARCHAR(24) NOT NULL,
    external_id             VARCHAR(128) NOT NULL,
    config_ciphertext       BYTEA NOT NULL,
    push_events_enabled     BOOLEAN NOT NULL DEFAULT TRUE,
    status                  VARCHAR(16) NOT NULL DEFAULT 'connected',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE scheduled_tasks (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    user_id                 UUID NOT NULL REFERENCES users(id),
    project_id              UUID,
    name                    VARCHAR(128) NOT NULL,
    cron_expr               VARCHAR(64) NOT NULL,
    timezone                VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
    prompt                  TEXT NOT NULL,
    bound_mcp_codes         TEXT[] NOT NULL DEFAULT '{}',
    deliver_to_wechat       BOOLEAN NOT NULL DEFAULT FALSE,
    save_to_dossier         BOOLEAN NOT NULL DEFAULT TRUE,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at             TIMESTAMPTZ,
    next_run_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE scheduled_task_runs (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL,
    task_id                 UUID NOT NULL REFERENCES scheduled_tasks(id) ON DELETE CASCADE,
    session_id              UUID,
    status                  VARCHAR(24) NOT NULL,
    delivered_wechat        BOOLEAN NOT NULL DEFAULT FALSE,
    dossier_file_ids        UUID[] NOT NULL DEFAULT '{}',
    error_message           TEXT,
    started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at             TIMESTAMPTZ
);
CREATE INDEX idx_sched_runs_task ON scheduled_task_runs(tenant_id, task_id, started_at DESC);

CREATE TABLE dossier_files (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id),
    user_id                 UUID NOT NULL REFERENCES users(id),
    project_id              UUID REFERENCES projects(id) ON DELETE SET NULL,
    session_id              UUID,
    source_kind             VARCHAR(24) NOT NULL,
    file_name               VARCHAR(256) NOT NULL,
    file_ext                VARCHAR(16) NOT NULL,
    mime_type               VARCHAR(128) NOT NULL,
    size_bytes              BIGINT NOT NULL,
    storage_driver          VARCHAR(16) NOT NULL,
    storage_key             TEXT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_dossier_tenant_user ON dossier_files(tenant_id, user_id, created_at DESC);

-- 7. 平台全局配置、字典与全量审计域
CREATE TABLE sys_configs (
    key                     VARCHAR(128) PRIMARY KEY,
    value_text              TEXT NOT NULL,
    value_type              VARCHAR(16) NOT NULL DEFAULT 'string',
    description             TEXT,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO sys_configs (key, value_text, value_type, description) VALUES
    ('client.desktop.min_version', '0.1.0', 'string', 'Desktop 最低强制升级版本'),
    ('client.app.min_version', '0.1.0', 'string', 'App 最低强制升级版本'),
    ('billing.hold_ttl_seconds', '300', 'int', '流式对话积分预冻结最大存活秒数')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE sys_dict_types (
    code                    VARCHAR(64) PRIMARY KEY,
    name                    VARCHAR(128) NOT NULL,
    status                  VARCHAR(16) NOT NULL DEFAULT 'enabled'
);

CREATE TABLE sys_dict_data (
    id                      UUID PRIMARY KEY,
    type_code               VARCHAR(64) NOT NULL REFERENCES sys_dict_types(code) ON DELETE CASCADE,
    label                   VARCHAR(128) NOT NULL,
    value                   VARCHAR(128) NOT NULL,
    sort_order              INT NOT NULL DEFAULT 0,
    status                  VARCHAR(16) NOT NULL DEFAULT 'enabled',
    UNIQUE (type_code, value)
);

CREATE TABLE sys_operation_logs (
    id                      UUID NOT NULL,
    tenant_id               UUID,
    operator_id             UUID NOT NULL,
    module                  VARCHAR(64) NOT NULL,
    action                  VARCHAR(128) NOT NULL,
    target_id               VARCHAR(128),
    request_ip              VARCHAR(64),
    status_code             INT NOT NULL,
    detail_json             JSONB NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE tool_audit_logs (
    id                      UUID NOT NULL,
    tenant_id               UUID NOT NULL,
    user_id                 UUID,
    session_id              UUID,
    target_kind             VARCHAR(24) NOT NULL,
    target_name             VARCHAR(128) NOT NULL,
    tool_name               VARCHAR(128) NOT NULL,
    is_write                BOOLEAN NOT NULL DEFAULT FALSE,
    confirm_ticket_id       UUID,
    args_summary            TEXT,
    result_summary          TEXT,
    duration_ms             INT NOT NULL DEFAULT 0,
    ok                      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
