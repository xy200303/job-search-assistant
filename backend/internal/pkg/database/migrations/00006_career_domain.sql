-- +goose Up

CREATE TABLE career_profiles (
    id                    UUID PRIMARY KEY,
    tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    education             VARCHAR(32) NOT NULL DEFAULT '',
    school                VARCHAR(256) NOT NULL DEFAULT '',
    major                 VARCHAR(128) NOT NULL DEFAULT '',
    graduation_year       VARCHAR(16) NOT NULL DEFAULT '',
    target_job_types      TEXT NOT NULL DEFAULT '[]',
    preferred_cities      TEXT NOT NULL DEFAULT '[]',
    target_occupation_id  VARCHAR(64) NOT NULL DEFAULT '',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, user_id)
);

CREATE TABLE career_resumes (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_id            UUID REFERENCES upload_files(id) ON DELETE SET NULL,
    version_no         INT NOT NULL DEFAULT 1,
    parent_resume_id   UUID REFERENCES career_resumes(id) ON DELETE SET NULL,
    source_kind        VARCHAR(16) NOT NULL DEFAULT 'upload',
    file_name          VARCHAR(256) NOT NULL DEFAULT '',
    status             VARCHAR(16) NOT NULL DEFAULT 'parsed',
    parsed_text        TEXT NOT NULL DEFAULT '',
    structured_json    TEXT NOT NULL DEFAULT '{}',
    skills_json        TEXT NOT NULL DEFAULT '[]',
    warnings_json      TEXT NOT NULL DEFAULT '[]',
    is_current         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, version_no)
);

CREATE INDEX idx_career_resumes_owner
    ON career_resumes(tenant_id, user_id, created_at DESC);

CREATE UNIQUE INDEX uq_career_resumes_current
    ON career_resumes(user_id)
    WHERE is_current;

CREATE TABLE career_assessments (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    instrument_version  VARCHAR(32) NOT NULL,
    answers_json        TEXT NOT NULL DEFAULT '[]',
    scores_json         TEXT NOT NULL DEFAULT '{}',
    holland_code        VARCHAR(8) NOT NULL DEFAULT '',
    completed_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_career_assessments_owner
    ON career_assessments(tenant_id, user_id, created_at DESC);

CREATE TABLE career_recommendation_runs (
    id                    UUID PRIMARY KEY,
    tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resume_id             UUID REFERENCES career_resumes(id) ON DELETE SET NULL,
    assessment_id         UUID REFERENCES career_assessments(id) ON DELETE SET NULL,
    network_version       VARCHAR(128) NOT NULL DEFAULT '',
    score_config_version  VARCHAR(64) NOT NULL DEFAULT '',
    input_json            TEXT NOT NULL DEFAULT '{}',
    results_json          TEXT NOT NULL DEFAULT '{}',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_career_recommendation_owner
    ON career_recommendation_runs(tenant_id, user_id, created_at DESC);
