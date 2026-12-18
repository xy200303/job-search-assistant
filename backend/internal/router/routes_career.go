package router

import (
	"net/http"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/resume"
	"github.com/gin-gonic/gin"
)

func registerCareerRoutes(api *gin.RouterGroup, c *Container, h *resume.Handler, atlas *career.Catalog) {
	api.GET("/career/network", c.Access.Require("workspace.chat.invoke"), atlas.Network(h))
	resumes := api.Group("/resumes", c.Access.Require("workspace.chat.invoke"))
	resumes.GET("", h.List)
	resumes.GET("/:id", h.Get)
	limit := func(ctx *gin.Context) { ctx.Request.Body = http.MaxBytesReader(ctx.Writer, ctx.Request.Body, 8<<20) }
	resumes.POST("/photo/enhance", limit, h.EnhancePhoto)
	resumes.POST("", limit, h.Save)
	resumes.PUT("/:id", limit, h.Save)
}
