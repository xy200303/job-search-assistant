package router

import "github.com/gin-gonic/gin"

// registerAdminRoutes mounts tenant-level enterprise console endpoints (/api/v1/admin/*).
func registerAdminRoutes(rg *gin.RouterGroup, ctr *Container) {
	acc := ctr.Access

	rg.GET("/dashboard/summary", acc.Require("tenant.dashboard.read"), ctr.Audit.DashboardSummary)
	rg.GET("/connectors/mcp", acc.Require("tenant.connector.manage"), ctr.MCPHub.ListWorkspaceConnectors)
	rg.POST("/connectors/mcp", acc.Require("tenant.connector.manage"), ctr.MCPHub.RegisterConnector)
	rg.PATCH("/connectors/mcp/:id", acc.Require("tenant.connector.manage"), ctr.MCPHub.ToggleConnector)
	rg.POST("/connectors/mcp/:id/probe", acc.Require("tenant.connector.manage"), ctr.MCPHub.ProbeConnector)
	rg.DELETE("/connectors/mcp/:id", acc.Require("tenant.connector.manage"), ctr.MCPHub.DeleteConnector)
	rg.GET("/connectors/devices", acc.Require("tenant.connector.manage"), ctr.MCPHub.ListDesktopDevices)
	rg.PUT("/connectors/devices/:id/dirs", acc.Require("tenant.connector.manage"), ctr.MCPHub.UpdateDeviceDirs)
	rg.GET("/events/logs", acc.Require("tenant.connector.manage"), ctr.EventHub.ListEventLogs)
	rg.GET("/ai-endpoints", acc.Require("tenant.connector.manage"), ctr.Gateway.ListEndpoints)
	rg.POST("/ai-endpoints/fetch-models", acc.Require("tenant.connector.manage"), ctr.Gateway.FetchUpstreamModels)
	rg.POST("/ai-endpoints/probe", acc.Require("tenant.connector.manage"), ctr.Gateway.ProbeIntegration)
	rg.POST("/ai-endpoints", acc.Require("tenant.connector.manage"), ctr.Gateway.CreateEndpoint)
	rg.PUT("/ai-endpoints/:id", acc.Require("tenant.connector.manage"), ctr.Gateway.UpdateEndpoint)
	rg.DELETE("/ai-endpoints/:id", acc.Require("tenant.connector.manage"), ctr.Gateway.DeleteEndpoint)
	rg.POST("/ai-endpoints/:id/test", acc.Require("tenant.connector.manage"), ctr.Gateway.TestEndpoint)
	rg.GET("/ai-models", acc.Require("tenant.connector.manage"), ctr.Gateway.ListWorkspaceModels)
	rg.POST("/ai-models", acc.Require("tenant.connector.manage"), ctr.Gateway.CreateModel)
	rg.PUT("/ai-models/:id", acc.Require("tenant.connector.manage"), ctr.Gateway.UpdateModel)
	rg.DELETE("/ai-models/:id", acc.Require("tenant.connector.manage"), ctr.Gateway.DeleteModel)

	rg.GET("/billing/wallet", acc.Require("tenant.billing.read"), ctr.Billing.GetWalletSummary)
	rg.GET("/billing/ledger", acc.Require("tenant.billing.read"), ctr.Billing.ListLedger)
	rg.GET("/billing/usage-logs", acc.Require("tenant.billing.read"), ctr.Billing.ListUsageLogs)
	rg.GET("/billing/quotas", acc.Require("tenant.billing.quota"), ctr.Billing.ListQuotas)
	rg.POST("/billing/quotas", acc.Require("tenant.billing.quota"), ctr.Billing.UpsertQuota)
	rg.DELETE("/billing/quotas/:id", acc.Require("tenant.billing.quota"), ctr.Billing.DeleteQuota)

	rg.GET("/org-units", acc.Require("system.org.manage"), ctr.IAM.ListOrgUnits)
	rg.POST("/org-units", acc.Require("system.org.manage"), ctr.IAM.CreateOrgUnit)
	rg.GET("/posts", acc.Require("system.org.manage"), ctr.IAM.ListPosts)
	rg.POST("/posts", acc.Require("system.org.manage"), ctr.IAM.CreatePost)
	rg.GET("/users", acc.Require("system.user.manage"), ctr.IAM.ListUsers)
	rg.POST("/users", acc.Require("system.user.manage"), ctr.IAM.CreateUser)
	rg.POST("/users/:id/reset-password", acc.Require("system.user.manage"), ctr.IAM.ResetUserPassword)
	rg.GET("/roles", acc.Require("system.role.manage"), ctr.IAM.ListRoles)
	rg.POST("/roles", acc.Require("system.role.manage"), ctr.IAM.CreateRole)
	rg.PUT("/roles/:id/permissions", acc.Require("system.role.manage"), ctr.IAM.UpdateRolePermissions)

	rg.GET("/auth-settings", acc.Require("system.config.manage"), ctr.IAM.GetAuthSettings)
	rg.PUT("/auth-settings", acc.Require("system.config.manage"), ctr.IAM.UpdateAuthSettings)
	rg.GET("/sys-configs", acc.Require("system.config.manage"), ctr.Audit.ListSysConfigs)
	rg.PUT("/sys-configs/:key/override", acc.Require("system.config.manage"), ctr.Audit.UpsertTenantConfigOverride)
	rg.PUT("/sys-configs/:key/baseline", acc.Require("system.config.manage"), ctr.Audit.UpsertPlatformSysConfig)
	rg.GET("/dicts/types", acc.Require("system.config.manage"), ctr.Audit.ListDictTypes)
	rg.GET("/dicts/:code/items", acc.Require("system.config.manage"), ctr.Audit.ListDictItems)
	rg.GET("/audit/operations", acc.Require("system.audit.read"), ctr.Audit.ListAuditOperations)

	rg.GET("/career/summary", acc.Require("career.admin.read"), ctr.Career.AdminCareerSummary)
	rg.GET("/career/network-versions", acc.Require("career.admin.read"), ctr.Career.AdminNetworkVersions)
	rg.GET("/career/lexicon", acc.Require("career.admin.read"), ctr.Career.AdminLexicon)
	rg.GET("/career/jobs", acc.Require("career.admin.read"), ctr.Career.ListJobs)
	rg.GET("/career/jobs/:id", acc.Require("career.admin.read"), ctr.Career.GetJob)
	rg.GET("/career/imports", acc.Require("career.admin.read"), ctr.Career.AdminCareerImports)
	rg.POST("/career/imports", acc.Require("career.admin.manage"), ctr.Career.AdminStartCareerImport)
	rg.POST("/career/network-versions/:version/publish", acc.Require("career.admin.manage"), ctr.Career.AdminPublishNetworkVersion)
}
