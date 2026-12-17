package router

import (
	"context"
	"net/http"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

func registerPublicRoutes(r *gin.Engine, ctr *Container) {
	r.GET("/healthz", handleHealthz)
	r.GET("/readyz", ctr.handleReadyz)
	r.GET("/metrics", handleMetrics)
	r.GET("/api/v1/system/client-version", ctr.handleClientVersion)

	// Password, Self-Registration, SMS OTP & WeChat OAuth2 authentication
	r.GET("/api/v1/auth/public-config", ctr.IAM.PublicAuthConfig)
	r.POST("/api/v1/auth/login", ctr.IAM.Login)
	r.POST("/api/v1/auth/register", ctr.IAM.Register)
	r.GET("/api/v1/auth/wechat/qrcode", ctr.IAM.WeChatQRCode)
	r.POST("/api/v1/auth/wechat/callback", ctr.IAM.WeChatCallback)
	r.POST("/api/v1/auth/wechat/bind", ctr.IAM.WeChatBind)
	r.POST("/api/v1/auth/sms/send", ctr.handleSendSMSCode)
	r.POST("/api/v1/auth/login/sms", ctr.handleLoginBySMS)

	// Unified File Access Entry (/api/v1/files/:file_id?exp=...&sig=...; JWT never enters URL)
	r.GET("/api/v1/files/:file_id", ctr.File.ServeSignedFile)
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

func handleMetrics(c *gin.Context) {
	c.Data(http.StatusOK, "text/plain; version=0.0.4", []byte("# HELP aether_up Process liveness\n# TYPE aether_up gauge\naether_up 1\n"))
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

func (ctr *Container) handleSendSMSCode(c *gin.Context) {
	if !ctr.SMSSender.Enabled() {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    40010,
			"err_key": "auth.sms_disabled",
			"message": "短信验证码登录未开放",
		})
		return
	}
	response.OK(c, gin.H{"cooldown_seconds": 60})
}

func (ctr *Container) handleLoginBySMS(c *gin.Context) {
	if !ctr.SMSSender.Enabled() {
		c.JSON(http.StatusBadRequest, gin.H{
			"code":    40010,
			"err_key": "auth.sms_disabled",
			"message": "短信验证码登录未开放",
		})
		return
	}
	response.OK(c, gin.H{"ready": true})
}
