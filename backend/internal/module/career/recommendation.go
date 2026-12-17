package career

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	"github.com/google/uuid"
)

const (
	scoreConfigVersion                   = "career-score-v1"
	recommendationLimit                  = 10
	recommendationJobLimit               = 3
	recommendationMinSkilledPostingCount = 10
)

var defaultTargetJobTypes = []string{"实习", "校招"}

type RecommendationRequest struct {
	ResumeID     string `json:"resume_id"`
	AssessmentID string `json:"assessment_id"`
}

type SkillRequirement struct {
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	Category    string   `json:"category"`
	Rate        float64  `json:"rate"`
	UserMastery *float64 `json:"user_mastery,omitempty"`
}

type JobSkill struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Matched  bool   `json:"matched"`
}

type JobRecommendation struct {
	JobID            string     `json:"job_id"`
	Title            string     `json:"title"`
	Company          string     `json:"company"`
	RecruitmentType  string     `json:"recruitment_type"`
	RecruitmentTypes []string   `json:"recruitment_types"`
	Cities           []string   `json:"cities"`
	EducationMin     string     `json:"education_min"`
	SalaryText       string     `json:"salary_text"`
	SalaryMin        *float64   `json:"salary_min,omitempty"`
	SalaryMax        *float64   `json:"salary_max,omitempty"`
	ApplyURL         string     `json:"apply_url"`
	Skills           []JobSkill `json:"skills"`
	Score            float64    `json:"score"`
}

type OccupationRecommendation struct {
	OccupationID    string              `json:"occupation_id"`
	Name            string              `json:"name"`
	Score           float64             `json:"score"`
	SkillScore      *float64            `json:"skill_score,omitempty"`
	InterestScore   *float64            `json:"interest_score,omitempty"`
	PreferenceScore *float64            `json:"preference_score,omitempty"`
	PopularityScore *float64            `json:"popularity_score,omitempty"`
	PostingCount    int                 `json:"posting_count"`
	JobCount        int                 `json:"job_count"`
	MatchedSkills   []SkillRequirement  `json:"matched_skills"`
	MissingSkills   []SkillRequirement  `json:"missing_skills"`
	Jobs            []JobRecommendation `json:"jobs"`
	Reason          string              `json:"reason"`
}

type RecommendationResponse struct {
	ID                 string                     `json:"id"`
	CreatedAt          time.Time                  `json:"created_at"`
	NetworkVersion     string                     `json:"network_version"`
	ScoreConfigVersion string                     `json:"score_config_version"`
	ResumeID           string                     `json:"resume_id,omitempty"`
	AssessmentID       string                     `json:"assessment_id,omitempty"`
	IsStale            bool                       `json:"is_stale"`
	Mode               string                     `json:"mode"`
	Weights            map[string]float64         `json:"weights"`
	Occupations        []OccupationRecommendation `json:"occupations"`
	Warnings           []string                   `json:"warnings"`
}

type recommendationPayload struct {
	Occupations []OccupationRecommendation `json:"occupations"`
	Mode        string                     `json:"mode"`
	Weights     map[string]float64         `json:"weights"`
	Warnings    []string                   `json:"warnings"`
}

func (s *Service) CreateRecommendation(
	ctx context.Context,
	tenantID, userID string,
	in RecommendationRequest,
) (*RecommendationResponse, error) {
	cat := s.Catalog()
	if cat == nil {
		return nil, catalogUnavailable()
	}
	profile, err := s.GetProfile(ctx, tenantID, userID)
	if err != nil {
		return nil, err
	}
	var resume *ResumeDetail
	if strings.TrimSpace(in.ResumeID) != "" {
		resume, err = s.GetResume(ctx, tenantID, userID, strings.TrimSpace(in.ResumeID))
		if err != nil {
			return nil, err
		}
	} else {
		resume, err = s.currentResume(ctx, tenantID, userID)
		if err != nil {
			return nil, err
		}
	}
	var assessment *AssessmentResult
	if strings.TrimSpace(in.AssessmentID) != "" {
		assessment, err = s.GetAssessment(ctx, tenantID, userID, strings.TrimSpace(in.AssessmentID))
		if err != nil {
			return nil, err
		}
	} else {
		assessment, err = s.LatestAssessment(ctx, tenantID, userID)
		if err != nil {
			return nil, err
		}
	}

	userSkills := map[string]float64{}
	var resumeID string
	if resume != nil {
		resumeID = resume.ID
		for _, skill := range resume.Skills {
			catalogSkill, ok := cat.Skill(skill.Code)
			if !ok || catalogSkill.General {
				continue
			}
			mastery := skill.Mastery
			if mastery < 0 {
				mastery = 0
			}
			if mastery > 1 {
				mastery = 1
			}
			userSkills[skill.Code] = mastery
		}
	}
	var assessmentID string
	var userInterest []float64
	interestReliability := 0.0
	if assessment != nil {
		assessmentID = assessment.ID
		interestReliability = interestProfileReliability(assessment.Scores)
		userInterest = userInterestProfile(assessment.Scores)
		if interestReliability <= 0 {
			userInterest = nil
		}
	}
	hasSkills := false
	for _, mastery := range userSkills {
		if mastery > 0 {
			hasSkills = true
			break
		}
	}
	hasInterest := len(userInterest) > 0
	mode, weights := recommendationMode(hasSkills, hasInterest, interestReliability)
	warnings := recommendationWarnings(resume, hasSkills, assessment, hasInterest, interestReliability)

	occupations := cat.Occupations()
	if len(occupations) == 0 {
		return nil, notFound("还没有可用的岗位类型")
	}

	maxPostingCount := 1
	for _, occupation := range occupations {
		relevantCount := occupation.SkilledPostingCount
		if relevantCount <= 0 {
			relevantCount = occupation.PostingCount
		}
		if relevantCount > maxPostingCount {
			maxPostingCount = relevantCount
		}
	}
	maxPopularity := math.Log1p(float64(maxPostingCount))

	type scoredOccupation struct {
		occupation    *catalog.Occupation
		score         float64
		skillScore    *float64
		interestScore *float64
		prefScore     *float64
		popularity    *float64
		matchingJobs  []*catalog.Job
	}
	scored := make([]scoredOccupation, 0, len(occupations))
	for _, occupation := range occupations {
		matchingJobs := matchingJobsForOccupation(cat, occupation.ID, profile)
		pref := 0.0
		if total := len(cat.JobsForOccupation(occupation.ID)); total > 0 {
			pref = float64(len(matchingJobs)) / float64(total)
		}
		prefScore := round1(pref * 100)

		var skillScore *float64
		if hasSkills {
			value := occupationSkillCoverage(occupation, userSkills)
			rounded := round1(value * 100)
			skillScore = &rounded
		}
		var interestScore *float64
		if hasInterest {
			value := cosineSimilarity(userInterest, occupationInterestProfile(occupation.CategoryRates))
			rounded := round1(math.Max(0, math.Min(1, value)) * 100)
			interestScore = &rounded
		}
		var popularityScore *float64
		if mode == "cold_start" {
			relevantCount := occupation.SkilledPostingCount
			if relevantCount <= 0 {
				relevantCount = occupation.PostingCount
			}
			value := math.Log1p(float64(relevantCount)) / maxPopularity
			rounded := round1(value * 100)
			popularityScore = &rounded
		}

		score := weightedRecommendationScore(weights, skillScore, interestScore, &prefScore, popularityScore)
		scored = append(scored, scoredOccupation{
			occupation:    occupation,
			score:         score,
			skillScore:    skillScore,
			interestScore: interestScore,
			prefScore:     &prefScore,
			popularity:    popularityScore,
			matchingJobs:  matchingJobs,
		})
	}
	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		if scored[i].occupation.PostingCount != scored[j].occupation.PostingCount {
			return scored[i].occupation.PostingCount > scored[j].occupation.PostingCount
		}
		return scored[i].occupation.ID < scored[j].occupation.ID
	})
	withJobs := make([]scoredOccupation, 0, len(scored))
	for _, item := range scored {
		if len(item.matchingJobs) > 0 &&
			item.occupation.SkilledPostingCount >= recommendationMinSkilledPostingCount &&
			item.occupation.LabelSource != "mixed" {
			withJobs = append(withJobs, item)
		}
	}
	if len(withJobs) > 0 {
		scored = withJobs
	} else {
		fallback := make([]scoredOccupation, 0, len(scored))
		for _, item := range scored {
			if len(item.matchingJobs) > 0 {
				fallback = append(fallback, item)
			}
		}
		if len(fallback) > 0 {
			scored = fallback
		}
	}
	if len(scored) > recommendationLimit {
		scored = scored[:recommendationLimit]
	}

	results := make([]OccupationRecommendation, 0, len(scored))
	for _, item := range scored {
		occupation := item.occupation
		matchedSkills, missingSkills := occupationSkillGaps(cat, occupation, userSkills, 5)
		jobs := buildJobRecommendations(cat, item.matchingJobs, userSkills, recommendationJobLimit)
		results = append(results, OccupationRecommendation{
			OccupationID:    occupation.ID,
			Name:            occupation.Name,
			Score:           round1(item.score * 100),
			SkillScore:      item.skillScore,
			InterestScore:   item.interestScore,
			PreferenceScore: item.prefScore,
			PopularityScore: item.popularity,
			PostingCount:    occupation.PostingCount,
			JobCount:        len(item.matchingJobs),
			MatchedSkills:   matchedSkills,
			MissingSkills:   missingSkills,
			Jobs:            jobs,
			Reason:          occupationReason(item.skillScore, item.interestScore, item.prefScore, item.popularity, matchedSkills, missingSkills),
		})
	}

	payload := recommendationPayload{
		Occupations: results,
		Mode:        mode,
		Weights:     weights,
		Warnings:    warnings,
	}
	payloadJSON, err := json.Marshal(payload)
	if err != nil {
		return nil, internalError(err)
	}
	inputJSON, err := json.Marshal(map[string]any{
		"resume_id":            resumeID,
		"assessment_id":        assessmentID,
		"profile":              profile,
		"catalog_version":      cat.Version(),
		"score_config_version": scoreConfigVersion,
	})
	if err != nil {
		return nil, internalError(err)
	}
	id := uuid.NewString()
	createdAt := time.Now()
	if err := s.store.DB.WithContext(ctx).Exec(`
		INSERT INTO career_recommendation_runs (
			id, tenant_id, user_id, resume_id, assessment_id, network_version,
			score_config_version, input_json, results_json
		) VALUES (?, ?, ?, NULLIF(?, '')::uuid, NULLIF(?, '')::uuid, ?, ?, ?, ?)
	`, id, tenantID, userID, resumeID, assessmentID, cat.Version(),
		scoreConfigVersion, string(inputJSON), string(payloadJSON)).Error; err != nil {
		return nil, internalError(err)
	}
	return &RecommendationResponse{
		ID:                 id,
		CreatedAt:          createdAt,
		NetworkVersion:     cat.Version(),
		ScoreConfigVersion: scoreConfigVersion,
		ResumeID:           resumeID,
		AssessmentID:       assessmentID,
		Mode:               mode,
		Weights:            weights,
		Occupations:        results,
		Warnings:           warnings,
	}, nil
}

func (s *Service) LatestRecommendation(
	ctx context.Context,
	tenantID, userID string,
) (*RecommendationResponse, error) {
	type row struct {
		ID                 string    `gorm:"column:id"`
		ResumeID           string    `gorm:"column:resume_id"`
		AssessmentID       string    `gorm:"column:assessment_id"`
		NetworkVersion     string    `gorm:"column:network_version"`
		ScoreConfigVersion string    `gorm:"column:score_config_version"`
		ResultsJSON        string    `gorm:"column:results_json"`
		CreatedAt          time.Time `gorm:"column:created_at"`
		CurrentResumeID    string    `gorm:"column:current_resume_id"`
		LatestAssessmentID string    `gorm:"column:latest_assessment_id"`
	}
	var result row
	query := s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, COALESCE(resume_id::text, '') AS resume_id,
		       COALESCE(assessment_id::text, '') AS assessment_id, network_version,
		       score_config_version, results_json, created_at,
		       COALESCE((SELECT id::text FROM career_resumes
		                 WHERE tenant_id = ? AND user_id = ? AND is_current
		                 LIMIT 1), '') AS current_resume_id,
		       COALESCE((SELECT id::text FROM career_assessments
		                 WHERE tenant_id = ? AND user_id = ?
		                 ORDER BY completed_at DESC, created_at DESC
		                 LIMIT 1), '') AS latest_assessment_id
		FROM career_recommendation_runs
		WHERE tenant_id = ? AND user_id = ?
		ORDER BY created_at DESC
		LIMIT 1
	`, tenantID, userID, tenantID, userID, tenantID, userID).Scan(&result)
	if query.Error != nil {
		return nil, internalError(query.Error)
	}
	if query.RowsAffected == 0 || result.ID == "" {
		return nil, nil
	}
	var payload recommendationPayload
	if err := json.Unmarshal([]byte(result.ResultsJSON), &payload); err != nil {
		return nil, internalError(err)
	}
	if payload.Occupations == nil {
		payload.Occupations = []OccupationRecommendation{}
	}
	if payload.Warnings == nil {
		payload.Warnings = []string{}
	}
	currentNetworkVersion := ""
	if cat := s.Catalog(); cat != nil {
		currentNetworkVersion = cat.Version()
	}
	return &RecommendationResponse{
		ID:                 result.ID,
		CreatedAt:          result.CreatedAt,
		NetworkVersion:     result.NetworkVersion,
		ScoreConfigVersion: result.ScoreConfigVersion,
		ResumeID:           result.ResumeID,
		AssessmentID:       result.AssessmentID,
		IsStale: recommendationIsStale(
			result.ResumeID, result.AssessmentID,
			result.CurrentResumeID, result.LatestAssessmentID,
		) || recommendationNetworkIsStale(result.NetworkVersion, currentNetworkVersion),
		Mode:        payload.Mode,
		Weights:     payload.Weights,
		Occupations: payload.Occupations,
		Warnings:    payload.Warnings,
	}, nil
}

func recommendationIsStale(recResumeID, recAssessmentID, currentResumeID, latestAssessmentID string) bool {
	return recResumeID != currentResumeID || recAssessmentID != latestAssessmentID
}

func recommendationNetworkIsStale(recNetworkVersion, currentNetworkVersion string) bool {
	return currentNetworkVersion != "" && recNetworkVersion != currentNetworkVersion
}

func (s *Service) currentResume(ctx context.Context, tenantID, userID string) (*ResumeDetail, error) {
	resumes, err := s.ListResumes(ctx, tenantID, userID)
	if err != nil {
		return nil, err
	}
	for _, resume := range resumes {
		if resume.IsCurrent {
			return s.GetResume(ctx, tenantID, userID, resume.ID)
		}
	}
	return nil, nil
}

func recommendationMode(
	hasSkills, hasInterest bool,
	interestReliability float64,
) (string, map[string]float64) {
	reliability := clamp01(interestReliability)
	if hasSkills && hasInterest {
		interestWeight := 0.25 * reliability
		remaining := 1 - interestWeight
		return "full", map[string]float64{
			"skill":      round4(remaining * 0.80),
			"interest":   round4(interestWeight),
			"preference": round4(remaining * 0.20),
		}
	}
	if hasSkills {
		return "skills_only", map[string]float64{"skill": 0.80, "preference": 0.20}
	}
	if hasInterest {
		interestWeight := 0.70 * reliability
		return "interest_only", map[string]float64{
			"interest":   round4(interestWeight),
			"preference": round4(1 - interestWeight),
		}
	}
	return "cold_start", map[string]float64{"popularity": 0.40, "preference": 0.60}
}

func recommendationWarnings(
	resume *ResumeDetail,
	hasSkills bool,
	assessment *AssessmentResult,
	hasInterest bool,
	interestReliability float64,
) []string {
	warnings := []string{}
	if resume == nil {
		warnings = append(warnings, "还没有简历，当前结果主要依据求职条件和兴趣做探索推荐。")
	} else if !hasSkills {
		warnings = append(warnings, "简历中没有识别到可用于匹配的专业技能，推荐暂时无法计算技能覆盖。")
	}
	if assessment == nil {
		warnings = append(warnings, "还没有完成职业兴趣测评，当前结果不包含兴趣匹配。")
	} else if !hasInterest {
		if interestReliability <= 0 {
			warnings = append(warnings, "测评结果区分度较低，本次没有使用兴趣匹配。")
		} else {
			warnings = append(warnings, "测评分数不足，当前结果没有使用兴趣匹配。")
		}
	} else if interestReliability < 0.60 {
		warnings = append(warnings, "测评结果区分度一般，兴趣匹配的权重已降低。")
	}
	return warnings
}

func weightedRecommendationScore(
	weights map[string]float64,
	skillScore, interestScore, prefScore, popularityScore *float64,
) float64 {
	component := func(value *float64) float64 {
		if value == nil {
			return 0
		}
		return *value / 100
	}
	return weights["skill"]*component(skillScore) +
		weights["interest"]*component(interestScore) +
		weights["preference"]*component(prefScore) +
		weights["popularity"]*component(popularityScore)
}

func interestProfileReliability(scores map[string]float64) float64 {
	values := make([]float64, 0, len(interestDimensionOrder))
	for _, dimension := range interestDimensionOrder {
		value, ok := scores[dimension]
		if !ok {
			return 0
		}
		values = append(values, value)
	}
	if len(values) == 0 {
		return 0
	}
	minimum, maximum := values[0], values[0]
	for _, value := range values[1:] {
		if value < minimum {
			minimum = value
		}
		if value > maximum {
			maximum = value
		}
	}
	spread := maximum - minimum
	if spread < 0.15 {
		return 0
	}
	return clamp01((spread - 0.15) / 0.45)
}

func clamp01(value float64) float64 {
	if value < 0 {
		return 0
	}
	if value > 1 {
		return 1
	}
	return value
}

func occupationSkillCoverage(occupation *catalog.Occupation, userSkills map[string]float64) float64 {
	var numerator, denominator float64
	for code, rate := range occupation.SkillRates {
		denominator += rate
		if mastery, ok := userSkills[code]; ok && mastery > 0 {
			numerator += rate * mastery
		}
	}
	if denominator <= 0 {
		return 0
	}
	return math.Max(0, math.Min(1, numerator/denominator))
}

func occupationSkillGaps(
	catalogService *catalog.Catalog,
	occupation *catalog.Occupation,
	userSkills map[string]float64,
	limit int,
) ([]SkillRequirement, []SkillRequirement) {
	type ratedSkill struct {
		code string
		rate float64
	}
	rated := make([]ratedSkill, 0, len(occupation.SkillRates))
	for code, rate := range occupation.SkillRates {
		rated = append(rated, ratedSkill{code: code, rate: rate})
	}
	sort.SliceStable(rated, func(i, j int) bool {
		if rated[i].rate == rated[j].rate {
			return rated[i].code < rated[j].code
		}
		return rated[i].rate > rated[j].rate
	})
	matched := []SkillRequirement{}
	missing := []SkillRequirement{}
	for _, item := range rated {
		skill, ok := catalogService.Skill(item.code)
		if !ok {
			continue
		}
		requirement := SkillRequirement{
			Code:     skill.Code,
			Name:     skill.Name,
			Category: skill.Category,
			Rate:     round4(item.rate),
		}
		if mastery, ok := userSkills[item.code]; ok && mastery > 0 {
			if len(matched) < limit {
				value := round4(mastery)
				requirement.UserMastery = &value
				matched = append(matched, requirement)
			}
			continue
		}
		if len(missing) < limit {
			missing = append(missing, requirement)
		}
	}
	return matched, missing
}

func jobMatchesPreferences(job *catalog.Job, profile *Profile) bool {
	jobTypes := profile.TargetJobTypes
	if len(jobTypes) == 0 {
		jobTypes = defaultTargetJobTypes
	}
	if len(job.RecruitmentTypes) > 0 && !intersectsFold(job.RecruitmentTypes, jobTypes) {
		return false
	}
	if profile.GraduationYear != "" && len(job.GraduationYears) > 0 {
		target := ""
		if len(profile.GraduationYear) >= 4 {
			target = profile.GraduationYear[len(profile.GraduationYear)-2:] + "届"
		}
		if target != "" && !containsFold(job.GraduationYears, target) {
			return false
		}
	}
	if profile.Education != "" && job.EducationRank != nil {
		if userRank, ok := educationRanks[profile.Education]; ok && userRank < *job.EducationRank {
			return false
		}
	}
	if len(profile.PreferredCities) > 0 && len(job.Cities) > 0 {
		matched := false
		for _, preferred := range profile.PreferredCities {
			for _, city := range job.Cities {
				if normalizeCity(preferred) == normalizeCity(city) {
					matched = true
					break
				}
			}
			if matched {
				break
			}
		}
		if !matched {
			return false
		}
	}
	return true
}

func matchingJobsForOccupation(
	cat *catalog.Catalog,
	occupationID string,
	profile *Profile,
) []*catalog.Job {
	jobs := cat.JobsForOccupation(occupationID)
	out := make([]*catalog.Job, 0, len(jobs))
	for _, job := range jobs {
		if jobMatchesPreferences(job, profile) {
			out = append(out, job)
		}
	}
	return out
}

func buildJobRecommendations(
	cat *catalog.Catalog,
	jobs []*catalog.Job,
	userSkills map[string]float64,
	limit int,
) []JobRecommendation {
	type scoredJob struct {
		job    *catalog.Job
		score  float64
		skills []JobSkill
	}
	scored := make([]scoredJob, 0, len(jobs))
	for _, job := range jobs {
		score, skills, total := jobSkillCoverage(cat, job, userSkills)
		if total == 0 {
			continue
		}
		scored = append(scored, scoredJob{job: job, score: score, skills: skills})
	}
	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		if scored[i].job.Company != scored[j].job.Company {
			return scored[i].job.Company < scored[j].job.Company
		}
		return scored[i].job.JobID < scored[j].job.JobID
	})
	out := make([]JobRecommendation, 0, limit)
	seen := map[string]struct{}{}
	for _, item := range scored {
		key := item.job.Company + "\x00" + item.job.Title
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, JobRecommendation{
			JobID:            item.job.JobID,
			Title:            item.job.Title,
			Company:          item.job.Company,
			RecruitmentType:  item.job.RecruitmentType,
			RecruitmentTypes: item.job.RecruitmentTypes,
			Cities:           item.job.Cities,
			EducationMin:     item.job.EducationMin,
			SalaryText:       item.job.SalaryText,
			SalaryMin:        item.job.SalaryMin,
			SalaryMax:        item.job.SalaryMax,
			ApplyURL:         item.job.ApplyURL,
			Skills:           item.skills,
			Score:            round1(item.score * 100),
		})
		if len(out) >= limit {
			break
		}
	}
	return out
}

func jobSkillCoverage(
	cat *catalog.Catalog,
	job *catalog.Job,
	userSkills map[string]float64,
) (float64, []JobSkill, int) {
	skills := make([]JobSkill, 0, len(job.Skills))
	var numerator, denominator float64
	for _, code := range job.Skills {
		skill, ok := cat.Skill(code)
		if !ok || skill.General {
			continue
		}
		denominator++
		mastery, exists := userSkills[code]
		matched := exists && mastery > 0
		if matched {
			numerator += mastery
		}
		skills = append(skills, JobSkill{
			Code:     skill.Code,
			Name:     skill.Name,
			Category: skill.Category,
			Matched:  matched,
		})
	}
	if denominator == 0 {
		return 0, skills, 0
	}
	return math.Max(0, math.Min(1, numerator/denominator)), skills, int(denominator)
}

func occupationReason(
	skillScore, interestScore, prefScore, popularityScore *float64,
	matched, missing []SkillRequirement,
) string {
	parts := []string{}
	if skillScore != nil {
		parts = append(parts, fmt.Sprintf("技能覆盖 %.0f%%", *skillScore))
	}
	if interestScore != nil {
		parts = append(parts, fmt.Sprintf("兴趣匹配 %.0f%%", *interestScore))
	}
	if prefScore != nil {
		parts = append(parts, fmt.Sprintf("条件符合 %.0f%%", *prefScore))
	}
	if popularityScore != nil {
		parts = append(parts, fmt.Sprintf("岗位热度 %.0f%%", *popularityScore))
	}
	reason := strings.Join(parts, "，")
	if len(matched) > 0 {
		reason += "；已掌握 " + joinSkillNames(matched, 3)
	}
	if len(missing) > 0 {
		reason += "；可补强 " + joinSkillNames(missing, 3)
	}
	if reason == "" {
		return "根据当前求职信息展示这个岗位类型。"
	}
	return reason + "。"
}

func joinSkillNames(skills []SkillRequirement, limit int) string {
	if limit > len(skills) {
		limit = len(skills)
	}
	names := make([]string, 0, limit)
	for _, skill := range skills[:limit] {
		names = append(names, skill.Name)
	}
	return strings.Join(names, "、")
}

func normalizeCity(city string) string {
	city = strings.TrimSpace(city)
	city = strings.TrimSuffix(city, "市")
	return city
}

func intersectsFold(left, right []string) bool {
	for _, a := range left {
		if containsFold(right, a) {
			return true
		}
	}
	return false
}

func containsFold(values []string, target string) bool {
	target = strings.TrimSpace(target)
	for _, value := range values {
		if strings.EqualFold(strings.TrimSpace(value), target) {
			return true
		}
	}
	return false
}

func round1(value float64) float64 {
	return math.Round(value*10) / 10
}

func round4(value float64) float64 {
	return math.Round(value*10000) / 10000
}
