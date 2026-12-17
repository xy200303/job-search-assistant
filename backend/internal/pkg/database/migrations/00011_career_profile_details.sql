-- +goose Up
ALTER TABLE career_profiles
    ADD COLUMN details JSONB NOT NULL DEFAULT '{}',
    ADD COLUMN photo_id UUID,
    ADD COLUMN revision BIGINT NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE career_profiles DROP COLUMN revision, DROP COLUMN photo_id, DROP COLUMN details;
