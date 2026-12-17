// Package filelink issues self-authenticating, short-lived URLs for authorized file_ids.
//
// Design inherited from Aether Cloud (aether-pm-system):
//  1. Database tables ONLY persist `file_id`; full URLs are NEVER stored in PostgreSQL.
//  2. Login JWTs NEVER enter query strings; URLs carry an HMAC-SHA256 signature bound to
//     (scope, file_id, hour-aligned expiry) so `<img>`, PDF viewers, and `<a download>` work
//     cleanly while remaining cache-friendly within the same hour window.
package filelink

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	ParamExp          = "exp"
	ParamSig          = "sig"
	PathPrefix        = "/api/v1/files/"
	SandboxPathPrefix = "/api/v1/sandbox/file"
	defaultTTL        = 5 * time.Hour
)

const (
	ScopeFilePreview    = "file-preview"
	ScopeSandboxPreview = "sandbox-preview"
)

type Signer struct {
	mu     sync.RWMutex
	secret []byte
	ttl    time.Duration
}

func NewSigner(master string, valid time.Duration) *Signer {
	s := &Signer{ttl: defaultTTL}
	s.Configure(master, valid)
	return s
}

func (s *Signer) Configure(master string, valid time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	master = strings.TrimSpace(master)
	if master == "" {
		s.secret = nil
		return
	}
	sum := sha256.Sum256([]byte("aether-pm-hub:file-link:v1:" + master))
	s.secret = sum[:]
	if valid > 0 {
		s.ttl = valid
	} else {
		s.ttl = defaultTTL
	}
}

func (s *Signer) Enabled() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.secret) > 0
}

// Signed returns `/api/v1/files/{fileID}?exp=...&sig=...` with hour-aligned expiry for HTTP caching.
func (s *Signer) Signed(fileID string) string {
	return s.SignedAt(fileID, time.Now())
}

func (s *Signer) SignedAt(fileID string, now time.Time) string {
	fileID = strings.TrimSpace(fileID)
	if fileID == "" {
		return ""
	}
	if !s.Enabled() {
		return PathPrefix + fileID
	}
	exp := s.expiryAt(now)
	sig := s.signMaterial(ScopeFilePreview, fileID, exp)
	q := url.Values{}
	q.Set(ParamExp, strconv.FormatInt(exp, 10))
	q.Set(ParamSig, sig)
	return PathPrefix + fileID + "?" + q.Encode()
}

func (s *Signer) Verify(fileID, exp, sig string) bool {
	return s.VerifyMaterialAt(ScopeFilePreview, fileID, exp, sig, time.Now())
}

func SandboxMaterial(tenantID, userID, relPath string) string {
	return strings.TrimSpace(tenantID) + "\n" + strings.TrimSpace(userID) + "\n" + strings.TrimSpace(relPath)
}

func (s *Signer) SignedSandbox(tenantID, userID, relPath string) string {
	return s.SignedSandboxAt(tenantID, userID, relPath, time.Now())
}

// SignedSandboxAt issues `/api/v1/sandbox/file?path=...&tid=...&uid=...&exp=...&sig=...`
// bound to ScopeSandboxPreview so sandbox URLs never collide with unified `upload_files` URLs.
func (s *Signer) SignedSandboxAt(tenantID, userID, relPath string, now time.Time) string {
	tid := strings.TrimSpace(tenantID)
	uid := strings.TrimSpace(userID)
	cleanPath := strings.TrimSpace(relPath)
	if tid == "" || uid == "" || cleanPath == "" {
		return ""
	}
	exp, sig, ok := s.SignMaterial(ScopeSandboxPreview, SandboxMaterial(tid, uid, cleanPath), now)
	if !ok {
		return ""
	}
	q := url.Values{}
	q.Set("path", cleanPath)
	q.Set("tid", tid)
	q.Set("uid", uid)
	q.Set(ParamExp, exp)
	q.Set(ParamSig, sig)
	return SandboxPathPrefix + "?" + q.Encode()
}

func (s *Signer) VerifySandbox(tenantID, userID, relPath, exp, sig string) bool {
	return s.VerifyMaterialAt(ScopeSandboxPreview, SandboxMaterial(tenantID, userID, relPath), exp, sig, time.Now())
}

// SignMaterial signs arbitrary scoped material (e.g. Runbox sandbox relative file preview)
// with strict scope separation so a sandbox signature can never unlock a dossier file_id.
func (s *Signer) SignMaterial(scope, material string, now time.Time) (exp, sig string, ok bool) {
	if !s.Enabled() || scope == "" || material == "" {
		return "", "", false
	}
	deadline := s.expiryAt(now)
	return strconv.FormatInt(deadline, 10), s.signMaterial(scope, material, deadline), true
}

func (s *Signer) VerifyMaterialAt(scope, material, exp, sig string, now time.Time) bool {
	if !s.Enabled() || scope == "" || material == "" || exp == "" || sig == "" {
		return false
	}
	deadline, err := strconv.ParseInt(exp, 10, 64)
	if err != nil || now.Unix() > deadline {
		return false
	}
	want := s.signMaterial(scope, material, deadline)
	return hmac.Equal([]byte(want), []byte(sig))
}

func (s *Signer) expiryAt(now time.Time) int64 {
	s.mu.RLock()
	valid := s.ttl
	s.mu.RUnlock()
	return now.Add(valid).Truncate(time.Hour).Add(time.Hour).Unix()
}

func (s *Signer) signMaterial(scope, material string, exp int64) string {
	s.mu.RLock()
	key := s.secret
	s.mu.RUnlock()
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(scope))
	mac.Write([]byte("\n"))
	mac.Write([]byte(material))
	mac.Write([]byte("\n"))
	mac.Write([]byte(strconv.FormatInt(exp, 10)))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil)[:16])
}
