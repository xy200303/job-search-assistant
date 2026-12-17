package iam

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"regexp"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
	"github.com/gin-gonic/gin"
)

var smsCodePattern = regexp.MustCompile(`^[0-9]{6}$`)

type smsSender interface {
	SendCode(phone, code string, expireMin int) error
}

func (svc *Service) smsDigest(value string) string {
	mac := hmac.New(sha256.New, []byte(svc.cfg.JWTSecret))
	mac.Write([]byte("login-sms:" + value))
	return hex.EncodeToString(mac.Sum(nil))
}

func (svc *Service) smsAccount(ctx context.Context, phone string) (string, error) {
	if phone == "13800000000" {
		return "", nil
	}
	var account struct {
		ID         string
		TenantCode string
	}
	err := svc.store.DB.WithContext(ctx).Raw(`SELECT u.id::text AS id, t.code AS tenant_code FROM users u JOIN tenants t ON t.id=u.tenant_id
 WHERE u.phone=? AND u.status='active' AND t.status='active' LIMIT 1`, phone).Scan(&account).Error
	if err != nil {
		return "", err
	}
	if svc.cfg.DeploymentMode == config.ModeStandalone && account.TenantCode != svc.cfg.DefaultTenantCode {
		return "", nil
	}
	return account.ID, nil
}

func smsUnavailable(ctx *gin.Context) {
	response.Fail(ctx, errs.New(http.StatusServiceUnavailable, 50310, "auth.smsUnavailable", "短信服务暂不可用，请稍后重试", nil))
}

func (handler *Handler) smsAllowed(ctx *gin.Context) bool {
	if !handler.svc.GetPublicAuthConfig(ctx.Request.Context()).SMSLoginEnabled {
		response.Fail(ctx, errs.New(http.StatusForbidden, 40311, "auth.smsDisabled", "短信验证码登录未开放", nil))
		return false
	}
	return true
}

func (handler *Handler) SendSMSCode(sender smsSender) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		if !handler.smsAllowed(ctx) {
			return
		}
		var request struct {
			Phone string `json:"phone"`
		}
		if ctx.ShouldBindJSON(&request) != nil || !phonePattern.MatchString(request.Phone) {
			response.Fail(ctx, errs.New(http.StatusBadRequest, 40001, "auth.phonePlaceholder", "请输入有效手机号", nil))
			return
		}
		svc := handler.svc
		context := ctx.Request.Context()
		subject := svc.smsDigest(request.Phone)
		allowed, err := handler.sessions.ReserveSMS(context, subject)
		if err != nil {
			smsUnavailable(ctx)
			return
		}
		if !allowed {
			response.Fail(ctx, errs.New(http.StatusTooManyRequests, 42910, "auth.smsLimited", "发送过于频繁，请稍后再试", nil))
			return
		}
		account, err := svc.smsAccount(context, request.Phone)
		if err != nil {
			smsUnavailable(ctx)
			return
		}
		if account != "" {
			code, err := sms.GenerateSecureCode()
			if err != nil || sender.SendCode(request.Phone, code, int(sms.CodeTTL.Minutes())) != nil {
				smsUnavailable(ctx)
				return
			}
			if err = handler.sessions.SaveSMS(context, subject, svc.smsDigest(subject+":"+account+":"+code)); err != nil {
				smsUnavailable(ctx)
				return
			}
		}
		response.OK(ctx, gin.H{"cooldown_seconds": int(sms.SendCooldown.Seconds())})
	}
}

func (handler *Handler) LoginBySMS(ctx *gin.Context) {
	if !handler.smsAllowed(ctx) {
		return
	}
	var request struct {
		Phone string `json:"phone"`
		Code  string `json:"code"`
	}
	invalid := errs.New(http.StatusUnauthorized, 40110, "auth.smsInvalid", "验证码错误或已过期", nil)
	if ctx.ShouldBindJSON(&request) != nil || !phonePattern.MatchString(request.Phone) || !smsCodePattern.MatchString(request.Code) {
		response.Fail(ctx, invalid)
		return
	}
	svc := handler.svc
	context := ctx.Request.Context()
	account, err := svc.smsAccount(context, request.Phone)
	if err != nil {
		smsUnavailable(ctx)
		return
	}
	subject := svc.smsDigest(request.Phone)
	ok, err := handler.sessions.ConsumeSMS(context, subject, svc.smsDigest(subject+":"+account+":"+request.Code))
	if err != nil {
		smsUnavailable(ctx)
		return
	}
	if !ok || account == "" {
		response.Fail(ctx, invalid)
		return
	}
	result, err := svc.issueSessionForUserID(context, account, "web")
	if err != nil {
		response.Fail(ctx, err)
		return
	}
	response.OK(ctx, result)
}
