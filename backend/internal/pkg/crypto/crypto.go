package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"time"
)

const MaxWebhookSkewSeconds = 300

// EncryptAESGCM encrypts plaintext credentials (API keys, MCP secrets, webhook keys) using AES-256-GCM.
func EncryptAESGCM(key32 []byte, plaintext []byte) ([]byte, error) {
	if len(key32) != 32 {
		return nil, errors.New("AES-256-GCM requires a 32-byte key")
	}
	block, err := aes.NewCipher(key32)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, plaintext, nil), nil
}

// DecryptAESGCM decrypts nonce-prefixed AES-256-GCM ciphertext.
func DecryptAESGCM(key32 []byte, ciphertext []byte) ([]byte, error) {
	if len(key32) != 32 {
		return nil, errors.New("AES-256-GCM requires a 32-byte key")
	}
	block, err := aes.NewCipher(key32)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	ns := gcm.NonceSize()
	if len(ciphertext) < ns {
		return nil, errors.New("ciphertext too short")
	}
	return gcm.Open(nil, ciphertext[:ns], ciphertext[ns:], nil)
}

// SignWebhookPayload computes sha256=<hex> over "<unix_ts>.<body>".
func SignWebhookPayload(secret []byte, timestampUnix int64, body []byte) string {
	mac := hmac.New(sha256.New, secret)
	_, _ = fmt.Fprintf(mac, "%d.", timestampUnix)
	_, _ = mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

// VerifyWebhookSignature enforces ±300s anti-replay window and constant-time HMAC-SHA256 verification.
func VerifyWebhookSignature(secret []byte, timestampUnix int64, body []byte, signatureHeader string, now time.Time) bool {
	if len(secret) == 0 || signatureHeader == "" {
		return false
	}
	diff := math.Abs(float64(now.Unix() - timestampUnix))
	if diff > MaxWebhookSkewSeconds {
		return false
	}
	expected := SignWebhookPayload(secret, timestampUnix, body)
	return hmac.Equal([]byte(expected), []byte(signatureHeader))
}
