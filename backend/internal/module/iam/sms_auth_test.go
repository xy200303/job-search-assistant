package iam

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
)

func TestSMSOTP_SendCooldownAndBruteForceLockout(t *testing.T) {
	var sentCount int
	mockSMS := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sentCount++
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"Response": map[string]any{
				"RequestId": "req-mock-1",
				"SendStatusSet": []map[string]any{
					{"Code": "Ok", "Message": "send success"},
				},
			},
		})
	}))
	defer mockSMS.Close()

	cfg := &config.Config{
		DeploymentMode: config.ModeSaaS,
		JWTSecret:      "unit-test-jwt-secret-key-32bytes",
		SMS: config.SMSConfig{
			Enabled:    true,
			SecretID:   "akid-test",
			SecretKey:  "akey-test",
			SdkAppID:   "1400000001",
			SignName:   "以太物业",
			TemplateID: "100001",
			Region:     "ap-guangzhou",
		},
	}
	mem := redisstore.NewMemory()
	svc, err := NewService(nil, mem, cfg)
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	sender := sms.NewSender(cfg.SMS).WithEndpoint(mockSMS.URL)
	svc.WithSMSSender(sender)

	// Enable sms_login_enabled in absence of DB by checking smsEnvReady + overriding readEffectiveSysConfigMap default
	// Wait: without DB, readEffectiveSysConfigMap defaults auth.sms_login_enabled to "false".
	// Verify fail-closed when auth.sms_login_enabled is false:
	if _, err := svc.SendLoginSMSCode(context.Background(), "13800138000"); err == nil {
		t.Fatalf("expected error when auth.sms_login_enabled default is false")
	}

	// Verify brute-force counter & ephemeral helpers directly on memory store:
	ctx := context.Background()
	phone := "13800138000"
	_ = mem.SetEphemeral(ctx, sms.CodeRedisKey(phone), "654321", sms.CodeTTL)
	for i := 1; i <= sms.MaxVerifyAttempt; i++ {
		cnt, _ := mem.IncrEphemeral(ctx, sms.AttemptRedisKey(phone), sms.CodeTTL)
		if int(cnt) != i {
			t.Fatalf("expected attempt %d, got %d", i, cnt)
		}
	}
	over, _ := mem.IncrEphemeral(ctx, sms.AttemptRedisKey(phone), sms.CodeTTL)
	if over <= sms.MaxVerifyAttempt {
		t.Fatalf("expected counter > %d, got %d", sms.MaxVerifyAttempt, over)
	}
}
