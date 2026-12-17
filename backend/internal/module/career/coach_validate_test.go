package career

import (
	"encoding/json"
	"strings"
	"testing"
)

func validationFixtureResume(sectionText string) *ResumeDetail {
	return &ResumeDetail{
		ResumeSummary: ResumeSummary{ID: "resume-1", FileName: "resume.pdf", VersionNo: 1},
		Text:          "林青\n实习经历\n" + sectionText + "\n技能\nPython",
		Structured:    json.RawMessage(`{"sections":{"experience":` + mustJSONString(sectionText) + `}}`),
	}
}

func mustJSONString(value string) string {
	data, _ := json.Marshal(value)
	return string(data)
}

func TestCoachReviewValidationDropsUnsupportedClaims(t *testing.T) {
	resume := validationFixtureResume("使用 Python 进行数据分析")
	recommendation := &RecommendationResponse{
		Occupations: []OccupationRecommendation{
			{
				Name:          "数据分析师",
				MatchedSkills: []SkillRequirement{{Name: "Python"}},
				MissingSkills: []SkillRequirement{{Name: "SQL"}},
			},
		},
	}
	profile := &Profile{Education: "本科", TargetJobTypes: []string{"实习"}}
	raw := json.RawMessage(`{
		"summary":"总评",
		"strengths":[
			{"title":"Python 分析","evidence":"原文：“使用 Python 进行数据分析”"},
			{"title":"带队","evidence":"带领 10 人团队"}
		],
		"issues":[
			{"severity":"high","title":"缺少结果","detail":"没有量化结果","evidence":"使用 Python 进行数据分析","source":"resume"},
			{"severity":"medium","title":"匹配缺口","detail":"缺少 SQL","evidence":"来自匹配数据","source":"match"},
			{"severity":"medium","title":"匹配缺口","detail":"缺少 SQL","evidence":"匹配岗位数据分析师需要 SQL","source":"match"},
			{"severity":"medium","title":"学历","detail":"本科","evidence":"本科","source":"profile"},
			{"severity":"medium","title":"学历","detail":"硕士","evidence":"硕士","source":"profile"},
			{"severity":"urgent","title":"错误等级","detail":"无","evidence":"使用 Python 进行数据分析","source":"resume"}
		],
		"skill_gaps":[
			{"name":"SQL","importance":"high","source":"匹配结果"},
			{"name":"Rust","importance":"high","source":"匹配结果"}
		],
		"rewrite_suggestions":[
			{"section":"experience","original":"使用 Python 进行数据分析","direction":"写清分析过程","evidence":"使用 Python 进行数据分析"},
			{"section":"experience","original":"在腾讯实习","direction":"补造经历","evidence":"在腾讯实习"}
		],
		"next_actions":[{"action":"补充 SQL","rationale":"目标岗位需要"}],
		"limitations":["原有限制"]
	}`)
	normalized, err := normalizeCoachReviewOutput(raw, resume, recommendation, profile)
	if err != nil {
		t.Fatalf("normalizeCoachReviewOutput: %v", err)
	}
	var output coachReviewOutput
	if err := json.Unmarshal(normalized, &output); err != nil {
		t.Fatalf("normalized output is not JSON: %v", err)
	}
	if len(output.Strengths) != 1 || output.Strengths[0].Title != "Python 分析" {
		t.Fatalf("unexpected strengths: %+v", output.Strengths)
	}
	if len(output.Issues) != 3 {
		t.Fatalf("expected 3 grounded issues, got %+v", output.Issues)
	}
	for _, issue := range output.Issues {
		if issue.Evidence == "来自匹配数据" || issue.Evidence == "硕士" || issue.Severity == "urgent" {
			t.Fatalf("ungrounded issue survived validation: %+v", issue)
		}
	}
	if len(output.SkillGaps) != 1 || output.SkillGaps[0].Name != "SQL" {
		t.Fatalf("unexpected skill gaps: %+v", output.SkillGaps)
	}
	if len(output.RewriteSuggestions) != 1 {
		t.Fatalf("unexpected rewrite suggestions: %+v", output.RewriteSuggestions)
	}
	if len(output.Limitations) != 2 || !strings.Contains(output.Limitations[1], "优势 1 条") ||
		!strings.Contains(output.Limitations[1], "问题 3 条") ||
		!strings.Contains(output.Limitations[1], "技能缺口 1 条") ||
		!strings.Contains(output.Limitations[1], "改写方向 1 条") {
		t.Fatalf("missing validation note: %+v", output.Limitations)
	}
}

func TestCoachPolishValidationOverwritesOriginalAndFiltersChanges(t *testing.T) {
	sectionText := "使用 Python 清洗数据，效率提升 15%"
	resume := validationFixtureResume(sectionText)
	raw := json.RawMessage(`{
		"section":"header",
		"original":"旧原文",
		"suggested":"使用 Python 清洗数据，效率提升 15%，并输出分析报告。",
		"changes":[
			{"type":"润色","description":"保留原数据","evidence":"使用 Python 清洗数据"},
			{"type":"编造","description":"虚构报告","evidence":"虚构证据"}
		],
		"claims_to_confirm":[{"claim":"报告对象","reason":"原文未说明"}]
	}`)
	normalized, err := normalizeCoachPolishOutput(raw, resume, nil, nil, "experience", sectionText)
	if err != nil {
		t.Fatalf("normalizeCoachPolishOutput: %v", err)
	}
	var output coachPolishOutput
	if err := json.Unmarshal(normalized, &output); err != nil {
		t.Fatalf("normalized output is not JSON: %v", err)
	}
	if output.Section != "experience" || output.Original != sectionText {
		t.Fatalf("original section was not preserved: %+v", output)
	}
	if len(output.Changes) != 1 || output.Changes[0].Type != "润色" {
		t.Fatalf("unexpected changes: %+v", output.Changes)
	}
	if len(output.ClaimsToConfirm) != 1 {
		t.Fatalf("unexpected claims: %+v", output.ClaimsToConfirm)
	}
}

func TestCoachPolishRejectsNewNumbers(t *testing.T) {
	sectionText := "使用 Python 清洗数据，效率提升 15%"
	resume := validationFixtureResume(sectionText)
	raw := json.RawMessage(`{
		"section":"experience",
		"original":"旧原文",
		"suggested":"使用 Python 清洗数据，效率提升 30%。",
		"changes":[],
		"claims_to_confirm":[]
	}`)
	if _, err := normalizeCoachPolishOutput(raw, resume, nil, nil, "experience", sectionText); err == nil {
		t.Fatal("expected new number validation to reject the draft")
	}
}

func TestCoachNumberComparisonAllowsFormattingChanges(t *testing.T) {
	if !onlyKnownCoachNumbers(
		"负责 1,000 条数据，2026.03-2026.08",
		"负责 1000 条数据，2026年3月至2026年8月",
	) {
		t.Fatal("same values with formatting changes should be allowed")
	}
	if onlyKnownCoachNumbers("负责数据清洗", "负责数据清洗，效率提升 20%") {
		t.Fatal("new percentage must be rejected")
	}
}

func TestCoachEvidencePrefixAndQuotesAreAccepted(t *testing.T) {
	index := buildCoachEvidenceIndex(validationFixtureResume("使用 Python 进行数据分析"), nil, nil)
	if !index.supportsResume("原文：“使用 Python 进行数据分析”") {
		t.Fatal("quoted evidence with a wrapper label should be accepted")
	}
}
