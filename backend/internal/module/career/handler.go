package career

import (
	"errors"
	"io"
	"net/http"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

type Handler struct {
	svc    *Service
	access *middleware.Access
}

func NewHandler(svc *Service, access *middleware.Access) *Handler {
	return &Handler{svc: svc, access: access}
}

func (h *Handler) actor(c *gin.Context) (tenantID, userID string, err error) {
	tenantID, err = h.access.TenantID(c)
	if err != nil {
		return "", "", err
	}
	principal, ok := middleware.GetPrincipal(c)
	if !ok || principal.UserID == "" {
		return "", "", errs.ErrUnauthorized
	}
	return tenantID, principal.UserID, nil
}

func (h *Handler) GetProfile(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	profile, err := h.svc.GetProfile(c.Request.Context(), tenantID, userID)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, profile)
}

func (h *Handler) UpdateProfile(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input ProfileUpdate
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4<<20)
	if err := c.ShouldBindJSON(&input); err != nil {
		response.Fail(c, badRequest("err.param", "学生资料格式不正确"))
		return
	}
	profile, err := h.svc.UpdateProfile(c.Request.Context(), tenantID, userID, input)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, profile)
}

func (h *Handler) ListResumes(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	resumes, err := h.svc.ListResumes(c.Request.Context(), tenantID, userID)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, resumes)
}

func (h *Handler) GetResume(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	resume, err := h.svc.GetResume(c.Request.Context(), tenantID, userID, c.Param("id"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, resume)
}

func (h *Handler) CreateResume(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	contentType := strings.ToLower(c.ContentType())
	var resume *ResumeDetail
	if strings.HasPrefix(contentType, "multipart/form-data") {
		header, formErr := c.FormFile("file")
		if formErr != nil {
			response.Fail(c, badRequest("err.career.resume.no_file", "请选择要上传的简历文件"))
			return
		}
		if header.Size > maxResumeBytes {
			response.Fail(c, errs.New(413, 41330, "err.career.resume.too_large", "简历文件不能超过 10MB", nil))
			return
		}
		file, openErr := header.Open()
		if openErr != nil {
			response.Fail(c, internalError(openErr))
			return
		}
		defer file.Close()
		data, readErr := io.ReadAll(io.LimitReader(file, maxResumeBytes+1))
		if readErr != nil {
			response.Fail(c, internalError(readErr))
			return
		}
		resume, err = h.svc.CreateResumeFromUpload(
			c.Request.Context(),
			tenantID,
			userID,
			header.Filename,
			header.Header.Get("Content-Type"),
			data,
		)
	} else {
		var input struct {
			Text string `json:"text"`
		}
		bindErr := c.ShouldBindJSON(&input)
		if bindErr != nil {
			response.Fail(c, badRequest("err.param", "请上传简历文件或粘贴简历文本"))
			return
		}
		resume, err = h.svc.CreateResumeFromText(c.Request.Context(), tenantID, userID, input.Text)
	}
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, resume)
}

func (h *Handler) UpdateResumeSkills(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input struct {
		Skills []ResumeSkillUpdate `json:"skills"`
	}
	if err := c.ShouldBindJSON(&input); err != nil {
		response.Fail(c, badRequest("err.param", "技能列表格式不正确"))
		return
	}
	resume, err := h.svc.UpdateResumeSkills(
		c.Request.Context(), tenantID, userID, c.Param("id"), input.Skills,
	)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, resume)
}

func (h *Handler) GetAssessmentQuestions(c *gin.Context) {
	response.OK(c, AssessmentQuestions())
}

func (h *Handler) SubmitAssessment(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input struct {
		Answers map[string]int `json:"answers"`
	}
	if err := c.ShouldBindJSON(&input); err != nil {
		response.Fail(c, badRequest("err.param", "测评答案格式不正确"))
		return
	}
	result, err := h.svc.SubmitAssessment(c.Request.Context(), tenantID, userID, input.Answers)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) LatestAssessment(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	result, err := h.svc.LatestAssessment(c.Request.Context(), tenantID, userID)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) CreateRecommendation(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input RecommendationRequest
	if bindErr := c.ShouldBindJSON(&input); bindErr != nil && !errors.Is(bindErr, io.EOF) {
		response.Fail(c, badRequest("err.param", "推荐请求格式不正确"))
		return
	}
	result, err := h.svc.CreateRecommendation(c.Request.Context(), tenantID, userID, input)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) LatestRecommendation(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	result, err := h.svc.LatestRecommendation(c.Request.Context(), tenantID, userID)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) CoachReview(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input CoachReviewRequest
	if bindErr := c.ShouldBindJSON(&input); bindErr != nil {
		response.Fail(c, badRequest("err.param", "求职助手请求格式不正确"))
		return
	}
	result, err := h.svc.ReviewResume(c.Request.Context(), tenantID, userID, input)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) CoachPolish(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var input CoachPolishRequest
	if bindErr := c.ShouldBindJSON(&input); bindErr != nil {
		response.Fail(c, badRequest("err.param", "求职助手请求格式不正确"))
		return
	}
	result, err := h.svc.PolishResumeSection(c.Request.Context(), tenantID, userID, input)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) ApplyCoachRun(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	resume, err := h.svc.ApplyCoachRun(c.Request.Context(), tenantID, userID, c.Param("id"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, resume)
}

func (h *Handler) CoachChecks(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	result, err := h.svc.CoachChecks(c.Request.Context(), tenantID, userID, strings.TrimSpace(c.Query("resume_id")))
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) ActivateResume(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	result, err := h.svc.ActivateResume(c.Request.Context(), tenantID, userID, c.Param("id"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) DeleteResume(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	result, err := h.svc.DeleteResume(c.Request.Context(), tenantID, userID, c.Param("id"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) ExportResume(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	export, err := h.svc.ExportResume(c.Request.Context(), tenantID, userID, c.Param("id"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	c.Header("Content-Type", export.ContentType)
	c.Header("Content-Disposition", `attachment; filename="`+export.FileName+`"`)
	c.Header("Cache-Control", "no-store")
	c.Data(http.StatusOK, export.ContentType, export.Data)
}

func (h *Handler) AdminCareerSummary(c *gin.Context) {
	tenantID, _, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	summary, err := h.svc.AdminCareerSummary(c.Request.Context(), tenantID)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, summary)
}

func (h *Handler) AdminNetworkVersions(c *gin.Context) {
	if _, _, err := h.actor(c); err != nil {
		response.Fail(c, err)
		return
	}
	versions, err := h.svc.ListNetworkVersions()
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, versions)
}

func (h *Handler) AdminPublishNetworkVersion(c *gin.Context) {
	if _, _, err := h.actor(c); err != nil {
		response.Fail(c, err)
		return
	}
	versions, err := h.svc.PublishNetworkVersion(c.Param("version"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, versions)
}

func (h *Handler) AdminLexicon(c *gin.Context) {
	if _, _, err := h.actor(c); err != nil {
		response.Fail(c, err)
		return
	}
	cat := h.svc.Catalog()
	if cat == nil {
		response.Fail(c, catalogUnavailable())
		return
	}
	skills := cat.Skills()
	items := make([]lexiconSkill, 0, len(skills))
	for _, skill := range skills {
		items = append(items, lexiconSkill{
			Code:     skill.Code,
			Name:     skill.Name,
			Category: skill.Category,
			General:  skill.General,
		})
	}
	response.OK(c, gin.H{
		"version": cat.Manifest().Lexicon.Version,
		"skills":  items,
	})
}

func (h *Handler) AdminCareerImports(c *gin.Context) {
	tenantID, _, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	var query response.PageQuery
	_ = c.ShouldBindQuery(&query)
	query.Normalize()
	jobs, total, err := h.svc.ListCareerImports(
		c.Request.Context(),
		tenantID,
		query.Offset(),
		query.PageSize,
	)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, response.PageOf(query, jobs, total))
}

func (h *Handler) AdminStartCareerImport(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	header, formErr := c.FormFile("file")
	if formErr != nil {
		response.Fail(c, badRequest("err.career.admin.import_no_file", "请选择 .xlsx 招聘数据文件"))
		return
	}
	if header.Size > maxCareerImportBytes {
		response.Fail(c, errs.New(http.StatusRequestEntityTooLarge, 41332, "err.career.admin.import_too_large", "招聘数据文件不能超过 64MB", nil))
		return
	}
	file, openErr := header.Open()
	if openErr != nil {
		response.Fail(c, internalError(openErr))
		return
	}
	defer file.Close()
	data, readErr := io.ReadAll(io.LimitReader(file, maxCareerImportBytes+1))
	if readErr != nil {
		response.Fail(c, internalError(readErr))
		return
	}
	if len(data) > maxCareerImportBytes {
		response.Fail(c, errs.New(http.StatusRequestEntityTooLarge, 41332, "err.career.admin.import_too_large", "招聘数据文件不能超过 64MB", nil))
		return
	}
	job, err := h.svc.StartCareerImport(
		c.Request.Context(),
		tenantID,
		userID,
		header.Filename,
		strings.TrimSpace(c.PostForm("version")),
		data,
	)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, job)
}
