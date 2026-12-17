package router

import "github.com/gin-gonic/gin"

// registerWorkspaceRoutes mounts authenticated session & 5 WorkBuddy foreground workspace modules.
func registerWorkspaceRoutes(rg *gin.RouterGroup, ctr *Container) {
	acc := ctr.Access

	// Authenticated user context, locale sync, and logout
	rg.GET("/auth/me", ctr.IAM.Me)
	rg.PATCH("/auth/locale", ctr.IAM.UpdateLocale)
	rg.POST("/auth/logout", ctr.IAM.Logout)

	// Models, Projects (Groups), Sessions & Real-time Streaming Responses
	rg.GET("/models", acc.Require("workspace.chat.invoke"), ctr.Gateway.ListWorkspaceModels)
	rg.GET("/projects", acc.Require("workspace.project.read"), ctr.Agent.ListProjects)
	rg.POST("/projects", acc.Require("workspace.project.write"), ctr.Agent.CreateProject)
	rg.PUT("/projects/:id", acc.Require("workspace.project.write"), ctr.Agent.UpdateProject)
	rg.GET("/sessions", acc.Require("workspace.project.read"), ctr.Agent.ListSessions)
	rg.PATCH("/sessions/:id", acc.Require("workspace.project.write"), ctr.Agent.PatchSession)
	rg.DELETE("/sessions/:id", acc.Require("workspace.project.write"), ctr.Agent.DeleteSession)
	rg.POST("/sessions/:id/actions/:action_id/resolve", acc.Require("workspace.chat.invoke"), ctr.Agent.ResolveAction)
	rg.POST("/responses", acc.Require("workspace.chat.invoke"), ctr.Agent.StreamResponses)

	// Assistant (WeChat / Enterprise WeChat channels & push delivery policies)
	rg.GET("/assistants/channels", acc.Require("workspace.assistant.manage"), ctr.Assistant.ListChannels)
	rg.POST("/assistants/channels", acc.Require("workspace.assistant.manage"), ctr.Assistant.CreateChannel)
	rg.PATCH("/assistants/channels/:id", acc.Require("workspace.assistant.manage"), ctr.Assistant.ToggleChannel)
	rg.POST("/assistants/channels/:id/test", acc.Require("workspace.assistant.manage"), ctr.Assistant.TestChannel)
	rg.DELETE("/assistants/channels/:id", acc.Require("workspace.assistant.manage"), ctr.Assistant.DeleteChannel)
	rg.GET("/assistants/policies", acc.Require("workspace.assistant.manage"), ctr.Assistant.GetPolicies)
	rg.PUT("/assistants/policies", acc.Require("workspace.assistant.manage"), ctr.Assistant.UpdatePolicies)

	// Connectors, Real MCP Probe/Manage, Personal Legacy Credentials Vault, Event Rules & Desktop Devices
	rg.GET("/connectors", acc.Require("workspace.connector.read"), ctr.MCPHub.ListWorkspaceConnectors)
	rg.POST("/connectors", acc.Require("tenant.connector.manage"), ctr.MCPHub.RegisterConnector)
	rg.PATCH("/connectors/:id", acc.Require("tenant.connector.manage"), ctr.MCPHub.ToggleConnector)
	rg.POST("/connectors/:id/probe", acc.Require("workspace.connector.read"), ctr.MCPHub.ProbeConnector)
	rg.DELETE("/connectors/:id", acc.Require("tenant.connector.manage"), ctr.MCPHub.DeleteConnector)
	rg.POST("/connectors/:id/credentials", acc.Require("workspace.connector.read"), ctr.MCPHub.BindPersonalCredential)
	rg.DELETE("/connectors/:id/credentials", acc.Require("workspace.connector.read"), ctr.MCPHub.UnbindPersonalCredential)
	rg.GET("/connectors/event-rules", acc.Require("workspace.connector.read"), ctr.MCPHub.ListEventRules)
	rg.GET("/connectors/devices", acc.Require("workspace.connector.read"), ctr.MCPHub.ListDesktopDevices)

	// 7x24 Proactive Event Inbox & One-Click Simulation
	rg.GET("/events/inbox", acc.Require("workspace.project.read"), ctr.EventHub.ListInbox)
	rg.POST("/events/simulate", acc.Require("workspace.connector.read"), ctr.EventHub.SimulateEvent)

	// Scheduled Tasks (Real Cron + Run Now + Execution History)
	rg.GET("/scheduled-tasks", acc.Require("workspace.scheduler.manage"), ctr.Scheduler.ListTasks)
	rg.POST("/scheduled-tasks", acc.Require("workspace.scheduler.manage"), ctr.Scheduler.CreateTask)
	rg.PATCH("/scheduled-tasks/:id", acc.Require("workspace.scheduler.manage"), ctr.Scheduler.ToggleTask)
	rg.DELETE("/scheduled-tasks/:id", acc.Require("workspace.scheduler.manage"), ctr.Scheduler.DeleteTask)
	rg.POST("/scheduled-tasks/:id/run", acc.Require("workspace.scheduler.manage"), ctr.Scheduler.RunTaskNow)
	rg.GET("/scheduled-tasks/:id/runs", acc.Require("workspace.scheduler.manage"), ctr.Scheduler.ListTaskRuns)

	// Pure Streaming Sandbox Workspace Channel & Enterprise Dossier Library
	rg.POST("/sandbox/files", acc.Require("workspace.chat.invoke"), ctr.File.UploadSandboxFile)
	rg.GET("/sandbox/files", acc.Require("workspace.chat.invoke"), ctr.File.ListSandboxFiles)
	rg.POST("/files/upload", acc.Require("workspace.chat.invoke"), ctr.File.Upload)
	rg.GET("/dossier/files", acc.Require("workspace.dossier.read"), ctr.Dossier.ListDossiers)
	rg.POST("/dossier/archive", acc.Require("workspace.dossier.read"), ctr.File.ArchiveDossier)
	rg.DELETE("/dossier/files/:id", acc.Require("workspace.dossier.read"), ctr.Dossier.DeleteDossier)
}
