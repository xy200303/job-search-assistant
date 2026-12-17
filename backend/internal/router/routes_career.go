package router

import "github.com/gin-gonic/gin"

// registerCareerRoutes mounts the student-facing career API.
func registerCareerRoutes(rg *gin.RouterGroup, ctr *Container) {
	acc := ctr.Access
	chats := rg.Group("/chats", acc.Require("career.coach.invoke"))
	chats.GET("", ctr.Career.Chat)
	withMessages := chats.Group("", acc.Require("career.job.read"))
	withMessages.GET("/:id", ctr.Career.Chat)
	withMessages.POST("", ctr.Career.Chat)
	withMessages.PATCH("/:id", ctr.Career.Chat)
	withMessages.PUT("/:id", ctr.Career.Chat)
	chats.DELETE("/:id", ctr.Career.Chat)
	withMessages.POST("/actions/:action_id/resolve", ctr.Agent.ResolveAction)
	files := withMessages.Group("/files", acc.Require("career.sandbox.invoke"))
	files.POST("", ctr.File.UploadSandboxFile)
	files.GET("", ctr.File.ListSandboxFiles)

	rg.GET("/profile", acc.Require("career.profile.read"), ctr.Career.GetProfile)
	rg.GET("/profile/photo", acc.Require("career.profile.read"), ctr.Career.ProfilePhoto)
	rg.PUT("/profile", acc.Require("career.profile.write"), ctr.Career.UpdateProfile)

	rg.GET("/resumes", acc.Require("career.resume.read"), ctr.Career.ListResumes)
	rg.POST("/resumes", acc.Require("career.resume.write"), ctr.Career.CreateResume)
	rg.GET("/resumes/:id", acc.Require("career.resume.read"), ctr.Career.GetResume)
	rg.POST("/resumes/:id/extract", acc.Require("career.resume.read"), acc.Require("career.coach.invoke"), ctr.Career.ExtractDraft)
	rg.GET("/resumes/:id/export.docx", acc.Require("career.resume.read"), ctr.Career.ExportResume)
	rg.PUT("/resumes/:id/skills", acc.Require("career.resume.write"), ctr.Career.UpdateResumeSkills)
	rg.POST("/resumes/:id/activate", acc.Require("career.resume.write"), ctr.Career.ActivateResume)
	rg.DELETE("/resumes/:id", acc.Require("career.resume.write"), ctr.Career.DeleteResume)

	rg.GET("/assessments/questions", acc.Require("career.assessment.read"), ctr.Career.GetAssessmentQuestions)
	rg.POST("/assessments", acc.Require("career.assessment.write"), ctr.Career.SubmitAssessment)
	rg.GET("/assessments/latest", acc.Require("career.assessment.read"), ctr.Career.LatestAssessment)

	rg.POST("/recommendations", acc.Require("career.recommendation.read"), ctr.Career.CreateRecommendation)
	rg.GET("/recommendations/latest", acc.Require("career.recommendation.read"), ctr.Career.LatestRecommendation)

	rg.GET("/network", acc.Require("career.network.read"), ctr.Career.GetNetwork)
	rg.GET("/occupations/:id", acc.Require("career.network.read"), ctr.Career.GetOccupation)
	rg.GET("/jobs", acc.Require("career.job.read"), ctr.Career.ListJobs)
	rg.GET("/jobs/:id", acc.Require("career.job.read"), ctr.Career.GetJob)
	rg.GET("/lexicon", acc.Require("career.job.read"), ctr.Career.GetLexicon)

	rg.POST("/coach/review", acc.Require("career.coach.invoke"), ctr.Career.CoachReview)
	rg.POST("/coach/polish", acc.Require("career.coach.invoke"), ctr.Career.CoachPolish)
	rg.GET("/coach/checks", acc.Require("career.coach.invoke"), ctr.Career.CoachChecks)
	rg.POST("/coach/runs/:id/apply", acc.Require("career.resume.write"), ctr.Career.ApplyCoachRun)
}
