-- +goose Up
CREATE TABLE career_chats (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(80) NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    messages JSONB NOT NULL CHECK (jsonb_typeof(messages) = 'array'),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX career_chats_owner ON career_chats (tenant_id, user_id, updated_at DESC, id DESC);

-- +goose Down
DROP TABLE career_chats;
