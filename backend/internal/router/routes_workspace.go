package router

import "github.com/gin-gonic/gin"

func registerWorkspaceRoutes(rg *gin.RouterGroup, ctr *Container) {
	acc := ctr.Access

	// Authenticated user context, locale sync, and logout
	rg.GET("/auth/me", ctr.IAM.Me)
	rg.PATCH("/auth/locale", ctr.IAM.UpdateLocale)
	rg.POST("/auth/logout", ctr.IAM.Logout)
	rg.POST("/files/upload", acc.Require("workspace.chat.invoke"), ctr.File.Upload)
}
