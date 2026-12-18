package resume

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	rc "gitee.com/etvec/aether-pm-hub/backend/internal/module/career/contract"
	fc "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
)

type Resumes struct {
	db    *database.Store
	files fc.Service
}

func NewService(db *database.Store, files fc.Service) *Resumes { return &Resumes{db, files} }

var (
	missingResume  = errs.New(404, 40440, "resume.missing", "找不到这份简历", nil)
	outdatedResume = errs.New(409, 40940, "resume.stale", "简历已更新，请重新打开后再保存", nil)
	invalidResume  = errs.New(400, 40040, "resume.invalid", "请检查简历名称、内容和附件", nil)
)

func (s *Resumes) List(ctx context.Context, tenant, user string, offset int) ([]rc.ResumeSummary, error) {
	if offset < 0 || offset > 100000 {
		return nil, invalidResume
	}
	list := []rc.ResumeSummary{}
	err := s.db.DB.WithContext(ctx).Raw(`
 SELECT id,revision,title,target,original_name,draft,to_char(updated_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI') AS updated_at FROM (
  SELECT DISTINCT ON (resume_id) resume_id::text AS id,revision,title,content->>'target' AS target,original_name,draft,updated_at
  FROM personal_resume_versions WHERE tenant_id=? AND user_id=?
  ORDER BY resume_id,revision DESC
 ) latest ORDER BY latest.updated_at DESC,id LIMIT 20 OFFSET ?`, tenant, user, offset).Scan(&list).Error
	return list, err
}

func (s *Resumes) Get(ctx context.Context, tenant, user, id string, confirmed bool) (*rc.Resume, error) {
	if _, err := uuid.Parse(id); err != nil {
		return nil, missingResume
	}
	var row struct {
		rc.ResumeSummary `gorm:"embedded"`
		OriginalFileID   string
		PhotoFileID      string
		RawContent       string
	}
	err := s.db.DB.WithContext(ctx).Raw(`
  SELECT resume_id::text AS id,revision,title,content->>'target' AS target,original_name,draft,
   to_char(updated_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI') AS updated_at,
   COALESCE(original_file_id::text,'') AS original_file_id, COALESCE(photo_file_id::text,'') AS photo_file_id, content::text AS raw_content
  FROM personal_resume_versions WHERE tenant_id=? AND user_id=? AND resume_id=? AND (NOT ? OR NOT draft)
  ORDER BY revision DESC LIMIT 1`, tenant, user, id, confirmed).Scan(&row).Error
	if err != nil {
		return nil, err
	}
	if row.ID == "" {
		return nil, missingResume
	}
	result := &rc.Resume{ResumeSummary: row.ResumeSummary, OriginalFileID: row.OriginalFileID}
	result.PhotoFileID = row.PhotoFileID
	if err := json.Unmarshal([]byte(row.RawContent), &result.Content); err != nil {
		return nil, err
	}
	if row.OriginalFileID != "" {
		result.OriginalURL = s.files.SignedURL(row.OriginalFileID)
	}
	return result, nil
}

// Save appends one revision. A tool can submit a draft but only the owner's
// editor can confirm it. The primary key also guards simultaneous edits.
func (s *Resumes) Save(ctx context.Context, tenant, user, id string, in rc.ResumeInput, draft bool) (*rc.Resume, error) {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 120 || in.Revision < 0 {
		return nil, invalidResume
	}
	photoID := ""
	if draft && in.Photo != nil {
		return nil, invalidPhoto
	}
	if id == "" {
		if in.Revision != 0 {
			return nil, invalidResume
		}
		id = uuid.NewString()
	} else {
		current, err := s.Get(ctx, tenant, user, id, false)
		if err != nil {
			return nil, err
		}
		if current.Revision != in.Revision {
			return nil, outdatedResume
		}
		id = current.ID
		photoID = current.PhotoFileID
	}
	c := &in.Content
	for _, list := range []*[]rc.Experience{&c.Education, &c.Experience, &c.Projects} {
		if len(*list) > 100 {
			return nil, invalidResume
		}
		if *list == nil {
			*list = []rc.Experience{}
		}
	}
	for _, list := range []*[]string{&c.Skills, &c.Awards} {
		if len(*list) > 200 {
			return nil, invalidResume
		}
		if *list == nil {
			*list = []string{}
		}
	}
	raw, err := json.Marshal(c)
	if err != nil || len(raw) > 192<<10 || strings.Contains(string(raw), "\\u0000") {
		return nil, invalidResume
	}
	originalName := ""
	if in.OriginalFileID != "" {
		meta, err := s.files.OwnedUpload(ctx, tenant, user, in.OriginalFileID)
		if err != nil {
			return nil, err
		}
		switch meta.Ext {
		case "pdf", "doc", "docx", "txt", "md", "jpg", "jpeg", "png", "webp":
		default:
			return nil, invalidResume
		}
		originalName = meta.Name
	}
	if in.Photo != nil {
		photoID = ""
		if *in.Photo != "" {
			portrait, err := decodePortrait(*in.Photo)
			if err != nil {
				return nil, err
			}
			data, err := encodePortrait(portrait)
			if err != nil {
				return nil, err
			}
			saved, err := s.files.SaveFile(ctx, fc.SaveInput{TenantID: tenant, UserID: user, Scene: "avatar", FileName: "resume-photo.jpg", MimeType: "image/jpeg", Data: data})
			if err != nil {
				return nil, err
			}
			photoID = saved.FileID
		}
	}
	result := s.db.DB.WithContext(ctx).Exec(`
 INSERT INTO personal_resume_versions(resume_id,revision,tenant_id,user_id,title,content,original_file_id,original_name,draft,photo_file_id)
 VALUES (?,?,?,?,?,?::jsonb,NULLIF(?, '')::uuid,?,?,NULLIF(?, '')::uuid) ON CONFLICT DO NOTHING`,
		id, in.Revision+1, tenant, user, in.Title, string(raw), in.OriginalFileID, originalName, draft, photoID)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected != 1 {
		return nil, outdatedResume
	}
	return s.Get(ctx, tenant, user, id, false)
}
