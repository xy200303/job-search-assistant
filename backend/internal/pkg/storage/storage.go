// Package storage implements the unified multi-driver file storage registry (local | cos).
//
// Core rules inherited from Aether Cloud:
//  1. `local` driver is ALWAYS mounted so local/generated artifacts remain readable after switching to COS.
//  2. Reads dispatch strictly by the `storage` column recorded on `upload_files` (never cross-driver fallback).
//  3. Object keys use pure ASCII characters so Tencent COS `q-sign-algorithm=sha1` never fails with 403 on UTF-8 paths;
//     human-readable filenames live in `upload_files.name`.
package storage

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
)

type Driver interface {
	Name() string
	Put(key string, r io.Reader) error
	Read(key string) ([]byte, error)
	Delete(key string) error
	SignedGetURL(key string, ttl time.Duration) (string, bool)
	PresignPut(key string, ttl time.Duration) (string, http.Header, bool)
}

type Registry struct {
	cfg         config.UploadConfig
	drivers     map[string]Driver
	defaultName string
}

func NewRegistry(up config.UploadConfig, cosCfg config.COSConfig) *Registry {
	reg := &Registry{
		cfg:     up,
		drivers: make(map[string]Driver),
	}
	// Always mount local driver
	reg.drivers["local"] = &localDriver{dir: up.LocalDir}
	if cosCfg.SecretID != "" && cosCfg.SecretKey != "" && cosCfg.Bucket != "" && cosCfg.Region != "" {
		reg.drivers["cos"] = newCOSDriver(cosCfg)
	}
	def := strings.ToLower(strings.TrimSpace(up.Mode))
	if _, ok := reg.drivers[def]; !ok {
		def = "local"
	}
	reg.defaultName = def
	return reg
}

func (r *Registry) DefaultDriverName() string { return r.defaultName }

func (r *Registry) For(name string) (Driver, error) {
	d, ok := r.drivers[strings.ToLower(strings.TrimSpace(name))]
	if !ok {
		return nil, fmt.Errorf("storage driver %q is not configured", name)
	}
	return d, nil
}

// BuildASCIIObjectKey constructs a collision-free, pure-ASCII object key `{scene}/{yyyyMM}/{tenantID}/{uid}_{rand}.{ext}`.
func BuildASCIIObjectKey(scene, tenantID, randHex, filename string) string {
	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(filename)), ".")
	var safeExt strings.Builder
	for i := 0; i < len(ext) && i < 12; i++ {
		ch := ext[i]
		if (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') {
			safeExt.WriteByte(ch)
		}
	}
	suffix := safeExt.String()
	if suffix == "" {
		suffix = "bin"
	}
	cleanScene := sanitizeASCII(scene, "dossier")
	cleanTenant := sanitizeASCII(tenantID, "default")
	return fmt.Sprintf("%s/%s/%s/%s.%s", cleanScene, time.Now().Format("200601"), cleanTenant, sanitizeASCII(randHex, "obj"), suffix)
}

func SHA256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func sanitizeASCII(raw, fallback string) string {
	var b strings.Builder
	for i := 0; i < len(raw); i++ {
		ch := raw[i]
		if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_' {
			b.WriteByte(ch)
		}
	}
	if b.Len() == 0 {
		return fallback
	}
	return b.String()
}

// ---------------- Local Disk Driver (with Path-Traversal Guard) ----------------

type localDriver struct {
	dir string
}

func (d *localDriver) Name() string { return "local" }

func (d *localDriver) Put(key string, r io.Reader) error {
	p, err := SafeLocalPath(d.dir, key)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	f, err := os.Create(p)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(f, r)
	return err
}

func (d *localDriver) Read(key string) ([]byte, error) {
	p, err := SafeLocalPath(d.dir, key)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(p)
}

func (d *localDriver) Delete(key string) error {
	p, err := SafeLocalPath(d.dir, key)
	if err != nil {
		return err
	}
	return os.Remove(p)
}

func (d *localDriver) SignedGetURL(string, time.Duration) (string, bool) { return "", false }
func (d *localDriver) PresignPut(string, time.Duration) (string, http.Header, bool) {
	return "", nil, false
}

func SafeLocalPath(root, key string) (string, error) {
	if key == "" || strings.ContainsAny(key, `\:`) {
		return "", fmt.Errorf("invalid storage key")
	}
	cleanRoot := filepath.Clean(root)
	full := filepath.Join(cleanRoot, filepath.FromSlash(key))
	rel, err := filepath.Rel(cleanRoot, full)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("storage path escapes root")
	}
	return full, nil
}

// ---------------- Tencent Cloud COS Driver (Stdlib q-sign-algorithm=sha1) ----------------

type cosDriver struct {
	secretID  string
	secretKey string
	bucket    string
	region    string
	expireSec int
	httpc     *http.Client
}

func newCOSDriver(cfg config.COSConfig) *cosDriver {
	exp := cfg.ExpireSeconds
	if exp <= 0 {
		exp = 3600
	}
	return &cosDriver{
		secretID:  cfg.SecretID,
		secretKey: cfg.SecretKey,
		bucket:    cfg.Bucket,
		region:    cfg.Region,
		expireSec: exp,
		httpc:     &http.Client{Timeout: 15 * time.Second},
	}
}

func (d *cosDriver) Name() string { return "cos" }

func (d *cosDriver) host() string {
	return fmt.Sprintf("%s.cos.%s.myqcloud.com", d.bucket, d.region)
}

func validCOSKey(key string) bool {
	return key != "" && !strings.ContainsAny(key, `\:`) && !strings.Contains(key, "..")
}

func (d *cosDriver) objectURL(key string) *url.URL {
	return &url.URL{
		Scheme: "https",
		Host:   d.host(),
		Path:   "/" + strings.TrimPrefix(key, "/"),
	}
}

func (d *cosDriver) SignedGetURL(key string, ttl time.Duration) (string, bool) {
	if !validCOSKey(key) || d.secretID == "" || d.secretKey == "" {
		return "", false
	}
	u := d.objectURL(key)
	now := time.Now()
	u.RawQuery = d.signQuery(http.MethodGet, u.EscapedPath(), now, now.Add(ttl)).Encode()
	return u.String(), true
}

func (d *cosDriver) PresignPut(key string, ttl time.Duration) (string, http.Header, bool) {
	if !validCOSKey(key) || d.secretID == "" || d.secretKey == "" {
		return "", nil, false
	}
	u := d.objectURL(key)
	now := time.Now()
	u.RawQuery = d.signQuery(http.MethodPut, u.EscapedPath(), now, now.Add(ttl)).Encode()
	return u.String(), http.Header{}, true
}

func (d *cosDriver) Put(key string, r io.Reader) error {
	putURL, _, ok := d.PresignPut(key, time.Duration(d.expireSec)*time.Second)
	if !ok {
		return fmt.Errorf("invalid COS key or credentials")
	}
	data, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(http.MethodPut, putURL, bytes.NewReader(data))
	if err != nil {
		return err
	}
	resp, err := d.httpc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<10))
		return fmt.Errorf("COS put failed: %s %s", resp.Status, strings.TrimSpace(string(body)))
	}
	return nil
}

func (d *cosDriver) Read(key string) ([]byte, error) {
	getURL, ok := d.SignedGetURL(key, time.Duration(d.expireSec)*time.Second)
	if !ok {
		return nil, fmt.Errorf("invalid COS key")
	}
	resp, err := d.httpc.Get(getURL)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<10))
		return nil, fmt.Errorf("COS read failed: %s %s", resp.Status, strings.TrimSpace(string(body)))
	}
	return io.ReadAll(io.LimitReader(resp.Body, 64<<20))
}

func (d *cosDriver) Delete(key string) error {
	if !validCOSKey(key) {
		return fmt.Errorf("invalid COS key")
	}
	u := d.objectURL(key)
	now := time.Now()
	u.RawQuery = d.signQuery(http.MethodDelete, u.EscapedPath(), now, now.Add(5*time.Minute)).Encode()
	req, err := http.NewRequest(http.MethodDelete, u.String(), nil)
	if err != nil {
		return err
	}
	resp, err := d.httpc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("COS delete failed: %s", resp.Status)
	}
	return nil
}

func (d *cosDriver) signQuery(method, escapedPath string, start, end time.Time) url.Values {
	keyTime := fmt.Sprintf("%d;%d", start.Unix(), end.Unix())
	signKeyMac := hmac.New(sha1.New, []byte(d.secretKey))
	signKeyMac.Write([]byte(keyTime))
	signKey := hex.EncodeToString(signKeyMac.Sum(nil))

	headers := map[string]string{"host": d.host()}
	headerKeys := make([]string, 0, len(headers))
	for k := range headers {
		headerKeys = append(headerKeys, k)
	}
	sort.Strings(headerKeys)

	var headerList, headerString strings.Builder
	for i, k := range headerKeys {
		if i > 0 {
			headerList.WriteByte(';')
			headerString.WriteByte('&')
		}
		headerList.WriteString(k)
		headerString.WriteString(k)
		headerString.WriteByte('=')
		headerString.WriteString(url.QueryEscape(headers[k]))
	}

	httpString := fmt.Sprintf("%s\n%s\n\n%s\n", strings.ToLower(method), escapedPath, headerString.String())
	httpHash := sha1.Sum([]byte(httpString))
	stringToSign := fmt.Sprintf("sha1\n%s\n%s\n", keyTime, hex.EncodeToString(httpHash[:]))

	sigMac := hmac.New(sha1.New, []byte(signKey))
	sigMac.Write([]byte(stringToSign))
	signature := hex.EncodeToString(sigMac.Sum(nil))

	q := url.Values{}
	q.Set("q-sign-algorithm", "sha1")
	q.Set("q-ak", d.secretID)
	q.Set("q-sign-time", keyTime)
	q.Set("q-key-time", keyTime)
	q.Set("q-header-list", headerList.String())
	q.Set("q-url-param-list", "")
	q.Set("q-signature", signature)
	return q
}
