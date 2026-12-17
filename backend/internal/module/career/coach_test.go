package career

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExtractCoachJSON(t *testing.T) {
	raw := "```json\n{\"summary\":\"ok\",\"limitations\":[]}\n```"
	got, err := extractCoachJSON(raw, []string{"summary", "limitations"})
	if err != nil {
		t.Fatalf("extractCoachJSON: %v", err)
	}
	var object map[string]json.RawMessage
	if err := json.Unmarshal(got, &object); err != nil {
		t.Fatalf("result is not JSON: %v", err)
	}
	if string(object["summary"]) != `"ok"` {
		t.Fatalf("unexpected summary: %s", object["summary"])
	}
	if _, err := extractCoachJSON(raw, []string{"summary", "missing_key"}); err == nil {
		t.Fatal("missing required key must fail")
	}
	if _, err := extractCoachJSON("not json", []string{"summary"}); err == nil {
		t.Fatal("non-JSON output must fail")
	}
}

func TestCoachPromptPayloadKeepsConfirmedSkillFlagsAndRedactsContacts(t *testing.T) {
	resume := &ResumeDetail{
		ResumeSummary: ResumeSummary{ID: "resume-1", FileName: "resume.pdf", VersionNo: 2},
		Text:          "电话 13800138000 邮箱 student@example.com；使用 Python 完成数据清洗。",
		Structured:    json.RawMessage(`{"sections":{"experience":"使用 Python 完成数据清洗。"}}`),
		Skills: []ResumeSkill{
			{Name: "Python", Category: "编程语言", Evidence: "使用 Python", Mastery: 1, Confirmed: true},
			{Name: "SQL", Category: "数据库", Evidence: "SQL", Mastery: 0.5, Confirmed: false},
		},
	}
	profile := &Profile{
		Education:       "本科",
		GraduationYear:  "2027",
		TargetJobTypes:  []string{"实习"},
		PreferredCities: []string{"深圳"},
	}
	recommendation := &RecommendationResponse{
		Mode: "full",
		Occupations: []OccupationRecommendation{
			{
				Name:          "数据分析师",
				Score:         80,
				MatchedSkills: []SkillRequirement{{Name: "Python"}},
				MissingSkills: []SkillRequirement{{Name: "SQL"}},
			},
			{Name: "第二个方向"},
			{Name: "第三个方向"},
			{Name: "第四个方向"},
		},
	}
	payload := buildCoachPayload("review", resume, profile, recommendation, nil, nil)
	if strings.Contains(payload.Resume.Text, "13800138000") || strings.Contains(payload.Resume.Text, "student@example.com") {
		t.Fatalf("contact details must be redacted: %q", payload.Resume.Text)
	}
	if len(payload.Resume.Skills) != 2 || !payload.Resume.Skills[0].Confirmed || payload.Resume.Skills[1].Confirmed {
		t.Fatalf("confirmed skill flags were not preserved: %+v", payload.Resume.Skills)
	}
	if payload.Recommendation == nil || len(payload.Recommendation.Occupations) != 3 {
		t.Fatalf("recommendation summary should be capped at three occupations: %+v", payload.Recommendation)
	}
	if len(payload.Recommendation.Occupations[0].MatchedSkills) != 1 {
		t.Fatalf("matched skills were not summarized")
	}
}

func TestCoachSectionMapAndTruncation(t *testing.T) {
	resume := &ResumeDetail{Structured: json.RawMessage(`{"sections":{"experience":"实习经历","education":"教育背景"}}`)}
	sections := resumeSectionMap(resume)
	if sections["experience"] != "实习经历" || sections["education"] != "教育背景" {
		t.Fatalf("unexpected sections: %+v", sections)
	}
	truncated, wasTruncated := truncateRunes("一二三四五", 3)
	if !wasTruncated || truncated != "一二三" {
		t.Fatalf("unexpected truncation: %q %v", truncated, wasTruncated)
	}
}

func TestLoadCoachSkillAndInstruction(t *testing.T) {
	root := t.TempDir()
	skillDir := filepath.Join(root, "resume-review")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: resume-review\nversion: v9\n---\n# 诊断\n只输出 JSON。"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "output.schema.json"), []byte(`{"type":"object"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	svc := &Service{skillsDir: root}
	skillMD, schemaJSON, version, err := svc.loadCoachSkill("resume-review")
	if err != nil {
		t.Fatalf("loadCoachSkill: %v", err)
	}
	if version != "v9" {
		t.Fatalf("skill version = %q", version)
	}
	instruction := buildCoachInstruction(skillMD, schemaJSON, "review")
	if !strings.Contains(instruction, "只输出 JSON") || !strings.Contains(instruction, `{"type":"object"}`) {
		t.Fatal("instruction must include skill body and output schema")
	}
	if strings.Contains(instruction, "version: v9") {
		t.Fatal("front matter should not be forwarded")
	}
	if !strings.Contains(instruction, "不调用工具") {
		t.Fatal("instruction must forbid tool use")
	}
	if !strings.Contains(instruction, "rule_checks") {
		t.Fatal("instruction must explain deterministic rule checks")
	}
	if !strings.Contains(instruction, "source 为 match") || !strings.Contains(instruction, "claims_to_confirm") {
		t.Fatal("instruction must explain source evidence and claim constraints")
	}
}

func TestCoachPromptCarriesRuleChecks(t *testing.T) {
	resume := &ResumeDetail{
		ResumeSummary: ResumeSummary{ID: "resume-1", FileName: "resume.pdf", VersionNo: 1},
		Structured:    json.RawMessage(`{"sections":{"education":"本科"}}`),
	}
	checks := (&Service{}).computeCoachChecks(resume, nil)
	payload := buildCoachPayload("review", resume, &Profile{}, nil, nil, checks)
	if len(payload.RuleChecks) == 0 {
		t.Fatal("rule checks were not added to the prompt payload")
	}
	found := false
	for _, check := range payload.RuleChecks {
		if check.Code == "no_experience" && strings.Contains(check.Description, "没有识别到") {
			found = true
		}
	}
	if !found {
		t.Fatalf("no_experience rule check not described in prompt: %+v", payload.RuleChecks)
	}
}

func TestCoachPromptOmitsStaleRecommendation(t *testing.T) {
	resume := &ResumeDetail{
		ResumeSummary: ResumeSummary{ID: "resume-1", FileName: "resume.pdf", VersionNo: 2},
		Structured:    json.RawMessage(`{"sections":{"education":"本科"}}`),
	}
	recommendation := &RecommendationResponse{
		IsStale: true,
		Occupations: []OccupationRecommendation{
			{Name: "数据分析师"},
		},
	}
	payload := buildCoachPayload("review", resume, &Profile{}, recommendation, nil, nil)
	if payload.Recommendation != nil {
		t.Fatalf("stale recommendation must not be sent to the model: %+v", payload.Recommendation)
	}
	found := false
	for _, note := range payload.Notes {
		if strings.Contains(note, "旧版简历") {
			found = true
		}
	}
	if !found {
		t.Fatalf("stale recommendation note missing: %+v", payload.Notes)
	}
}

func TestApplySectionToStructuredPreservesOtherFields(t *testing.T) {
	structured := json.RawMessage(`{"contact":{"phone":"x"},"sections":{"experience":"旧经历","education":"教育经历"}}`)
	updated, sections, err := applySectionToStructured(structured, "experience", "新的经历")
	if err != nil {
		t.Fatalf("applySectionToStructured: %v", err)
	}
	if sections["experience"] != "新的经历" || sections["education"] != "教育经历" {
		t.Fatalf("unexpected sections: %+v", sections)
	}
	var root struct {
		Contact  map[string]string `json:"contact"`
		Sections map[string]string `json:"sections"`
	}
	if err := json.Unmarshal(updated, &root); err != nil {
		t.Fatalf("result is not JSON: %v", err)
	}
	if root.Contact["phone"] != "x" || root.Sections["experience"] != "新的经历" {
		t.Fatalf("unexpected updated structured result: %+v", root)
	}
}

func TestRenderStructuredResumeTextUsesOrderedHeadings(t *testing.T) {
	text := renderStructuredResumeText(map[string]string{
		"skills":     "Python",
		"experience": "实习经历",
		"header":     "姓名 电话",
		"projects":   "项目经历",
		"custom":     "自定义段落",
	})
	if !strings.HasPrefix(text, "姓名 电话") {
		t.Fatalf("header must be first: %q", text)
	}
	if !strings.Contains(text, "实习与工作\n实习经历") {
		t.Fatalf("experience heading missing or duplicated: %q", text)
	}
	if !strings.Contains(text, "项目经历\n项目经历") {
		t.Fatalf("projects heading missing: %q", text)
	}
	if !strings.Contains(text, "自定义段落") {
		t.Fatalf("extra section dropped: %q", text)
	}
}
