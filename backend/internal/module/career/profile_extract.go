package career

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type profileDraft struct {
	Education      string         `json:"education"`
	School         string         `json:"school"`
	Major          string         `json:"major"`
	GraduationYear string         `json:"graduation_year"`
	Details        ProfileDetails `json:"details"`
}

func (h *Handler) ExtractDraft(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input struct {
		Consent bool `json:"consent"`
	}
	if c.ShouldBindJSON(&input) != nil || !input.Consent {
		response.Fail(c, badRequest("err.param", "请先授权本次提取"))
		return
	}
	ctx := c.Request.Context()
	resume, err := h.svc.GetResume(ctx, tenantID, userID, c.Param("id"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	draft, err := h.svc.extractDraft(ctx, tenantID, userID, resume.Text)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, draft)
}

func (s *Service) extractDraft(ctx context.Context, tenantID, userID, text string) (*profileDraft, error) {
	if s.coach == nil {
		return nil, errs.New(503, 50331, "err.career.coach_unavailable", "求职助手暂不可用，请检查模型配置", nil)
	}
	skill, schema, _, err := s.loadCoachSkill("resume-extract")
	if err != nil {
		return nil, err
	}
	if utf8.RuneCountInString(text) > coachResumeMaxRunes {
		return nil, badRequest("err.career.profile.extract_limit", "简历超过模型提取上限，请使用本地解析")
	}
	result, err := s.coach.RunScopedTurn(ctx, agentcontract.ScopedTurnInput{
		TenantID: tenantID, UserID: userID, TraceID: uuid.NewString(), Locale: "zh-CN", MaxTokens: 3200,
		Instruction: stripSkillFrontMatter(skill) + "\n" + schema,
		Messages:    []agentcontract.ScopedMessage{{Role: "user", Content: redactResumeContacts(text)}},
	})
	if err != nil {
		return nil, err
	}
	invalid := errs.New(502, 50230, "err.career.coach_invalid_response", "无法在简历原文中核对模型提取的信息", nil)
	if result == nil {
		return nil, invalid
	}
	raw, err := extractCoachJSON(result.Text, []string{"details"})
	var draft profileDraft
	if err != nil || json.Unmarshal(raw, &draft) != nil || !draft.grounded(text) {
		return nil, invalid
	}
	return &draft, nil
}

func (draft *profileDraft) grounded(text string) bool {
	details := &draft.Details
	details.Phone, details.Email = "", ""
	if _, allowed := allowedEducationLabels[draft.Education]; !allowed || !details.valid() || !bounded(128, &draft.School) || !bounded(64, &draft.Major) || (draft.GraduationYear != "" && !graduationYearPattern.MatchString(draft.GraduationYear)) {
		return false
	}
	fields := []string{draft.Education, draft.School, draft.Major, draft.GraduationYear, details.Name, details.City, details.Target, details.Summary, details.Skills, details.Awards}
	for _, entries := range [][]Experience{details.Work, details.Projects} {
		for _, entry := range entries {
			fields = append(fields, entry.Name, entry.Role, entry.Period, entry.Description, entry.Link)
		}
	}
	for _, account := range details.Social {
		fields = append(fields, account.Platform, account.Account)
	}
	found := false
	for _, value := range fields {
		if value == "" {
			continue
		}
		if !strings.Contains(text, value) {
			return false
		}
		found = true
	}
	return found
}
