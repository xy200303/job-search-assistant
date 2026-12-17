-- +goose Up
CREATE TABLE personal_resume_versions (
    resume_id UUID NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(120) NOT NULL,
    content JSONB NOT NULL CHECK (jsonb_typeof(content) = 'object'),
    original_file_id UUID REFERENCES upload_files(id) ON DELETE SET NULL,
    original_name TEXT NOT NULL DEFAULT '',
    draft BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY(resume_id, revision)
);
CREATE INDEX personal_resume_owner ON personal_resume_versions(tenant_id,user_id,resume_id,revision DESC);
UPDATE mcp_servers SET tools_count=6 WHERE code='builtin-career' AND is_builtin;

-- +goose Down
UPDATE mcp_servers SET tools_count=4 WHERE code='builtin-career' AND is_builtin;
DROP TABLE personal_resume_versions;
