package career

import (
	"strconv"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	rc "gitee.com/etvec/aether-pm-hub/backend/internal/module/career/contract"
	fc "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

type ResumeHandler struct {
	Advise  PhotoAdvisor
	Files   fc.Service
	Access  *middleware.Access
	Service rc.Resumes
}

func (h *ResumeHandler) actor(c *gin.Context) (string, string, bool) {
	tenant, err := h.Access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return "", "", false
	}
	p, ok := middleware.GetPrincipal(c)
	if !ok || p.UserID == "" {
		response.Fail(c, errs.ErrUnauthorized)
		return "", "", false
	}
	c.Header("Cache-Control", "private, no-store")
	return tenant, p.UserID, true
}
func (h *ResumeHandler) List(c *gin.Context) {
	tenant, user, ok := h.actor(c)
	if !ok {
		return
	}
	offset, err := strconv.Atoi(c.DefaultQuery("offset", "0"))
	if err != nil {
		response.Fail(c, invalidResume)
		return
	}
	list, err := h.Service.List(c.Request.Context(), tenant, user, offset)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, list)
}
func (h *ResumeHandler) Get(c *gin.Context) {
	tenant, user, ok := h.actor(c)
	if !ok {
		return
	}
	item, err := h.Service.Get(c.Request.Context(), tenant, user, c.Param("id"), c.Query("confirmed") == "true")
	if err == nil && item.PhotoFileID != "" {
		_, data, readErr := h.Files.ReadFile(c.Request.Context(), tenant, user, item.PhotoFileID)
		if readErr != nil {
			response.Fail(c, readErr)
			return
		}
		item.Photo = photoURL(data)
	}
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, item)
}
func (h *ResumeHandler) Save(c *gin.Context) {
	tenant, user, ok := h.actor(c)
	if !ok {
		return
	}
	var in rc.ResumeInput
	if c.ShouldBindJSON(&in) != nil {
		response.Fail(c, invalidResume)
		return
	}
	item, err := h.Service.Save(c.Request.Context(), tenant, user, c.Param("id"), in, false)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, item)
}
