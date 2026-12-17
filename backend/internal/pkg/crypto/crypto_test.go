package crypto_test

import (
	"bytes"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/crypto"
)

func TestAESGCMRoundTrip(t *testing.T) {
	key := bytes.Repeat([]byte("k"), 32)
	plain := []byte("sk-secret-upstream-key")

	ct, err := crypto.EncryptAESGCM(key, plain)
	if err != nil {
		t.Fatalf("encrypt failed: %v", err)
	}
	got, err := crypto.DecryptAESGCM(key, ct)
	if err != nil {
		t.Fatalf("decrypt failed: %v", err)
	}
	if !bytes.Equal(got, plain) {
		t.Fatalf("got %q, want %q", got, plain)
	}
}

func TestVerifyWebhookSignatureAntiReplayAndTamper(t *testing.T) {
	secret := []byte("whsec_test_secret")
	body := []byte(`{"event_id":"evt_01"}`)
	now := time.Unix(1795770000, 0)

	validSig := crypto.SignWebhookPayload(secret, now.Unix(), body)
	if !crypto.VerifyWebhookSignature(secret, now.Unix(), body, validSig, now) {
		t.Fatal("expected valid signature within window to pass")
	}

	// Tampered body must be rejected.
	if crypto.VerifyWebhookSignature(secret, now.Unix(), []byte(`{"event_id":"evt_02"}`), validSig, now) {
		t.Fatal("expected tampered body to be rejected")
	}

	// Replay outside ±300s window must be rejected.
	staleTime := now.Add(301 * time.Second)
	if crypto.VerifyWebhookSignature(secret, now.Unix(), body, validSig, staleTime) {
		t.Fatal("expected signature older than 300s to be rejected")
	}
}
