-- +goose Up
ALTER TABLE personal_resume_versions ADD COLUMN photo_file_id UUID REFERENCES upload_files(id) ON DELETE SET NULL;

-- +goose Down
ALTER TABLE personal_resume_versions DROP COLUMN photo_file_id;
