package eventhub_test

import (
	"context"
	"encoding/json"
	"strconv"
	"testing"
	"time"

	billingcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/billing/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/eventhub"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
	"github.com/shopspring/decimal"
)

type stubBilling struct {
	withinBudget bool
}

func (s *stubBilling) Reserve(_ context.Context, _, _, _ string, _, _ int) (*billingcontract.HoldReceipt, error) {
	return nil, nil
}
func (s *stubBilling) Settle(_ context.Context, _ billingcontract.SettleInput) (decimal.Decimal, error) {
	return decimal.Zero, nil
}
func (s *stubBilling) CheckDailyAutomationBudget(_ context.Context, _ string) (bool, error) {
	return s.withinBudget, nil
}

func TestProactiveEventAntiStormGuardP0(t *testing.T) {
	cfg, _ := config.LoadFromEnv()
	bill := &stubBilling{withinBudget: true}
	svc := eventhub.NewService(nil, cfg, bill)

	secret := []byte("unit-test-hmac-secret")
	now := time.Now()
	ctx := context.Background()

	mkBody := func(idem, entityID string) []byte {
		env := sse.HubProactiveEventEnvelope{
			SpecVersion:    "1.0",
			EventID:        "0193a800-0099-7000-8000-000000000001",
			TraceID:        "trc_evt_01",
			IdempotencyKey: idem,
			Source:         "epinxing-connector",
			Type:           "property.fee.arrears_alert",
			OccurredAt:     now.Format(time.RFC3339),
			TenantID:       "0193a800-0000-7000-8000-000000000001",
			Severity:       "warning",
			Subject:        sse.EventSubject{EntityType: "project", EntityID: entityID, EntityName: "戎安华府"},
			Summary:        "11月收缴率异动",
			Payload:        map[string]any{"rate": "72.4%"},
		}
		b, _ := json.Marshal(env)
		return b
	}

	raw1 := mkBody("idem_01", "P003")
	tsValid := strconv.FormatInt(now.Unix(), 10)

	// 1. Tampered HMAC signature MUST be rejected
	if _, err := svc.VerifyAndIngestRaw(ctx, tsValid, "sha256=deadbeef", "", raw1, secret); err == nil {
		t.Fatal("expected tampered HMAC signature to be rejected")
	}

	// 2. Replay > ±300s MUST be rejected
	oldTs := strconv.FormatInt(now.Add(-600*time.Second).Unix(), 10)
	oldSig := crypto.SignWebhookPayload(secret, now.Add(-600*time.Second).Unix(), raw1)
	if _, err := svc.VerifyAndIngestRaw(ctx, oldTs, oldSig, "", raw1, secret); err == nil {
		t.Fatal("expected >300s replayed webhook to be rejected")
	}

	// 3. First valid event is accepted
	validSig1 := crypto.SignWebhookPayload(secret, now.Unix(), raw1)
	res1, err := svc.VerifyAndIngestRaw(ctx, tsValid, validSig1, "", raw1, secret)
	if err != nil || res1.Status != "accepted" {
		t.Fatalf("expected accepted, got res=%+v err=%v", res1, err)
	}

	// 4. Second event for same entity within 60s coalescing window is coalesced
	raw2 := mkBody("idem_02", "P003")
	validSig2 := crypto.SignWebhookPayload(secret, now.Unix(), raw2)
	res2, err := svc.VerifyAndIngestRaw(ctx, tsValid, validSig2, "", raw2, secret)
	if err != nil || res2.Status != "coalesced" {
		t.Fatalf("expected 60s coalesced status, got res=%+v err=%v", res2, err)
	}

	// 5. Exceeding daily automation budget degrades to notify_only
	bill.withinBudget = false
	raw3 := mkBody("idem_03", "P009_OTHER_PROJECT")
	validSig3 := crypto.SignWebhookPayload(secret, now.Unix(), raw3)
	res3, err := svc.VerifyAndIngestRaw(ctx, tsValid, validSig3, "", raw3, secret)
	if err != nil || res3.Status != "degraded_notify_only" || res3.ActionMode != "notify_only" {
		t.Fatalf("expected degraded_notify_only on budget exhaustion, got res=%+v err=%v", res3, err)
	}
}
