// Package sms implements Tencent Cloud SMS (2021-01-11) via stdlib TC3-HMAC-SHA256
// and defines the Fail-Closed OTP generation & verification primitives inherited from Aether Cloud.
package sms

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strconv"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
)

const (
	CodeTTL          = 5 * time.Minute
	SendCooldown     = 1 * time.Minute
	CodeDigits       = 6
	MaxVerifyAttempt = 5
)

// Redis key helpers (3-key anti-abuse & anti-brute-force design from Aether Cloud)
func CodeRedisKey(phone string) string    { return "sms:code:" + phone }
func SendRedisKey(phone string) string    { return "sms:send:" + phone }
func AttemptRedisKey(phone string) string { return "sms:attempt:" + phone }

type Sender struct {
	cfg      config.SMSConfig
	endpoint string
	client   *http.Client
}

func NewSender(cfg config.SMSConfig) *Sender {
	return &Sender{
		cfg:      cfg,
		endpoint: "https://sms.tencentcloudapi.com",
		client:   &http.Client{Timeout: 10 * time.Second},
	}
}

func (s *Sender) WithEndpoint(endpoint string) *Sender {
	if s != nil && endpoint != "" {
		s.endpoint = endpoint
	}
	return s
}

// Enabled is strictly fail-closed: if any of the 6 fields is missing, SMS login MUST be disabled
// (never fall back to a static/predictable OTP code).
func (s *Sender) Enabled() bool {
	return s != nil &&
		s.cfg.Enabled &&
		s.cfg.SecretID != "" &&
		s.cfg.SecretKey != "" &&
		s.cfg.SdkAppID != "" &&
		s.cfg.SignName != "" &&
		s.cfg.TemplateID != ""
}

// GenerateSecureCode generates a cryptographically random 6-digit OTP via crypto/rand.
func GenerateSecureCode() (string, error) {
	max := big.NewInt(1_000_000)
	n, err := rand.Int(rand.Reader, max)
	if err != nil {
		return "", fmt.Errorf("sms entropy failure: %w", err)
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func (s *Sender) SendCode(phone, code string, expireMin int) error {
	if !s.Enabled() {
		return fmt.Errorf("sms service is not configured")
	}
	region := s.cfg.Region
	if region == "" {
		region = "ap-guangzhou"
	}
	params := map[string]any{
		"PhoneNumberSet":   []string{"+86" + phone},
		"SignName":         s.cfg.SignName,
		"TemplateId":       s.cfg.TemplateID,
		"TemplateParamSet": []string{code, strconv.Itoa(expireMin)},
		"SmsSdkAppId":      s.cfg.SdkAppID,
	}
	body, _ := json.Marshal(params)
	return s.callTC3("SendSms", body, region, time.Now().UTC())
}

func (s *Sender) callTC3(action string, body []byte, region string, now time.Time) error {
	const (
		host    = "sms.tencentcloudapi.com"
		service = "sms"
		version = "2021-01-11"
	)
	timestamp := strconv.FormatInt(now.Unix(), 10)
	date := now.Format("2006-01-02")

	payloadHash := sha256Hex(body)
	canonicalRequest := fmt.Sprintf("POST\n/\n\ncontent-type:application/json\nhost:%s\n\ncontent-type;host\n%s", host, payloadHash)

	credentialScope := fmt.Sprintf("%s/%s/tc3_request", date, service)
	stringToSign := fmt.Sprintf("TC3-HMAC-SHA256\n%s\n%s\n%s",
		timestamp, credentialScope, sha256Hex([]byte(canonicalRequest)))

	signDate := hmacSHA256([]byte("TC3"+s.cfg.SecretKey), date)
	signService := hmacSHA256(signDate, service)
	signRequest := hmacSHA256(signService, "tc3_request")
	signature := hex.EncodeToString(hmacSHA256(signRequest, stringToSign))

	authHeader := fmt.Sprintf("TC3-HMAC-SHA256 Credential=%s/%s, SignedHeaders=content-type;host, Signature=%s",
		s.cfg.SecretID, credentialScope, signature)

	req, err := http.NewRequest(http.MethodPost, s.endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Host", host)
	req.Header.Set("Authorization", authHeader)
	req.Header.Set("X-TC-Action", action)
	req.Header.Set("X-TC-Version", version)
	req.Header.Set("X-TC-Timestamp", timestamp)
	req.Header.Set("X-TC-Region", region)

	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("sms HTTP %d: %s", resp.StatusCode, string(respBody))
	}

	// Tencent Cloud returns HTTP 200 even on business errors; inspect Response.Error & SendStatusSet
	var out struct {
		Response struct {
			Error *struct {
				Code    string `json:"Code"`
				Message string `json:"Message"`
			} `json:"Error"`
			SendStatusSet []struct {
				Code    string `json:"Code"`
				Message string `json:"Message"`
			} `json:"SendStatusSet"`
			RequestID string `json:"RequestId"`
		} `json:"Response"`
	}
	if err := json.Unmarshal(respBody, &out); err != nil {
		return fmt.Errorf("sms invalid JSON response: %w", err)
	}
	if out.Response.Error != nil && out.Response.Error.Code != "" {
		return fmt.Errorf("sms error %s: %s", out.Response.Error.Code, out.Response.Error.Message)
	}
	if len(out.Response.SendStatusSet) == 0 {
		return fmt.Errorf("sms missing SendStatusSet (req=%s)", out.Response.RequestID)
	}
	for _, st := range out.Response.SendStatusSet {
		if st.Code != "Ok" {
			return fmt.Errorf("sms send rejected %s: %s", st.Code, st.Message)
		}
	}
	return nil
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func hmacSHA256(key []byte, data string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(data))
	return h.Sum(nil)
}
