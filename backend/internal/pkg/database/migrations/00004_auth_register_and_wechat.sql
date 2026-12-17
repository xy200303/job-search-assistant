-- +goose Up

-- 1. 微信登录身份映射字段（支持微信开放平台网站扫码与小程序/公众号 UnionID 统一账号打通）
ALTER TABLE users ADD COLUMN IF NOT EXISTS wechat_open_id VARCHAR(128);
ALTER TABLE users ADD COLUMN IF NOT EXISTS wechat_union_id VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_wechat_open_id
    ON users(wechat_open_id) WHERE wechat_open_id IS NOT NULL AND wechat_open_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_wechat_union_id
    ON users(wechat_union_id) WHERE wechat_union_id IS NOT NULL AND wechat_union_id <> '';

-- 2. 平台敏感凭据密文保险箱（AES-256-GCM 加密存储微信 AppSecret 等密钥，严禁明文入 sys_configs）
CREATE TABLE IF NOT EXISTS sys_secrets (
    key                 VARCHAR(128) PRIMARY KEY,
    secret_ciphertext   BYTEA NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. 归整历史分组并注入登录注册与微信接入可配置开关
UPDATE sys_configs SET config_group = 'client' WHERE key LIKE 'client.%' AND config_group = 'system';
UPDATE sys_configs SET config_group = 'billing' WHERE key LIKE 'billing.%' AND config_group = 'system';

INSERT INTO sys_configs (key, config_group, value_text, value_type, allow_override, description) VALUES
    ('auth.register_enabled', 'security', 'true', 'bool', TRUE, '是否允许新用户自助注册账号'),
    ('auth.register_allow_create_tenant', 'security', 'true', 'bool', FALSE, '自助注册时是否允许创建独立企业空间（SaaS模式）'),
    ('auth.wechat_login_enabled', 'security', 'true', 'bool', TRUE, '是否开启微信扫码登录入口'),
    ('auth.wechat_app_id', 'security', '', 'string', TRUE, '微信开放平台网站应用 AppID（或企业微信 CorpID）'),
    ('auth.wechat_redirect_uri', 'security', '', 'string', TRUE, '微信扫码授权回调地址 Redirect URI')
ON CONFLICT (key) DO NOTHING;
