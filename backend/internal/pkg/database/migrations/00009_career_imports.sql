-- +goose Up

CREATE TABLE career_import_jobs (
    id               UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    input_file_name  VARCHAR(256) NOT NULL,
    input_path       VARCHAR(1024) NOT NULL,
    version          VARCHAR(128) NOT NULL,
    status           VARCHAR(16) NOT NULL DEFAULT 'pending',
    error_message    TEXT NOT NULL DEFAULT '',
    log_text         TEXT NOT NULL DEFAULT '',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at       TIMESTAMPTZ,
    finished_at      TIMESTAMPTZ
);

CREATE INDEX idx_career_import_jobs_tenant
    ON career_import_jobs(tenant_id, created_at DESC);

CREATE UNIQUE INDEX uq_career_import_jobs_active
    ON career_import_jobs(tenant_id)
    WHERE status IN ('pending', 'running');
