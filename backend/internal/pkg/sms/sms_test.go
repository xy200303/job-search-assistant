package sms_test

import (
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
)

func TestSMSFailClosedAndSecureCodeGen(t *testing.T) {
	// Missing any of the 6 fields must fail closed
	partial := sms.NewSender(config.SMSConfig{
		Enabled:  true,
		SecretID: "AKID123",
		// SecretKey intentionally omitted
		SdkAppID:   "1400000000",
		SignName:   "以太物业",
		TemplateID: "1900001",
	})
	if partial.Enabled() {
		t.Fatal("expected incomplete SMSConfig to be disabled (fail-closed)")
	}
	if err := partial.SendCode("13800138001", "123456", 5); err == nil {
		t.Fatal("expected SendCode on disabled sender to return error")
	}

	complete := sms.NewSender(config.SMSConfig{
		Enabled:    true,
		SecretID:   "AKID123",
		SecretKey:  "SK123",
		SdkAppID:   "1400000000",
		SignName:   "以太物业",
		TemplateID: "1900001",
	})
	if !complete.Enabled() {
		t.Fatal("expected complete SMSConfig to be enabled")
	}

	code, err := sms.GenerateSecureCode()
	if err != nil || len(code) != 6 {
		t.Fatalf("expected 6-digit random code, got %q (err=%v)", code, err)
	}
}
