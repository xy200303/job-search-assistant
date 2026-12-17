-- +goose Up

-- 1. 修正数据字典唯一约束：支持平台标准项（tenant_id IS NULL）与多租户同名扩展项（tenant_id IS NOT NULL）互不冲突
ALTER TABLE sys_dict_data DROP CONSTRAINT IF EXISTS sys_dict_data_type_code_value_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sys_dict_data_platform
    ON sys_dict_data(type_code, value) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sys_dict_data_tenant
    ON sys_dict_data(tenant_id, type_code, value) WHERE tenant_id IS NOT NULL;

-- 2. 助理微信通道企业级推送策略与夜间静默免打扰延后合并队列（强制 tenant_id NOT NULL）
CREATE TABLE IF NOT EXISTS assistant_push_policies (
    tenant_id       UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    alert_push      BOOLEAN NOT NULL DEFAULT TRUE,
    report_push     BOOLEAN NOT NULL DEFAULT TRUE,
    quiet_hours     BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assistant_deferred_pushes (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    title           VARCHAR(256) NOT NULL,
    tag             VARCHAR(64) NOT NULL,
    markdown_body   TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delivered_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_assistant_deferred_pending
    ON assistant_deferred_pushes(tenant_id, created_at ASC) WHERE delivered_at IS NULL;
