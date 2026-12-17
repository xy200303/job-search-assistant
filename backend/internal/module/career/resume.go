package career

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"net/http"
)

const maxResumeBytes = 10 << 20

var allowedResumeExtensions = map[string]struct{}{
	".pdf":  {},
	".docx": {},
	".txt":  {},
	".md":   {},
}

type ResumeSkill struct {
	Code      string  `json:"code"`
	Name      string  `json:"name"`
	Category  string  `json:"category"`
	General   bool    `json:"general"`
	Evidence  string  `json:"evidence,omitempty"`
	Mastery   float64 `json:"mastery"`
	Confirmed bool    `json:"confirmed"`
	Source    string  `json:"source"`
}

type ResumeSkillUpdate struct {
	Code      string   `json:"code"`
	Mastery   *float64 `json:"mastery"`
	Confirmed *bool    `json:"confirmed"`
}

type ResumeSummary struct {
	ID         string    `json:"id"`
	FileName   string    `json:"file_name"`
	SourceKind string    `json:"source_kind"`
	Status     string    `json:"status"`
	VersionNo  int       `json:"version_no"`
	IsCurrent  bool      `json:"is_current"`
	HasFile    bool      `json:"has_file"`
	SkillCount int       `json:"skill_count"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type ResumeDetail struct {
	ResumeSummary
	Text       string          `json:"text"`
	Structured json.RawMessage `json:"structured"`
	Skills     []ResumeSkill   `json:"skills"`
	Warnings   []string        `json:"warnings"`
}

type resumeRow struct {
	ID             string    `gorm:"column:id"`
	FileID         *string   `gorm:"column:file_id"`
	SourceKind     string    `gorm:"column:source_kind"`
	FileName       string    `gorm:"column:file_name"`
	Status         string    `gorm:"column:status"`
	VersionNo      int       `gorm:"column:version_no"`
	IsCurrent      bool      `gorm:"column:is_current"`
	ParsedText     string    `gorm:"column:parsed_text"`
	StructuredJSON string    `gorm:"column:structured_json"`
	SkillsJSON     string    `gorm:"column:skills_json"`
	WarningsJSON   string    `gorm:"column:warnings_json"`
	CreatedAt      time.Time `gorm:"column:created_at"`
	UpdatedAt      time.Time `gorm:"column:updated_at"`
}

type parsedResume struct {
	Text       string          `json:"text"`
	Structured json.RawMessage `json:"structured"`
	Skills     []ResumeSkill   `json:"skills"`
	Warnings   []string        `json:"warnings"`
}

func (s *Service) ListResumes(ctx context.Context, tenantID, userID string) ([]ResumeSummary, error) {
	var rows []resumeRow
	err := s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, file_id::text AS file_id, source_kind, file_name, status,
		       version_no, is_current, skills_json, created_at, updated_at
		FROM career_resumes
		WHERE tenant_id = ? AND user_id = ?
		ORDER BY created_at DESC
	`, tenantID, userID).Scan(&rows).Error
	if err != nil {
		return nil, internalError(err)
	}
	out := make([]ResumeSummary, 0, len(rows))
	for _, row := range rows {
		summary, err := resumeSummaryFromRow(row)
		if err != nil {
			return nil, err
		}
		out = append(out, summary)
	}
	return out, nil
}

func (s *Service) GetResume(ctx context.Context, tenantID, userID, resumeID string) (*ResumeDetail, error) {
	row, err := s.getResumeRow(ctx, tenantID, userID, resumeID)
	if err != nil {
		return nil, err
	}
	summary, err := resumeSummaryFromRow(*row)
	if err != nil {
		return nil, err
	}
	skills := []ResumeSkill{}
	if row.SkillsJSON != "" {
		if err := json.Unmarshal([]byte(row.SkillsJSON), &skills); err != nil {
			return nil, internalError(err)
		}
	}
	warnings := []string{}
	if row.WarningsJSON != "" {
		if err := json.Unmarshal([]byte(row.WarningsJSON), &warnings); err != nil {
			return nil, internalError(err)
		}
	}
	structured := json.RawMessage("{}")
	if json.Valid([]byte(row.StructuredJSON)) {
		structured = json.RawMessage(row.StructuredJSON)
	}
	if skills == nil {
		skills = []ResumeSkill{}
	}
	if warnings == nil {
		warnings = []string{}
	}
	return &ResumeDetail{
		ResumeSummary: summary,
		Text:          row.ParsedText,
		Structured:    structured,
		Skills:        skills,
		Warnings:      warnings,
	}, nil
}

func (s *Service) CreateResumeFromUpload(
	ctx context.Context,
	tenantID, userID, fileName, mimeType string,
	data []byte,
) (*ResumeDetail, error) {
	fileName = filepath.Base(strings.TrimSpace(fileName))
	if fileName == "" || fileName == "." {
		return nil, badRequest("err.career.resume.file_name", "请选择要上传的简历文件")
	}
	if len(data) == 0 {
		return nil, badRequest("err.career.resume.empty_file", "简历文件为空")
	}
	if len(data) > maxResumeBytes {
		return nil, errs.New(http.StatusRequestEntityTooLarge, 41330, "err.career.resume.too_large", "简历文件不能超过 10MB", nil)
	}
	if _, ok := allowedResumeExtensions[strings.ToLower(filepath.Ext(fileName))]; !ok {
		return nil, badRequest("err.career.resume.unsupported_type", "仅支持 PDF、DOCX、TXT 和 Markdown 简历")
	}
	parsed, err := s.parseResume(ctx, fileName, data)
	if err != nil {
		return nil, err
	}
	if mimeType == "" {
		mimeType = http.DetectContentType(data)
	}
	saved, err := s.files.SaveFile(ctx, filecontract.SaveInput{
		TenantID:        tenantID,
		UserID:          userID,
		Scene:           "agent_input",
		SourceKind:      "upload",
		FileName:        fileName,
		MimeType:        mimeType,
		Data:            data,
		AlsoSyncSandbox: false,
	})
	if err != nil {
		return nil, internalError(err)
	}
	return s.persistParsedResume(ctx, tenantID, userID, fileName, "upload", saved.FileID, parsed)
}

func (s *Service) CreateResumeFromText(
	ctx context.Context,
	tenantID, userID, text string,
) (*ResumeDetail, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil, badRequest("err.career.resume.empty_text", "请粘贴简历文本")
	}
	if utf8.RuneCountInString(text) > 200000 {
		return nil, errs.New(http.StatusRequestEntityTooLarge, 41330, "err.career.resume.too_large", "简历文本过长", nil)
	}
	parsed, err := s.parseResume(ctx, "resume.txt", []byte(text))
	if err != nil {
		return nil, err
	}
	parsed.Text = text
	return s.persistParsedResume(ctx, tenantID, userID, "粘贴的简历文本", "text", "", parsed)
}

func (s *Service) UpdateResumeSkills(
	ctx context.Context,
	tenantID, userID, resumeID string,
	updates []ResumeSkillUpdate,
) (*ResumeDetail, error) {
	cat := s.Catalog()
	if cat == nil {
		return nil, catalogUnavailable()
	}
	row, err := s.getResumeRow(ctx, tenantID, userID, resumeID)
	if err != nil {
		return nil, err
	}
	existing := map[string]ResumeSkill{}
	if row.SkillsJSON != "" {
		var current []ResumeSkill
		if err := json.Unmarshal([]byte(row.SkillsJSON), &current); err != nil {
			return nil, internalError(err)
		}
		for _, skill := range current {
			existing[skill.Code] = skill
		}
	}
	result := make([]ResumeSkill, 0, len(updates))
	seen := make(map[string]struct{}, len(updates))
	for _, update := range updates {
		code := strings.TrimSpace(update.Code)
		if code == "" {
			return nil, badRequest("err.career.resume.invalid_skill", "技能编号不能为空")
		}
		if _, exists := seen[code]; exists {
			return nil, badRequest("err.career.resume.duplicate_skill", "技能列表中出现重复技能")
		}
		seen[code] = struct{}{}
		catalogSkill, ok := cat.Skill(code)
		if !ok {
			return nil, badRequest("err.career.resume.unknown_skill", "技能不在已发布词典中: "+code)
		}
		skill := ResumeSkill{
			Code:      catalogSkill.Code,
			Name:      catalogSkill.Name,
			Category:  catalogSkill.Category,
			General:   catalogSkill.General,
			Mastery:   1.0,
			Confirmed: true,
			Source:    "user",
		}
		if old, ok := existing[code]; ok {
			skill.Evidence = old.Evidence
			skill.Source = old.Source
			skill.Mastery = old.Mastery
			skill.Confirmed = old.Confirmed
		}
		if update.Mastery != nil {
			if *update.Mastery < 0 || *update.Mastery > 1 {
				return nil, badRequest("err.career.resume.invalid_mastery", "技能掌握程度应在 0 到 1 之间")
			}
			skill.Mastery = *update.Mastery
		}
		if update.Confirmed != nil {
			skill.Confirmed = *update.Confirmed
		}
		result = append(result, skill)
	}
	raw, err := json.Marshal(result)
	if err != nil {
		return nil, internalError(err)
	}
	if err := s.store.DB.WithContext(ctx).Exec(`
		UPDATE career_resumes
		SET skills_json = ?, updated_at = NOW()
		WHERE tenant_id = ? AND user_id = ? AND id = ?
	`, string(raw), tenantID, userID, resumeID).Error; err != nil {
		return nil, internalError(err)
	}
	return s.GetResume(ctx, tenantID, userID, resumeID)
}

func (s *Service) persistParsedResume(
	ctx context.Context,
	tenantID, userID, fileName, sourceKind, fileID string,
	parsed *parsedResume,
) (*ResumeDetail, error) {
	id := uuid.NewString()
	structured := parsed.Structured
	if !json.Valid(structured) {
		structured = json.RawMessage("{}")
	}
	skillsRaw, err := json.Marshal(parsed.Skills)
	if err != nil {
		return nil, internalError(err)
	}
	warningsRaw, err := json.Marshal(parsed.Warnings)
	if err != nil {
		return nil, internalError(err)
	}
	err = s.store.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var maxVersion int
		if err := tx.Raw(`
			SELECT COALESCE(MAX(version_no), 0)
			FROM career_resumes
			WHERE tenant_id = ? AND user_id = ?
		`, tenantID, userID).Scan(&maxVersion).Error; err != nil {
			return err
		}
		if err := tx.Exec(`
			UPDATE career_resumes
			SET is_current = FALSE, updated_at = NOW()
			WHERE tenant_id = ? AND user_id = ? AND is_current = TRUE
		`, tenantID, userID).Error; err != nil {
			return err
		}
		return tx.Exec(`
			INSERT INTO career_resumes (
				id, tenant_id, user_id, file_id, version_no, source_kind, file_name, status,
				parsed_text, structured_json, skills_json, warnings_json, is_current
			) VALUES (
				?, ?, ?, NULLIF(?, '')::uuid, ?, ?, ?, 'parsed',
				?, ?, ?, ?, TRUE
			)
		`, id, tenantID, userID, fileID, maxVersion+1, sourceKind, fileName,
			parsed.Text, string(structured), string(skillsRaw), string(warningsRaw)).Error
	})
	if err != nil {
		return nil, internalError(err)
	}
	return s.GetResume(ctx, tenantID, userID, id)
}

func (s *Service) getResumeRow(ctx context.Context, tenantID, userID, resumeID string) (*resumeRow, error) {
	var row resumeRow
	result := s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, file_id::text AS file_id, source_kind, file_name, status,
		       version_no, is_current, parsed_text, structured_json, skills_json,
		       warnings_json, created_at, updated_at
		FROM career_resumes
		WHERE id::text = ? AND tenant_id = ? AND user_id = ?
	`, strings.TrimSpace(resumeID), tenantID, userID).Scan(&row)
	if result.Error != nil {
		return nil, internalError(result.Error)
	}
	if result.RowsAffected == 0 || row.ID == "" {
		return nil, notFound("简历不存在")
	}
	return &row, nil
}

func resumeSummaryFromRow(row resumeRow) (ResumeSummary, error) {
	skills := []ResumeSkill{}
	if row.SkillsJSON != "" {
		if err := json.Unmarshal([]byte(row.SkillsJSON), &skills); err != nil {
			return ResumeSummary{}, internalError(err)
		}
	}
	return ResumeSummary{
		ID:         row.ID,
		FileName:   row.FileName,
		SourceKind: row.SourceKind,
		Status:     row.Status,
		VersionNo:  row.VersionNo,
		IsCurrent:  row.IsCurrent,
		HasFile:    row.FileID != nil && *row.FileID != "",
		SkillCount: len(skills),
		CreatedAt:  row.CreatedAt,
		UpdatedAt:  row.UpdatedAt,
	}, nil
}

func (s *Service) parseResume(ctx context.Context, fileName string, data []byte) (*parsedResume, error) {
	cat := s.Catalog()
	if cat == nil {
		return nil, catalogUnavailable()
	}
	ext := strings.ToLower(filepath.Ext(fileName))
	if _, ok := allowedResumeExtensions[ext]; !ok {
		return nil, badRequest("err.career.resume.unsupported_type", "仅支持 PDF、DOCX、TXT 和 Markdown 简历")
	}
	if strings.TrimSpace(s.analyticsPython) == "" {
		return nil, errs.New(http.StatusServiceUnavailable, 50331, "err.career.parser_unavailable", "简历解析服务尚未配置", nil)
	}

	tempDir, err := os.MkdirTemp("", "career-resume-*")
	if err != nil {
		return nil, internalError(err)
	}
	defer os.RemoveAll(tempDir)
	tempPath := filepath.Join(tempDir, "resume"+ext)
	if err := os.WriteFile(tempPath, data, 0o600); err != nil {
		return nil, internalError(err)
	}
	lexiconPath, err := filepath.Abs(filepath.Join(cat.Dir(), "skills.json"))
	if err != nil {
		return nil, internalError(err)
	}

	parseCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(
		parseCtx,
		s.analyticsPython,
		"-m", "resume_assistant_analytics.cli",
		"parse-resume",
		"--file", tempPath,
		"--lexicon", lexiconPath,
	)
	cmd.Env = append(os.Environ(), "PYTHONIOENCODING=utf-8")
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if parseCtx.Err() == context.DeadlineExceeded {
			return nil, errs.New(http.StatusGatewayTimeout, 50430, "err.career.resume.timeout", "简历解析超时，请稍后重试", nil)
		}
		return nil, errs.New(http.StatusUnprocessableEntity, 42230, "err.career.resume.parse_failed", pythonParseMessage(stderr.String()), nil)
	}
	var parsed parsedResume
	if err := json.Unmarshal(stdout.Bytes(), &parsed); err != nil {
		return nil, errs.New(http.StatusUnprocessableEntity, 42230, "err.career.resume.parse_failed", "简历解析结果无法读取", nil)
	}
	if parsed.Text == "" && len(parsed.Skills) == 0 {
		return nil, errs.New(http.StatusUnprocessableEntity, 42230, "err.career.resume.parse_failed", "简历中没有可读取的内容", nil)
	}
	if !json.Valid(parsed.Structured) {
		parsed.Structured = json.RawMessage("{}")
	}
	if parsed.Skills == nil {
		parsed.Skills = []ResumeSkill{}
	}
	if parsed.Warnings == nil {
		parsed.Warnings = []string{}
	}
	for index := range parsed.Skills {
		if _, ok := cat.Skill(parsed.Skills[index].Code); !ok {
			return nil, internalError(fmt.Errorf("简历解析返回了未知技能 %s", parsed.Skills[index].Code))
		}
	}
	return &parsed, nil
}

func pythonParseMessage(stderr string) string {
	stderr = strings.TrimSpace(stderr)
	if index := strings.Index(stderr, "简历解析失败:"); index >= 0 {
		message := strings.TrimSpace(stderr[index+len("简历解析失败:"):])
		lines := strings.Split(message, "\n")
		message = strings.TrimSpace(lines[0])
		if message != "" {
			return message
		}
	}
	return "简历解析失败，请确认文件可读且未加密"
}
