package career

import (
	"context"
	"errors"

	"gorm.io/gorm"
)

type ResumeDeleteResult struct {
	Deleted           bool `json:"deleted"`
	DeletedVersions   int  `json:"deleted_versions"`
	FileCleanupFailed int  `json:"file_cleanup_failed,omitempty"`
}

var errResumeActionNotFound = errors.New("resume not found")

// ActivateResume switches the current version while leaving all version
// snapshots, files and analysis history untouched.
func (s *Service) ActivateResume(
	ctx context.Context,
	tenantID, userID, resumeID string,
) (*ResumeDetail, error) {
	err := s.store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []struct {
			ID        string `gorm:"column:id"`
			IsCurrent bool   `gorm:"column:is_current"`
		}
		if err := tx.Raw(`
			SELECT id::text AS id, is_current
			FROM career_resumes
			WHERE tenant_id = ? AND user_id = ?
			FOR UPDATE
		`, tenantID, userID).Scan(&rows).Error; err != nil {
			return err
		}
		targetFound := false
		alreadyCurrent := false
		for _, row := range rows {
			if row.ID != resumeID {
				continue
			}
			targetFound = true
			alreadyCurrent = row.IsCurrent
			break
		}
		if !targetFound {
			return errResumeActionNotFound
		}
		if alreadyCurrent {
			return nil
		}
		if err := tx.Exec(`
			UPDATE career_resumes SET is_current = FALSE
			WHERE tenant_id = ? AND user_id = ? AND is_current = TRUE
		`, tenantID, userID).Error; err != nil {
			return err
		}
		if err := tx.Exec(`
			UPDATE career_resumes SET is_current = TRUE
			WHERE id::text = ? AND tenant_id = ? AND user_id = ?
		`, resumeID, tenantID, userID).Error; err != nil {
			return err
		}
		return nil
	})
	if errors.Is(err, errResumeActionNotFound) {
		return nil, notFound("没有找到这份简历")
	}
	if err != nil {
		return nil, internalError(err)
	}
	return s.GetResume(ctx, tenantID, userID, resumeID)
}

// DeleteResume removes all resume versions, their derived recommendation and
// coach runs, and then attempts to remove the original upload files.
func (s *Service) DeleteResume(
	ctx context.Context,
	tenantID, userID, resumeID string,
) (*ResumeDeleteResult, error) {
	fileIDs := make([]string, 0, 4)
	deletedVersions := 0
	err := s.store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []struct {
			ID     string  `gorm:"column:id"`
			FileID *string `gorm:"column:file_id"`
		}
		if err := tx.Raw(`
			SELECT id::text AS id, file_id::text AS file_id
			FROM career_resumes
			WHERE tenant_id = ? AND user_id = ?
			FOR UPDATE
		`, tenantID, userID).Scan(&rows).Error; err != nil {
			return err
		}
		targetFound := false
		uniqueFiles := map[string]struct{}{}
		for _, row := range rows {
			if row.ID == resumeID {
				targetFound = true
			}
			if row.FileID != nil && *row.FileID != "" {
				if _, ok := uniqueFiles[*row.FileID]; !ok {
					uniqueFiles[*row.FileID] = struct{}{}
					fileIDs = append(fileIDs, *row.FileID)
				}
			}
		}
		if !targetFound {
			return errResumeActionNotFound
		}
		deletedVersions = len(rows)
		if err := tx.Exec(`
			DELETE FROM career_recommendation_runs
			WHERE tenant_id = ? AND user_id = ? AND resume_id IS NOT NULL
		`, tenantID, userID).Error; err != nil {
			return err
		}
		if err := tx.Exec(`
			DELETE FROM career_resumes WHERE tenant_id = ? AND user_id = ?
		`, tenantID, userID).Error; err != nil {
			return err
		}
		return nil
	})
	if errors.Is(err, errResumeActionNotFound) {
		return nil, notFound("没有找到这份简历")
	}
	if err != nil {
		return nil, internalError(err)
	}
	cleanupFailed := 0
	for _, fileID := range fileIDs {
		if s.files == nil {
			cleanupFailed++
			continue
		}
		if err := s.files.DeleteFile(ctx, tenantID, fileID); err != nil {
			cleanupFailed++
		}
	}
	return &ResumeDeleteResult{
		Deleted:           true,
		DeletedVersions:   deletedVersions,
		FileCleanupFailed: cleanupFailed,
	}, nil
}
