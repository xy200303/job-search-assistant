-- +goose Up

ALTER TABLE career_coach_runs
    ADD COLUMN applied_resume_id UUID REFERENCES career_resumes(id) ON DELETE SET NULL,
    ADD COLUMN applied_at TIMESTAMPTZ;
