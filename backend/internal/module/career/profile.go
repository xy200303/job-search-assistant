package career

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"unicode/utf8"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
)

var graduationYearPattern = regexp.MustCompile(`^(19|20)\d{2}$`)

var educationRanks = map[string]int{
	"高中":  0,
	"中专":  0,
	"大专":  1,
	"本科":  2,
	"硕士":  3,
	"博士":  4,
	"博士后": 5,
}

var allowedEducationLabels = map[string]struct{}{
	"": {}, "高中": {}, "中专": {}, "大专": {}, "本科": {}, "硕士": {}, "博士": {}, "博士后": {}, "其他": {},
}

var allowedJobTypes = map[string]struct{}{
	"实习": {}, "校招": {}, "社招": {},
}

type Profile struct {
	Revision           int64          `json:"revision"`
	Details            ProfileDetails `json:"details"`
	HasPhoto           bool           `json:"has_photo"`
	photoID            string
	Education          string   `json:"education"`
	School             string   `json:"school"`
	Major              string   `json:"major"`
	GraduationYear     string   `json:"graduation_year"`
	TargetJobTypes     []string `json:"target_job_types"`
	PreferredCities    []string `json:"preferred_cities"`
	TargetOccupationID string   `json:"target_occupation_id"`
}

type ProfileUpdate struct {
	Revision           int64           `json:"revision"`
	Details            *ProfileDetails `json:"details" binding:"required"`
	Photo              *[]byte         `json:"photo"`
	Education          string          `json:"education"`
	School             string          `json:"school"`
	Major              string          `json:"major"`
	GraduationYear     string          `json:"graduation_year"`
	TargetJobTypes     []string        `json:"target_job_types"`
	PreferredCities    []string        `json:"preferred_cities"`
	TargetOccupationID string          `json:"target_occupation_id"`
}

type profileRow struct {
	Revision            int64
	Details             string
	PhotoID             string
	Education           string `gorm:"column:education"`
	School              string `gorm:"column:school"`
	Major               string `gorm:"column:major"`
	GraduationYear      string `gorm:"column:graduation_year"`
	TargetJobTypesJSON  string `gorm:"column:target_job_types"`
	PreferredCitiesJSON string `gorm:"column:preferred_cities"`
	TargetOccupationID  string `gorm:"column:target_occupation_id"`
}

func emptyProfile() *Profile {
	return &Profile{
		TargetJobTypes:  []string{},
		PreferredCities: []string{},
	}
}

func normalizeProfile(in ProfileUpdate) (*Profile, error) {
	out := emptyProfile()
	if in.Details == nil || !in.Details.valid() || in.Revision < 0 {
		return nil, badRequest("err.career.profile.invalid_details", "请检查简历字段长度及条目数量")
	}
	out.Details = *in.Details
	out.Education = strings.TrimSpace(in.Education)
	out.School = strings.TrimSpace(in.School)
	out.Major = strings.TrimSpace(in.Major)
	out.GraduationYear = strings.TrimSpace(in.GraduationYear)
	out.TargetOccupationID = strings.TrimSpace(in.TargetOccupationID)
	if _, ok := allowedEducationLabels[out.Education]; !ok {
		return nil, badRequest("err.career.profile.invalid_education", "学历取值不在允许范围内")
	}
	if out.GraduationYear != "" && !graduationYearPattern.MatchString(out.GraduationYear) {
		return nil, badRequest("err.career.profile.invalid_graduation_year", "毕业年份应为四位年份")
	}
	if utf8.RuneCountInString(out.School) > 128 || utf8.RuneCountInString(out.Major) > 64 {
		return nil, badRequest("err.career.profile.too_long", "学校或专业名称过长")
	}
	if utf8.RuneCountInString(out.TargetOccupationID) > 64 {
		return nil, badRequest("err.career.profile.too_long", "目标岗位类型过长")
	}

	for _, jobType := range in.TargetJobTypes {
		jobType = strings.TrimSpace(jobType)
		if jobType == "" {
			continue
		}
		if _, ok := allowedJobTypes[jobType]; !ok {
			return nil, badRequest("err.career.profile.invalid_job_type", "求职类型不正确")
		}
		if !containsString(out.TargetJobTypes, jobType) {
			out.TargetJobTypes = append(out.TargetJobTypes, jobType)
		}
	}
	if len(out.TargetJobTypes) > 3 {
		return nil, badRequest("err.career.profile.invalid_job_type", "最多选择三个求职类型")
	}
	for _, city := range in.PreferredCities {
		city = strings.TrimSpace(city)
		if city == "" {
			continue
		}
		if utf8.RuneCountInString(city) > 32 {
			return nil, badRequest("err.career.profile.invalid_city", "城市名称过长")
		}
		if !containsString(out.PreferredCities, city) {
			out.PreferredCities = append(out.PreferredCities, city)
		}
	}
	if len(out.PreferredCities) > 20 {
		return nil, badRequest("err.career.profile.invalid_city", "最多选择二十个意向城市")
	}
	return out, nil
}

func (s *Service) GetProfile(ctx context.Context, tenantID, userID string) (*Profile, error) {
	var row profileRow
	result := s.store.DB.WithContext(ctx).Raw(`
		SELECT revision, details, photo_id, education, school, major, graduation_year,
		       target_job_types, preferred_cities, target_occupation_id
		FROM career_profiles
		WHERE tenant_id = ? AND user_id = ?
	`, tenantID, userID).Scan(&row)
	if result.Error != nil {
		return nil, internalError(result.Error)
	}
	if result.RowsAffected == 0 {
		return emptyProfile(), nil
	}
	out := &Profile{
		Education:          row.Education,
		School:             row.School,
		Major:              row.Major,
		GraduationYear:     row.GraduationYear,
		TargetOccupationID: row.TargetOccupationID,
		TargetJobTypes:     []string{},
		PreferredCities:    []string{},
	}
	out.Revision, out.photoID, out.HasPhoto = row.Revision, row.PhotoID, row.PhotoID != ""
	if err := json.Unmarshal([]byte(row.Details), &out.Details); err != nil {
		return nil, internalError(err)
	}
	if row.TargetJobTypesJSON != "" {
		if err := json.Unmarshal([]byte(row.TargetJobTypesJSON), &out.TargetJobTypes); err != nil {
			return nil, internalError(err)
		}
	}
	if row.PreferredCitiesJSON != "" {
		if err := json.Unmarshal([]byte(row.PreferredCitiesJSON), &out.PreferredCities); err != nil {
			return nil, internalError(err)
		}
	}
	return out, nil
}

func (s *Service) UpdateProfile(ctx context.Context, tenantID, userID string, in ProfileUpdate) (*Profile, error) {
	profile, err := normalizeProfile(in)
	if err != nil {
		return nil, err
	}
	if cat := s.Catalog(); profile.TargetOccupationID != "" && cat != nil {
		if _, ok := cat.Occupation(profile.TargetOccupationID); !ok {
			return nil, badRequest("err.career.profile.unknown_occupation", "目标岗位类型不存在")
		}
	}
	jobTypes, err := json.Marshal(profile.TargetJobTypes)
	if err != nil {
		return nil, internalError(err)
	}
	cities, err := json.Marshal(profile.PreferredCities)
	if err != nil {
		return nil, internalError(err)
	}
	details, err := json.Marshal(profile.Details)
	if err != nil {
		return nil, internalError(err)
	}
	previous, err := s.GetProfile(ctx, tenantID, userID)
	if err != nil {
		return nil, err
	}
	conflict := errs.New(409, 40932, "err.career.profile.conflict", "简历已在其他页面更新，请刷新后重新编辑", nil)
	if previous.Revision != in.Revision {
		return nil, conflict
	}
	photoID := previous.photoID
	if in.Photo != nil {
		photoID, err = s.savePortrait(ctx, tenantID, userID, *in.Photo)
		if err != nil {
			return nil, err
		}
	}
	result := s.store.DB.WithContext(ctx).Exec(`
			INSERT INTO career_profiles (
				id, tenant_id, user_id, education, school, major, graduation_year,
				target_job_types, preferred_cities, target_occupation_id, details, photo_id, revision
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, '')::uuid, 1)
			ON CONFLICT (tenant_id, user_id) DO UPDATE SET
				revision = career_profiles.revision + 1,
				details = EXCLUDED.details,
				photo_id = EXCLUDED.photo_id,
				education = EXCLUDED.education,
				school = EXCLUDED.school,
				major = EXCLUDED.major,
				graduation_year = EXCLUDED.graduation_year,
				target_job_types = EXCLUDED.target_job_types,
				preferred_cities = EXCLUDED.preferred_cities,
				target_occupation_id = EXCLUDED.target_occupation_id,
				updated_at = NOW()
			WHERE career_profiles.revision = ?
		`, uuid.NewString(), tenantID, userID, profile.Education, profile.School, profile.Major,
		profile.GraduationYear, string(jobTypes), string(cities), profile.TargetOccupationID, string(details), photoID, in.Revision)
	if result.Error != nil || result.RowsAffected == 0 {
		if photoID != "" && photoID != previous.photoID {
			s.removePortrait(ctx, tenantID, photoID)
		}
		if result.Error != nil {
			return nil, internalError(result.Error)
		}
		return nil, conflict
	}
	if previous.photoID != "" && previous.photoID != photoID {
		s.removePortrait(ctx, tenantID, previous.photoID)
	}
	profile.Revision, profile.HasPhoto = in.Revision+1, photoID != ""
	return profile, nil
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}
