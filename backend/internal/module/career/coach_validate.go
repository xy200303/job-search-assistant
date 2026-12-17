package career

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	errCoachNewNumber  = errors.New("coach output introduced a new number")
	errCoachEmptyDraft = errors.New("coach polish draft is empty")
)

type coachReviewStrength struct {
	Title    string `json:"title"`
	Evidence string `json:"evidence"`
}

type coachReviewIssue struct {
	Severity string `json:"severity"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	Evidence string `json:"evidence"`
	Source   string `json:"source"`
}

type coachReviewSkillGap struct {
	Name       string `json:"name"`
	Importance string `json:"importance"`
	Source     string `json:"source"`
}

type coachReviewRewrite struct {
	Section   string `json:"section"`
	Original  string `json:"original"`
	Direction string `json:"direction"`
	Evidence  string `json:"evidence"`
}

type coachReviewAction struct {
	Action    string `json:"action"`
	Rationale string `json:"rationale"`
}

type coachReviewOutput struct {
	Summary            string                `json:"summary"`
	Strengths          []coachReviewStrength `json:"strengths"`
	Issues             []coachReviewIssue    `json:"issues"`
	SkillGaps          []coachReviewSkillGap `json:"skill_gaps"`
	RewriteSuggestions []coachReviewRewrite  `json:"rewrite_suggestions"`
	NextActions        []coachReviewAction   `json:"next_actions"`
	Limitations        []string              `json:"limitations"`
}

type coachPolishChange struct {
	Type        string `json:"type"`
	Description string `json:"description"`
	Evidence    string `json:"evidence"`
}

type coachPolishClaim struct {
	Claim  string `json:"claim"`
	Reason string `json:"reason"`
}

type coachPolishOutput struct {
	Section         string              `json:"section"`
	Original        string              `json:"original"`
	Suggested       string              `json:"suggested"`
	Changes         []coachPolishChange `json:"changes"`
	ClaimsToConfirm []coachPolishClaim  `json:"claims_to_confirm"`
}

type coachEvidenceIndex struct {
	resume        string
	matchTokens   []string
	profileTokens []string
	missingSkills map[string]struct{}
}

type coachReviewDrops struct {
	Strengths          int
	Issues             int
	SkillGaps          int
	RewriteSuggestions int
}

func normalizeCoachReviewOutput(
	raw json.RawMessage,
	resume *ResumeDetail,
	recommendation *RecommendationResponse,
	profile *Profile,
) (json.RawMessage, error) {
	var output coachReviewOutput
	if err := json.Unmarshal(raw, &output); err != nil {
		return nil, err
	}
	index := buildCoachEvidenceIndex(resume, recommendation, profile)
	dropped := coachReviewDrops{}

	strengths := make([]coachReviewStrength, 0, len(output.Strengths))
	for _, item := range output.Strengths {
		if strings.TrimSpace(item.Title) == "" || !index.supportsResume(item.Evidence) {
			dropped.Strengths++
			continue
		}
		strengths = append(strengths, item)
	}

	issues := make([]coachReviewIssue, 0, len(output.Issues))
	for _, item := range output.Issues {
		item.Source = strings.ToLower(strings.TrimSpace(item.Source))
		if strings.TrimSpace(item.Title) == "" || strings.TrimSpace(item.Detail) == "" ||
			!isCoachSeverity(item.Severity) || !index.supportsSource(item.Evidence, item.Source) {
			dropped.Issues++
			continue
		}
		issues = append(issues, item)
	}

	skillGaps := make([]coachReviewSkillGap, 0, len(output.SkillGaps))
	for _, item := range output.SkillGaps {
		if strings.TrimSpace(item.Name) == "" || !isCoachSeverity(item.Importance) ||
			!index.isMissingSkill(item.Name) {
			dropped.SkillGaps++
			continue
		}
		skillGaps = append(skillGaps, item)
	}

	rewrites := make([]coachReviewRewrite, 0, len(output.RewriteSuggestions))
	for _, item := range output.RewriteSuggestions {
		if strings.TrimSpace(item.Section) == "" || strings.TrimSpace(item.Original) == "" ||
			strings.TrimSpace(item.Direction) == "" || !index.supportsResume(item.Original) ||
			!index.supportsAny(item.Evidence) {
			dropped.RewriteSuggestions++
			continue
		}
		rewrites = append(rewrites, item)
	}

	if output.NextActions == nil {
		output.NextActions = []coachReviewAction{}
	}
	if output.Limitations == nil {
		output.Limitations = []string{}
	}
	if note := coachReviewValidationNote(dropped); note != "" {
		output.Limitations = append(output.Limitations, note)
	}
	output.Strengths = strengths
	output.Issues = issues
	output.SkillGaps = skillGaps
	output.RewriteSuggestions = rewrites
	return json.Marshal(output)
}

func normalizeCoachPolishOutput(
	raw json.RawMessage,
	resume *ResumeDetail,
	recommendation *RecommendationResponse,
	profile *Profile,
	sectionKey, sectionText string,
) (json.RawMessage, error) {
	var output coachPolishOutput
	if err := json.Unmarshal(raw, &output); err != nil {
		return nil, err
	}
	output.Section = sectionKey
	output.Original = sectionText
	if strings.TrimSpace(output.Suggested) == "" {
		return nil, errCoachEmptyDraft
	}
	if !onlyKnownCoachNumbers(sectionText, output.Suggested) {
		return nil, errCoachNewNumber
	}
	index := buildCoachEvidenceIndex(resume, recommendation, profile)
	changes := make([]coachPolishChange, 0, len(output.Changes))
	for _, item := range output.Changes {
		if strings.TrimSpace(item.Type) == "" || strings.TrimSpace(item.Description) == "" ||
			!index.supportsResume(item.Evidence) {
			continue
		}
		changes = append(changes, item)
	}
	claims := make([]coachPolishClaim, 0, len(output.ClaimsToConfirm))
	for _, item := range output.ClaimsToConfirm {
		if strings.TrimSpace(item.Claim) == "" {
			continue
		}
		claims = append(claims, item)
	}
	output.Changes = changes
	output.ClaimsToConfirm = claims
	return json.Marshal(output)
}

func buildCoachEvidenceIndex(
	resume *ResumeDetail,
	recommendation *RecommendationResponse,
	profile *Profile,
) coachEvidenceIndex {
	index := coachEvidenceIndex{missingSkills: map[string]struct{}{}}
	resumeParts := make([]string, 0, 8)
	if resume != nil {
		resumeParts = append(resumeParts, resume.Text)
		sections := resumeSectionMap(resume)
		for _, text := range sections {
			resumeParts = append(resumeParts, text)
		}
		for _, skill := range resume.Skills {
			resumeParts = append(resumeParts, skill.Name, skill.Evidence, skill.Category)
		}
	}
	index.resume = normalizeCoachLine(strings.Join(resumeParts, "\n"))

	if recommendation != nil {
		for position, occupation := range recommendation.Occupations {
			if position >= 3 {
				break
			}
			index.matchTokens = append(index.matchTokens, normalizeCoachLine(occupation.Name))
			for _, skill := range occupation.MatchedSkills {
				index.matchTokens = append(index.matchTokens, normalizeCoachLine(skill.Name))
			}
			for _, skill := range occupation.MissingSkills {
				index.matchTokens = append(index.matchTokens, normalizeCoachLine(skill.Name))
				if name := normalizeCoachLine(skill.Name); name != "" {
					index.missingSkills[name] = struct{}{}
				}
			}
		}
	}

	if profile != nil {
		profileFields := []string{
			profile.Education, profile.School, profile.Major, profile.GraduationYear,
		}
		profileFields = append(profileFields, profile.TargetJobTypes...)
		profileFields = append(profileFields, profile.PreferredCities...)
		for _, field := range profileFields {
			if strings.TrimSpace(field) == "" {
				continue
			}
			index.profileTokens = append(index.profileTokens, normalizeCoachLine(field))
		}
	}
	return index
}

func (i coachEvidenceIndex) supportsResume(evidence string) bool {
	needle := normalizeCoachEvidence(evidence)
	return needle != "" && strings.Contains(i.resume, needle)
}

func (i coachEvidenceIndex) supportsSource(evidence, source string) bool {
	switch source {
	case "resume":
		return i.supportsResume(evidence)
	case "match":
		return i.supportsTokens(evidence, i.matchTokens)
	case "profile":
		return i.supportsTokens(evidence, i.profileTokens)
	default:
		return false
	}
}

func (i coachEvidenceIndex) supportsAny(evidence string) bool {
	return i.supportsResume(evidence) ||
		i.supportsTokens(evidence, i.matchTokens) ||
		i.supportsTokens(evidence, i.profileTokens)
}

func (i coachEvidenceIndex) supportsTokens(evidence string, tokens []string) bool {
	needle := normalizeCoachEvidence(evidence)
	if needle == "" {
		return false
	}
	for _, token := range tokens {
		if token != "" && strings.Contains(needle, token) {
			return true
		}
	}
	return false
}

func (i coachEvidenceIndex) isMissingSkill(name string) bool {
	_, ok := i.missingSkills[normalizeCoachLine(name)]
	return ok
}

func normalizeCoachEvidence(value string) string {
	trimmed := strings.TrimSpace(value)
	trimmed = strings.Trim(trimmed, "\"'“”‘’`")
	for _, prefix := range []string{"简历原文：", "原文：", "原句：", "证据：", "依据："} {
		if strings.HasPrefix(trimmed, prefix) {
			trimmed = strings.TrimSpace(strings.TrimPrefix(trimmed, prefix))
			break
		}
	}
	trimmed = strings.Trim(trimmed, "\"'“”‘’`")
	return normalizeCoachLine(trimmed)
}

func isCoachSeverity(value string) bool {
	switch value {
	case "high", "medium", "low":
		return true
	default:
		return false
	}
}

func coachReviewValidationNote(dropped coachReviewDrops) string {
	parts := make([]string, 0, 4)
	if dropped.Strengths > 0 {
		parts = append(parts, fmt.Sprintf("优势 %d 条", dropped.Strengths))
	}
	if dropped.Issues > 0 {
		parts = append(parts, fmt.Sprintf("问题 %d 条", dropped.Issues))
	}
	if dropped.SkillGaps > 0 {
		parts = append(parts, fmt.Sprintf("技能缺口 %d 条", dropped.SkillGaps))
	}
	if dropped.RewriteSuggestions > 0 {
		parts = append(parts, fmt.Sprintf("改写方向 %d 条", dropped.RewriteSuggestions))
	}
	if len(parts) == 0 {
		return ""
	}
	return "部分模型结果未通过引用或结构校验，已忽略（" + strings.Join(parts, "、") + "）。"
}

var coachNumericTokenPattern = regexp.MustCompile(`\d+(?:\.\d+)?%?`)

func onlyKnownCoachNumbers(original, suggested string) bool {
	allowed := coachNumericTokens(original)
	for token := range coachNumericTokens(suggested) {
		if _, ok := allowed[token]; !ok {
			return false
		}
	}
	return true
}

func coachNumericTokens(text string) map[string]struct{} {
	cleaned := coachDateRangePattern.ReplaceAllString(text, " ")
	cleaned = strings.NewReplacer(
		",", "", "，", "", " ", "", "\t", "", "\n", "", "\r", "",
		"％", "%",
		"０", "0", "１", "1", "２", "2", "３", "3", "４", "4",
		"５", "5", "６", "6", "７", "7", "８", "8", "９", "9",
	).Replace(cleaned)
	tokens := map[string]struct{}{}
	for _, token := range coachNumericTokenPattern.FindAllString(cleaned, -1) {
		tokens[token] = struct{}{}
	}
	return tokens
}
