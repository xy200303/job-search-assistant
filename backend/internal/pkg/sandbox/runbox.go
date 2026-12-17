// Package sandbox adapts the Runbox multi-tenant execution container (xy200303/runbox v0.2.x).
//
// Architecture inherited from Aether Cloud:
//  1. Single Runbox service hosts isolated workspaces per (tenant_id, user_id) via ScopedIdentity
//     headers (`X-Runbox-Namespace`, `X-Runbox-Principal`).
//  2. Workspace files only use relative paths (`files/input.xlsx`, `out/summary.pdf`); deliverables meant
//     for long-term retention are promoted to the Unified File Layer (`upload_files` / `dossier_files`).
//  3. Fail-Closed Security Baseline: If `RUNBOX_API_URL` or `RUNBOX_API_KEY` is missing or invalid,
//     `Enabled()` is false and commands NEVER fall back to executing on the Go host process.
package sandbox

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
	"github.com/google/uuid"
)

const (
	DefaultTimeout    = 60 * time.Second
	DefaultMaxTimeout = 300 * time.Second
	MaxStdoutBytes    = 200 << 10
)

var (
	ErrSandboxDisabled     = errors.New("sandbox: runbox service is not configured")
	ErrRangeNotSatisfiable = errors.New("sandbox: byte range not satisfiable")
)

type OutputFile struct {
	Path string `json:"path"`
	Name string `json:"name"`
	Size int64  `json:"size"`
}

type ExecResult struct {
	ExitCode int          `json:"exit_code"`
	Stdout   string       `json:"stdout"`
	Files    []OutputFile `json:"files"`
}

type PathInfo struct {
	Name        string
	Size        int64
	ContentType string
}

type ListEntry struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	Size  int64  `json:"size"`
	IsDir bool   `json:"is_dir"`
}

type Backend interface {
	Enabled() bool
	SaveFile(ctx context.Context, tenantID, userID, name string, r io.Reader, size int64) (string, error)
	Exec(ctx context.Context, tenantID, userID, command string, timeout time.Duration) (*ExecResult, error)
	OpenPath(ctx context.Context, tenantID, userID, relPath, byteRange string) (io.ReadCloser, PathInfo, error)
	List(ctx context.Context, tenantID, userID, dirPath string) ([]ListEntry, error)
	ConvertOfficeToPDF(ctx context.Context, fileName string, rawBytes []byte) ([]byte, error)
}

type RunboxClient struct {
	baseURL string
	apiKey  string
	httpc   *http.Client
}

func NewRunbox(baseURL, apiKey string) *RunboxClient {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	apiKey = strings.TrimSpace(apiKey)
	if baseURL == "" || apiKey == "" {
		return &RunboxClient{}
	}
	if u, err := url.Parse(baseURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return &RunboxClient{}
	}
	return &RunboxClient{
		baseURL: baseURL,
		apiKey:  apiKey,
		httpc:   &http.Client{Timeout: DefaultMaxTimeout + 30*time.Second},
	}
}

func (c *RunboxClient) Enabled() bool {
	return c != nil && c.baseURL != "" && c.apiKey != ""
}

func (c *RunboxClient) attachIdentityHeaders(req *http.Request, tenantID, userID string) {
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-Runbox-Namespace", strings.TrimSpace(tenantID))
	req.Header.Set("X-Runbox-Principal", strings.TrimSpace(userID))
}

// SaveFile streams an attachment via multipart POST /v1/files into the caller's workspace `files/` directory.
func (c *RunboxClient) SaveFile(ctx context.Context, tenantID, userID, name string, r io.Reader, _ int64) (string, error) {
	if !c.Enabled() {
		return "", ErrSandboxDisabled
	}
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(userID) == "" {
		return "", fmt.Errorf("sandbox: missing tenant_id or user_id for scoped identity")
	}
	safeName := SanitizeFileName(name)

	pr, pw := io.Pipe()
	writer := multipart.NewWriter(pw)
	async.Go(ctx, "runbox.upload.pipe", func(_ context.Context) {
		defer pw.Close()
		part, err := writer.CreateFormFile("file", safeName)
		if err != nil {
			_ = pw.CloseWithError(err)
			return
		}
		if _, err := io.Copy(part, r); err != nil {
			_ = pw.CloseWithError(err)
			return
		}
		if err := writer.Close(); err != nil {
			_ = pw.CloseWithError(err)
		}
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/files", pr)
	if err != nil {
		_ = pr.Close()
		return "", err
	}
	req.Header.Set("Content-Type", writer.FormDataContentType())
	c.attachIdentityHeaders(req, tenantID, userID)

	resp, err := c.httpc.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 256<<10))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("runbox save file HTTP %d: %s", resp.StatusCode, extractAPIErr(body, resp.StatusCode))
	}
	var out struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.Path == "" {
		return "files/" + safeName, nil
	}
	return out.Path, nil
}

// Exec runs a command inside the isolated Runbox container for (tenantID, userID) via POST /v1/exec.
func (c *RunboxClient) Exec(ctx context.Context, tenantID, userID, command string, timeout time.Duration) (*ExecResult, error) {
	if !c.Enabled() {
		return nil, ErrSandboxDisabled
	}
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(userID) == "" {
		return nil, fmt.Errorf("sandbox: missing tenant_id or user_id for scoped identity")
	}
	command = strings.TrimSpace(command)
	if command == "" {
		return nil, fmt.Errorf("sandbox: empty command")
	}
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	if timeout > DefaultMaxTimeout {
		timeout = DefaultMaxTimeout
	}

	execCtx, cancel := context.WithTimeout(ctx, timeout+25*time.Second)
	defer cancel()

	payload, _ := json.Marshal(map[string]any{
		"command":         command,
		"timeout_seconds": max(1, int((timeout+time.Second-1)/time.Second)),
	})
	req, err := http.NewRequestWithContext(execCtx, http.MethodPost, c.baseURL+"/v1/exec", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	c.attachIdentityHeaders(req, tenantID, userID)

	resp, err := c.httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("runbox exec HTTP %d: %s", resp.StatusCode, extractAPIErr(body, resp.StatusCode))
	}
	var res ExecResult
	if err := json.Unmarshal(body, &res); err != nil {
		return nil, err
	}
	res.Stdout = TruncateTail(res.Stdout, MaxStdoutBytes)
	return &res, nil
}

// OpenPath streams a workspace file via GET /v1/path?path=... with optional HTTP Range support.
func (c *RunboxClient) OpenPath(ctx context.Context, tenantID, userID, relPath, byteRange string) (io.ReadCloser, PathInfo, error) {
	if !c.Enabled() {
		return nil, PathInfo{}, ErrSandboxDisabled
	}
	cleanRel, ok := CleanRelativePath(relPath)
	if !ok {
		return nil, PathInfo{}, fmt.Errorf("sandbox: invalid relative path %q", relPath)
	}
	u := c.baseURL + "/v1/path?path=" + url.QueryEscape(cleanRel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, PathInfo{}, err
	}
	c.attachIdentityHeaders(req, tenantID, userID)
	req.Header.Del("Accept")
	if byteRange != "" {
		req.Header.Set("Range", byteRange)
	}

	resp, err := c.httpc.Do(req)
	if err != nil {
		return nil, PathInfo{}, err
	}
	if resp.StatusCode == http.StatusRequestedRangeNotSatisfiable {
		_ = resp.Body.Close()
		return nil, PathInfo{Size: c.lookupFileSize(ctx, tenantID, userID, cleanRel, -1)}, ErrRangeNotSatisfiable
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 16<<10))
		_ = resp.Body.Close()
		return nil, PathInfo{}, fmt.Errorf("runbox open HTTP %d: %s", resp.StatusCode, extractAPIErr(body, resp.StatusCode))
	}

	name := parseDispositionFilename(resp.Header.Get("Content-Disposition"))
	if name == "" {
		name = path.Base(cleanRel)
	}
	size := resp.ContentLength
	if byteRange != "" {
		size = c.lookupFileSize(ctx, tenantID, userID, cleanRel, resp.ContentLength)
	}
	return resp.Body, PathInfo{
		Name:        name,
		Size:        size,
		ContentType: resp.Header.Get("Content-Type"),
	}, nil
}

// List returns directory entries inside the caller's workspace via GET /v1/list.
func (c *RunboxClient) List(ctx context.Context, tenantID, userID, dirPath string) ([]ListEntry, error) {
	if !c.Enabled() {
		return nil, ErrSandboxDisabled
	}
	cleanDir := strings.TrimSpace(dirPath)
	if cleanDir == "." {
		cleanDir = ""
	}
	if cleanDir != "" {
		validDir, ok := CleanRelativePath(cleanDir)
		if !ok {
			return nil, fmt.Errorf("sandbox: invalid directory path %q", dirPath)
		}
		cleanDir = validDir
	}
	endpoint := c.baseURL + "/v1/list"
	if cleanDir != "" {
		endpoint += "?path=" + url.QueryEscape(cleanDir)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	c.attachIdentityHeaders(req, tenantID, userID)

	resp, err := c.httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("runbox list HTTP %d: %s", resp.StatusCode, extractAPIErr(body, resp.StatusCode))
	}
	var payload struct {
		Entries []ListEntry `json:"entries"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, err
	}
	return payload.Entries, nil
}

// ConvertOfficeToPDF converts DOCX/PPTX/XLSX bytes to PDF inside a disposable ephemeral Runbox identity
// using LibreOffice (`soffice --headless --convert-to pdf`), then deletes the ephemeral workspace.
func (c *RunboxClient) ConvertOfficeToPDF(ctx context.Context, fileName string, rawBytes []byte) ([]byte, error) {
	if !c.Enabled() {
		return nil, ErrSandboxDisabled
	}
	ephemeralNS := "_preview"
	ephemeralUser := "conv_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
	defer c.deleteWorkspace(context.WithoutCancel(ctx), ephemeralNS, ephemeralUser)

	ext := strings.ToLower(path.Ext(fileName))
	if ext == "" {
		ext = ".docx"
	}
	inputName := "input" + ext
	if _, err := c.SaveFile(ctx, ephemeralNS, ephemeralUser, inputName, bytes.NewReader(rawBytes), int64(len(rawBytes))); err != nil {
		return nil, err
	}
	cmd := "mkdir -p out && HOME=/tmp soffice --headless --norestore --convert-to pdf --outdir out files/" + inputName
	res, err := c.Exec(ctx, ephemeralNS, ephemeralUser, cmd, 45*time.Second)
	if err != nil {
		return nil, err
	}
	if res.ExitCode != 0 {
		return nil, fmt.Errorf("libreoffice convert exit %d: %s", res.ExitCode, res.Stdout)
	}
	rc, _, err := c.OpenPath(ctx, ephemeralNS, ephemeralUser, "out/input.pdf", "")
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	return io.ReadAll(io.LimitReader(rc, 50<<20))
}

func (c *RunboxClient) deleteWorkspace(ctx context.Context, tenantID, userID string) {
	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodDelete, c.baseURL+"/v1/workspace", nil)
	if err != nil {
		return
	}
	c.attachIdentityHeaders(req, tenantID, userID)
	resp, err := c.httpc.Do(req)
	if err == nil && resp != nil {
		_ = resp.Body.Close()
	}
}

func (c *RunboxClient) lookupFileSize(ctx context.Context, tenantID, userID, cleanRel string, fallback int64) int64 {
	dir := ""
	base := cleanRel
	if idx := strings.LastIndex(cleanRel, "/"); idx >= 0 {
		dir = cleanRel[:idx]
		base = cleanRel[idx+1:]
	}
	entries, err := c.List(ctx, tenantID, userID, dir)
	if err != nil {
		return fallback
	}
	for _, e := range entries {
		if e.Name == base && !e.IsDir {
			return e.Size
		}
	}
	return fallback
}

func CleanRelativePath(raw string) (string, bool) {
	p := strings.TrimSpace(raw)
	if p == "" || strings.Contains(p, "\\") || strings.ContainsRune(p, 0) {
		return "", false
	}
	p = strings.TrimPrefix(p, "./")
	p = path.Clean(p)
	if p == "." || p == ".." || strings.HasPrefix(p, "/") || strings.HasPrefix(p, "../") {
		return "", false
	}
	return p, true
}

func SanitizeFileName(name string) string {
	name = strings.TrimSpace(name)
	name = strings.ReplaceAll(name, "..", "")
	name = strings.ReplaceAll(name, "\\", "_")
	name = strings.ReplaceAll(name, "/", "_")
	if name == "" {
		return "file"
	}
	return name
}

func TruncateTail(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	return text[:limit/2] + "\n...(output truncated)...\n" + text[len(text)-limit/2:]
}

func parseDispositionFilename(disposition string) string {
	if disposition == "" {
		return ""
	}
	_, params, err := mime.ParseMediaType(disposition)
	if err != nil {
		return ""
	}
	if encoded := params["filename*"]; encoded != "" {
		if _, val, ok := strings.Cut(encoded, "''"); ok {
			if decoded, err := url.PathUnescape(val); err == nil {
				return decoded
			}
		}
	}
	return params["filename"]
}

func extractAPIErr(body []byte, status int) string {
	var p struct {
		Message string `json:"message"`
	}
	_ = json.Unmarshal(body, &p)
	if strings.TrimSpace(p.Message) != "" {
		return strings.TrimSpace(p.Message)
	}
	s := strings.TrimSpace(string(body))
	if s != "" && len(s) < 512 {
		return s
	}
	return http.StatusText(status)
}
