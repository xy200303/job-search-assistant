package router

import "github.com/gin-gonic/gin"

// registerPlatformRoutes mounts SaaS platform super-admin endpoints (/api/v1/platform/*).
func registerPlatformRoutes(rg *gin.RouterGroup, ctr *Container) {
	acc := ctr.Access

	rg.GET("/tenants", acc.Require("platform.tenant.manage"), ctr.IAM.ListTenants)
	rg.POST("/tenants", acc.Require("platform.tenant.manage"), ctr.IAM.CreateTenant)
	rg.PUT("/tenants/:id", acc.Require("platform.tenant.manage"), ctr.IAM.UpdateTenant)
	rg.DELETE("/tenants/:id", acc.Require("platform.tenant.manage"), ctr.IAM.DeleteTenant)
	rg.PATCH("/tenants/:id/status", acc.Require("platform.tenant.manage"), ctr.IAM.UpdateTenantStatus)
	rg.GET("/ai-endpoints", acc.Require("platform.endpoint.manage"), ctr.Gateway.ListEndpoints)
	rg.POST("/wallets/grants", acc.Require("platform.wallet.grant"), ctr.Billing.GrantTenantWallet)
	rg.GET("/sys-configs", acc.Require("platform.config.manage"), ctr.Audit.ListSysConfigs)
	rg.POST("/sys-configs", acc.Require("platform.config.manage"), ctr.Audit.UpsertPlatformSysConfig)
	rg.PUT("/sys-configs/:key", acc.Require("platform.config.manage"), ctr.Audit.UpsertPlatformSysConfig)
	rg.DELETE("/sys-configs/:key", acc.Require("platform.config.manage"), ctr.Audit.DeletePlatformSysConfig)
}
