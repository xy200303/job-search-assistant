package router

import (
	"context"
	"net/http"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/metrics"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

func registerPublicRoutes(r *gin.Engine, ctr *Container) {
	r.GET("/healthz", handleHealthz)
	r.GET("/readyz", ctr.handleReadyz)
	r.GET("/metrics", ctr.handleMetrics)
	r.GET("/api/v1/system/client-version", ctr.handleClientVersion)

	// Password, Self-Registration, SMS OTP & WeChat OAuth2 authentication
	r.GET("/api/v1/auth/public-config", ctr.IAM.PublicAuthConfig)
	r.POST("/api/v1/auth/login", ctr.IAM.Login)
	r.POST("/api/v1/auth/register", ctr.IAM.Register)
	r.GET("/api/v1/auth/wechat/qrcode", ctr.IAM.WeChatQRCode)
	r.POST("/api/v1/auth/wechat/callback", ctr.IAM.WeChatCallback)
	r.POST("/api/v1/auth/wechat/bind", ctr.IAM.WeChatBind)
	r.POST("/api/v1/auth/sms/send", ctr.IAM.SendSMSCode)
	r.POST("/api/v1/auth/login/sms", ctr.IAM.LoginBySMS)

	// Unified File Access Entry (/api/v1/files/:file_id?exp=...&sig=...; JWT never enters URL)
	r.GET("/api/v1/files/:file_id", privatePreview, ctr.File.ServeSignedFile)
	// Scoped Runbox Sandbox Streaming File Entry (/api/v1/sandbox/file?path=...&tid=...&uid=...&exp=...&sig=...)
	r.GET("/api/v1/sandbox/file", privatePreview, ctr.File.ServeSignedSandboxFile)

	// 7x24 Proactive Event Webhook (5-Layer HMAC + Anti-Replay + Storm Coalescing + Budget Guard)
	r.POST("/v1/events/ingest", ctr.EventHub.IngestWebhook)

	// Desktop Electron Reverse Local Tool Bridge (WSS)
	r.GET("/v1/bridge/ws", ctr.ToolBridge.HandleWS)
}

func handleHealthz(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (ctr *Container) handleReadyz(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
	defer cancel()

	pgReady := false
	if ctr.Store != nil && ctr.Store.DB != nil {
		if sqlDB, err := ctr.Store.DB.DB(); err == nil && sqlDB.PingContext(ctx) == nil {
			pgReady = true
		}
	}
	redisReady := ctr.Sessions != nil && ctr.Sessions.Ping(ctx) == nil

	c.JSON(http.StatusOK, gin.H{
		"status":         "ready",
		"postgres_ready": pgReady,
		"redis_ready":    redisReady,
		"storage_driver": ctr.Storage.DefaultDriverName(),
		"runbox_enabled": ctr.Sandbox.Enabled(),
		"sms_enabled":    ctr.SMSSender.Enabled(),
	})
}

func (ctr *Container) handleMetrics(c *gin.Context) {
	var onlineDesktops int64
	if ctr != nil && ctr.ToolBridge != nil {
		onlineDesktops = ctr.ToolBridge.OnlineDesktopCount()
	}
	c.Data(http.StatusOK, "text/plain; version=0.0.4", []byte(metrics.Default.RenderPrometheus(onlineDesktops)))
}

func (ctr *Container) handleClientVersion(c *gin.Context) {
	response.OK(c, gin.H{
		"multi_tenant":   ctr.Config.DeploymentMode == config.ModeSaaS,
		"storage_driver": ctr.Storage.DefaultDriverName(),
		"runbox_enabled": ctr.Sandbox.Enabled(),
		"sms_enabled":    ctr.SMSSender.Enabled(),
		"desktop": gin.H{
			"min_version":    ctr.Config.ClientMinDesktop,
			"latest_version": ctr.Config.ClientMinDesktop,
		},
		"app": gin.H{
			"min_version":    ctr.Config.ClientMinApp,
			"latest_version": ctr.Config.ClientMinApp,
		},
	})
}

func privatePreview(c *gin.Context) {
	c.Header("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Referrer-Policy", "no-referrer")
	c.Next()
}
