-- +goose Up

-- 1. 升级员工手机号为全平台全局唯一（三端登录免选企业，凭手机号直接定位归属租户）
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_tenant_id_phone_key;
ALTER TABLE users ADD CONSTRAINT uq_users_phone_global UNIQUE (phone);

-- 2. 岗位管理聚焦细粒度职务标签与关联角色，移除废弃的岗位级预算列（预算统一归口 quota_policies）
ALTER TABLE sys_posts DROP COLUMN IF EXISTS default_monthly_points;

-- 3. 统一文件层表（继承《以太云》铁律：只落库 file_id 与纯 ASCII storage_key，绝不落库 URL）
CREATE TABLE upload_files (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id),
    user_id         UUID REFERENCES users(id),
    scene           VARCHAR(32) NOT NULL CHECK (scene IN ('agent_input', 'agent_output', 'dossier', 'avatar')),
    storage         VARCHAR(16) NOT NULL CHECK (storage IN ('local', 'cos', 'oss')),
    storage_key     TEXT NOT NULL,
    name            VARCHAR(256) NOT NULL,
    mime_type       VARCHAR(128) NOT NULL,
    size_bytes      BIGINT NOT NULL,
    sha256          VARCHAR(64) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_upload_files_tenant_scene ON upload_files(tenant_id, scene, created_at DESC);

-- 卷宗库关联统一文件层 file_id
ALTER TABLE dossier_files ADD COLUMN IF NOT EXISTS file_id UUID REFERENCES upload_files(id);

-- 4. 中枢老系统个人凭证保险箱（AES-256-GCM 密文托管，无状态连接器委托登录）
CREATE TABLE user_connector_credentials (
    id                      UUID PRIMARY KEY,
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    connector_code          VARCHAR(64) NOT NULL,
    auth_method             VARCHAR(24) NOT NULL CHECK (auth_method IN ('password', 'sms_otp')),
    account_mask            VARCHAR(64) NOT NULL,
    credential_ciphertext   BYTEA NOT NULL,
    session_status          VARCHAR(16) NOT NULL DEFAULT 'valid',
    bound_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, user_id, connector_code)
);

-- 5. 系统参数与数据字典支持「平台默认基线 + 租户按需覆盖（COALESCE）」
ALTER TABLE sys_configs ADD COLUMN IF NOT EXISTS config_group VARCHAR(32) NOT NULL DEFAULT 'system';
ALTER TABLE sys_configs ADD COLUMN IF NOT EXISTS allow_override BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE tenant_configs (
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    key             VARCHAR(128) NOT NULL REFERENCES sys_configs(key) ON DELETE CASCADE,
    value_text      TEXT NOT NULL,
    updated_by      UUID REFERENCES users(id),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, key)
);

INSERT INTO sys_configs (key, config_group, value_text, value_type, allow_override, description) VALUES
    ('event.default_coalesce_seconds', 'event', '60', 'int', TRUE, '主动事件防风暴默认合并时间窗（秒）'),
    ('event.quiet_hours_range', 'event', '22:00-07:30', 'string', TRUE, '夜间非紧急事件免打扰时段'),
    ('security.confirm_ticket_ttl_seconds', 'security', '300', 'int', TRUE, '写操作确认票据有效秒数'),
    ('auth.sms_login_enabled', 'security', 'true', 'bool', TRUE, '是否允许员工使用腾讯云短信验证码登录'),
    ('sandbox.runbox_exec_timeout_seconds', 'infra', '120', 'int', TRUE, 'Runbox 云端隔离沙箱单次命令最大超时秒数'),
    ('sandbox.workspace_quota_mb', 'infra', '1024', 'int', FALSE, 'Runbox 单用户沙箱工作区容量上限（MB）'),
    ('storage.max_upload_mb', 'infra', '50', 'int', FALSE, '统一文件层（COS/本地）单文件上传硬上限（MB）')
ON CONFLICT (key) DO NOTHING;
