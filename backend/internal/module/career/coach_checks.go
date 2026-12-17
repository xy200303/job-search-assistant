package career

import (
	"context"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

type CoachRuleCheck struct {
	Code     string         `json:"code"`
	Severity string         `json:"severity"`
	Evidence string         `json:"evidence,omitempty"`
	Data     map[string]any `json:"data,omitempty"`
}

type CoachChecksResponse struct {
	ResumeID      string           `json:"resume_id"`
	ResumeVersion int              `json:"resume_version"`
	Checks        []CoachRuleCheck `json:"checks"`
}

type coachPromptCheck struct {
	Code        string `json:"code"`
	Severity    string `json:"severity"`
	Description string `json:"description"`
	Evidence    string `json:"evidence,omitempty"`
}

var (
	coachDateRangePattern = regexp.MustCompile(`(?:(?:19|20)\d{2}\s*[./年-]\s*(?:0?[1-9]|1[0-2])(?:\s*[./月-]\s*(?:0?[1-9]|[12]\d|3[01])\b)?)|(?:(?:19|20)\d{2}\b)`)
	coachDigitPattern     = regexp.MustCompile(`\d`)
)

func (s *Service) CoachChecks(
	ctx context.Context,
	tenantID, userID, resumeID string,
) (*CoachChecksResponse, error) {
	resume, err := s.resolveCoachResume(ctx, tenantID, userID, resumeID)
	if err != nil {
		return nil, err
	}
	recommendation, err := s.LatestRecommendation(ctx, tenantID, userID)
	if err != nil {
		return nil, err
	}
	checks := s.computeCoachChecks(resume, recommendation)
	return &CoachChecksResponse{
		ResumeID:      resume.ID,
		ResumeVersion: resume.VersionNo,
		Checks:        checks,
	}, nil
}

func (s *Service) computeCoachChecks(
	resume *ResumeDetail,
	recommendation *RecommendationResponse,
) []CoachRuleCheck {
	checks := make([]CoachRuleCheck, 0, 6)
	if recommendation != nil && recommendation.IsStale {
		recommendation = nil
	}
	sections := resumeSectionMap(resume)
	experienceText := strings.TrimSpace(strings.Join([]string{sections["experience"], sections["projects"]}, "\n"))

	confirmedProfessional := 0
	unconfirmed := 0
	for _, skill := range resume.Skills {
		if !skill.Confirmed {
			unconfirmed++
			continue
		}
		if !skill.General {
			confirmedProfessional++
		}
	}

	if strings.TrimSpace(experienceText) == "" {
		checks = append(checks, CoachRuleCheck{
			Code:     "no_experience",
			Severity: "high",
		})
	} else {
		if !hasCoachResultNumber(experienceText) {
			checks = append(checks, CoachRuleCheck{
				Code:     "experience_without_results",
				Severity: "medium",
			})
		}
		if duplicates := findDuplicateCoachLines(experienceText); len(duplicates) > 0 {
			checks = append(checks, CoachRuleCheck{
				Code:     "duplicate_lines",
				Severity: "low",
				Evidence: duplicates[0],
				Data: map[string]any{
					"count": len(duplicates),
				},
			})
		}
	}

	if confirmedProfessional == 0 {
		checks = append(checks, CoachRuleCheck{
			Code:     "no_confirmed_skills",
			Severity: "high",
		})
	} else if strings.TrimSpace(experienceText) != "" {
		names := s.professionalSkillsWithoutExperience(resume, experienceText)
		if len(names) > 0 {
			checks = append(checks, CoachRuleCheck{
				Code:     "skills_without_experience",
				Severity: "medium",
				Data: map[string]any{
					"skills": names,
				},
			})
		}
	}

	if unconfirmed > 0 {
		checks = append(checks, CoachRuleCheck{
			Code:     "unconfirmed_skills",
			Severity: "low",
			Data: map[string]any{
				"count": unconfirmed,
			},
		})
	}

	if recommendation != nil && len(recommendation.Occupations) > 0 {
		top := recommendation.Occupations[0]
		names := make([]string, 0, len(top.MissingSkills))
		for _, skill := range top.MissingSkills {
			names = append(names, skill.Name)
		}
		if len(names) > 0 {
			checks = append(checks, CoachRuleCheck{
				Code:     "missing_target_skills",
				Severity: "medium",
				Data: map[string]any{
					"occupation": top.Name,
					"skills":     names,
				},
			})
		}
	}

	sort.SliceStable(checks, func(i, j int) bool {
		left := coachSeverityRank(checks[i].Severity)
		right := coachSeverityRank(checks[j].Severity)
		if left != right {
			return left < right
		}
		return checks[i].Code < checks[j].Code
	})
	return checks
}

func (s *Service) professionalSkillsWithoutExperience(
	resume *ResumeDetail,
	experienceText string,
) []string {
	lowerText := strings.ToLower(experienceText)
	names := make([]string, 0, 8)
	seen := map[string]struct{}{}
	cat := s.Catalog()
	for _, skill := range resume.Skills {
		if !skill.Confirmed || skill.General {
			continue
		}
		terms := []string{skill.Name}
		if cat != nil {
			if catalogSkill, ok := cat.Skill(skill.Code); ok {
				terms = append(terms, catalogSkill.Aliases...)
			}
		}
		if !coachTextMentionsAny(lowerText, terms) {
			if _, ok := seen[skill.Name]; ok {
				continue
			}
			seen[skill.Name] = struct{}{}
			names = append(names, skill.Name)
			if len(names) >= 8 {
				break
			}
		}
	}
	return names
}

func coachTextMentionsAny(lowerText string, terms []string) bool {
	for _, term := range terms {
		term = strings.ToLower(strings.TrimSpace(term))
		if utf8.RuneCountInString(term) < 2 {
			continue
		}
		start := 0
		for {
			index := strings.Index(lowerText[start:], term)
			if index < 0 {
				break
			}
			position := start + index
			end := position + len(term)
			leftOK := true
			rightOK := true
			if isCoachASCIIAlphaNum(lowerText[position]) && position > 0 && isCoachASCIIAlphaNum(lowerText[position-1]) {
				leftOK = false
			}
			if isCoachASCIIAlphaNum(lowerText[end-1]) && end < len(lowerText) && isCoachASCIIAlphaNum(lowerText[end]) {
				rightOK = false
			}
			if leftOK && rightOK {
				return true
			}
			start = position + 1
		}
	}
	return false
}

func isCoachASCIIAlphaNum(value byte) bool {
	return (value >= 'a' && value <= 'z') || (value >= 'A' && value <= 'Z') || (value >= '0' && value <= '9')
}

func hasCoachResultNumber(text string) bool {
	for _, line := range strings.Split(text, "\n") {
		cleaned := strings.TrimSpace(line)
		if cleaned == "" {
			continue
		}
		cleaned = coachDateRangePattern.ReplaceAllString(cleaned, " ")
		if coachDigitPattern.MatchString(cleaned) {
			return true
		}
	}
	return false
}

func findDuplicateCoachLines(text string) []string {
	seen := map[string]struct{}{}
	duplicates := make([]string, 0)
	for _, line := range strings.Split(text, "\n") {
		original := strings.TrimSpace(line)
		normalized := normalizeCoachLine(original)
		if utf8.RuneCountInString(normalized) < 10 {
			continue
		}
		if _, ok := seen[normalized]; ok {
			duplicates = append(duplicates, original)
			continue
		}
		seen[normalized] = struct{}{}
	}
	return duplicates
}

func normalizeCoachLine(line string) string {
	var builder strings.Builder
	for _, char := range line {
		if unicode.IsLetter(char) || unicode.IsNumber(char) {
			builder.WriteRune(unicode.ToLower(char))
		}
	}
	return builder.String()
}

func coachSeverityRank(severity string) int {
	switch severity {
	case "high":
		return 0
	case "medium":
		return 1
	case "low":
		return 2
	default:
		return 3
	}
}

func coachRuleChecksForPrompt(checks []CoachRuleCheck) []coachPromptCheck {
	prompts := make([]coachPromptCheck, 0, len(checks))
	for _, check := range checks {
		prompts = append(prompts, coachPromptCheck{
			Code:        check.Code,
			Severity:    check.Severity,
			Description: coachRuleCheckPromptDescription(check),
			Evidence:    check.Evidence,
		})
	}
	return prompts
}

func coachRuleCheckPromptDescription(check CoachRuleCheck) string {
	switch check.Code {
	case "no_experience":
		return "没有识别到实习、工作或项目段落。"
	case "no_confirmed_skills":
		return "没有已确认的专业技能。"
	case "unconfirmed_skills":
		return fmt.Sprintf("还有 %v 项技能尚未确认。", check.Data["count"])
	case "experience_without_results":
		return "实习或项目描述中没有识别到除日期外的数字结果。"
	case "duplicate_lines":
		return fmt.Sprintf("实习或项目描述中检测到 %v 处重复表达。", check.Data["count"])
	case "skills_without_experience":
		return "以下专业技能没有在实习或项目段落中出现：" + coachDataStrings(check.Data["skills"], "、")
	case "missing_target_skills":
		return fmt.Sprintf(
			"当前最高匹配岗位类型「%v」的高频要求中，以下技能尚未在简历中体现：%v。",
			check.Data["occupation"],
			coachDataStrings(check.Data["skills"], "、"),
		)
	default:
		return check.Code
	}
}

func coachDataStrings(value any, separator string) string {
	items, ok := value.([]string)
	if !ok {
		return ""
	}
	return strings.Join(items, separator)
}
