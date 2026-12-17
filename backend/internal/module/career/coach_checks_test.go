package career

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestCoachChecksFindActionableResumeIssues(t *testing.T) {
	resume := &ResumeDetail{
		Structured: json.RawMessage(`{"sections":{
			"education":"2023.09-2027.06 某大学 本科",
			"experience":"2026.03-2026.08 某公司 实习生\n负责使用 Excel 整理用户反馈数据\n负责使用 Excel 整理用户反馈数据",
			"skills":"Python"
		}}`),
		Skills: []ResumeSkill{
			{Code: "python", Name: "Python", General: false, Confirmed: true},
			{Code: "sql", Name: "SQL", General: false, Confirmed: false},
		},
	}
	recommendation := &RecommendationResponse{
		Occupations: []OccupationRecommendation{
			{
				Name: "数据分析师",
				MissingSkills: []SkillRequirement{
					{Name: "SQL"},
				},
			},
		},
	}
	svc := &Service{}
	checks := svc.computeCoachChecks(resume, recommendation)
	codes := map[string]CoachRuleCheck{}
	for _, check := range checks {
		codes[check.Code] = check
	}
	for _, code := range []string{
		"experience_without_results",
		"duplicate_lines",
		"skills_without_experience",
		"unconfirmed_skills",
		"missing_target_skills",
	} {
		if _, ok := codes[code]; !ok {
			t.Fatalf("missing check %s in %+v", code, checks)
		}
	}
	if _, ok := codes["no_experience"]; ok {
		t.Fatal("experience exists, no_experience must not be reported")
	}
	if _, ok := codes["no_confirmed_skills"]; ok {
		t.Fatal("Python is confirmed, no_confirmed_skills must not be reported")
	}
	if codes["skills_without_experience"].Data["skills"].([]string)[0] != "Python" {
		t.Fatalf("unexpected skills_without_experience: %+v", codes["skills_without_experience"])
	}
	if codes["duplicate_lines"].Data["count"] != 1 {
		t.Fatalf("duplicate count = %v", codes["duplicate_lines"].Data["count"])
	}
}

func TestCoachChecksDetectMissingExperienceAndSkills(t *testing.T) {
	resume := &ResumeDetail{
		Structured: json.RawMessage(`{"sections":{"education":"本科"}}`),
	}
	checks := (&Service{}).computeCoachChecks(resume, nil)
	codes := map[string]bool{}
	for _, check := range checks {
		codes[check.Code] = true
	}
	if !codes["no_experience"] || !codes["no_confirmed_skills"] {
		t.Fatalf("expected experience and skill checks, got %+v", checks)
	}
}

func TestCoachResultNumberIgnoresDatesButKeepsOutcomes(t *testing.T) {
	if hasCoachResultNumber("2026.03-2026.08 某公司 实习生") {
		t.Fatal("date-only line must not count as a result number")
	}
	if !hasCoachResultNumber("- 流失率下降 15%") {
		t.Fatal("percentage result must count")
	}
	if !hasCoachResultNumber("- 模型 AUC 0.82") {
		t.Fatal("decimal outcome must count")
	}
}

func TestCoachTextMentionsAnyUsesASCIIBoundaries(t *testing.T) {
	if !coachTextMentionsAny(strings.ToLower("使用 AI 工具完成分析"), []string{"AI"}) {
		t.Fatal("expected AI mention")
	}
	if coachTextMentionsAny(strings.ToLower("training program"), []string{"AI"}) {
		t.Fatal("short ASCII alias must not match inside another word")
	}
	if !coachTextMentionsAny(strings.ToLower("负责数据分析"), []string{"数据分析"}) {
		t.Fatal("Chinese skill name should match")
	}
}
