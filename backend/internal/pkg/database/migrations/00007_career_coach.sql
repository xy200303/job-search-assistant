-- +goose Up

CREATE TABLE career_coach_runs (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resume_id       UUID NOT NULL REFERENCES career_resumes(id) ON DELETE CASCADE,
    task            VARCHAR(16) NOT NULL,
    resume_version  INT NOT NULL DEFAULT 1,
    model_code      VARCHAR(128) NOT NULL DEFAULT '',
    skill_version   VARCHAR(32) NOT NULL DEFAULT '',
    output_json     TEXT NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_career_coach_runs_owner
    ON career_coach_runs(tenant_id, user_id, created_at DESC);
