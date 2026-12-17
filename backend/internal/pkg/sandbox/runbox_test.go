package sandbox_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
)

func TestRunboxFailClosedAndScopedIdentity(t *testing.T) {
	// 1. Unconfigured Runbox MUST be disabled and refuse execution (never fall back to host shell)
	disabled := sandbox.NewRunbox("", "")
	if disabled.Enabled() {
		t.Fatal("expected empty Runbox config to be disabled")
	}
	if _, err := disabled.Exec(context.Background(), "t1", "u1", "python3 -V", 5*time.Second); err == nil {
		t.Fatal("expected disabled Runbox Exec to fail closed")
	}

	// 2. Configured Runbox speaks official v0.2.x protocol (/v1/files, /v1/exec, /v1/path, /v1/list)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-rb-key" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if r.Header.Get("X-Runbox-Namespace") != "tenant_ct" || r.Header.Get("X-Runbox-Principal") != "user_liming" {
			http.Error(w, "missing scoped identity", http.StatusForbidden)
			return
		}
		switch r.URL.Path {
		case "/v1/files":
			if r.Method != http.MethodPost {
				http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
				return
			}
			f, hdr, err := r.FormFile("file")
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			_ = f.Close()
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"path": "files/" + hdr.Filename,
				"name": hdr.Filename,
			})
		case "/v1/exec":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(sandbox.ExecResult{
				ExitCode: 0,
				Stdout:   "simulated ok",
				Files:    []sandbox.OutputFile{{Path: "out/arrears.xlsx", Name: "arrears.xlsx", Size: 4096}},
			})
		case "/v1/list":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"entries": []sandbox.ListEntry{
					{Name: "report.pdf", Path: "out/report.pdf", Size: 1024, IsDir: false},
				},
			})
		case "/v1/path":
			if r.Header.Get("Range") == "bytes=99999-100000" {
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}
			w.Header().Set("Content-Type", "application/pdf")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write([]byte("%PDF-1.7"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	rb := sandbox.NewRunbox(srv.URL, "test-rb-key")
	if !rb.Enabled() {
		t.Fatal("expected configured Runbox to be enabled")
	}

	savedPath, err := rb.SaveFile(context.Background(), "tenant_ct", "user_liming", "台账.xlsx", bytes.NewReader([]byte("xlsx")), 4)
	if err != nil || savedPath != "files/台账.xlsx" {
		t.Fatalf("SaveFile failed: path=%q err=%v", savedPath, err)
	}

	res, err := rb.Exec(context.Background(), "tenant_ct", "user_liming", "python3 calc.py", 10*time.Second)
	if err != nil {
		t.Fatalf("Exec failed: %v", err)
	}
	if res.ExitCode != 0 || len(res.Files) != 1 || res.Files[0].Path != "out/arrears.xlsx" {
		t.Fatalf("unexpected exec result: %+v", res)
	}

	rc, info, err := rb.OpenPath(context.Background(), "tenant_ct", "user_liming", "out/report.pdf", "bytes=0-7")
	if err != nil {
		t.Fatalf("OpenPath failed: %v", err)
	}
	body, _ := io.ReadAll(rc)
	_ = rc.Close()
	if !strings.HasPrefix(string(body), "%PDF") || info.ContentType != "application/pdf" || info.Size != 1024 {
		t.Fatalf("unexpected OpenPath payload: %q (%+v)", string(body), info)
	}

	if _, _, err := rb.OpenPath(context.Background(), "tenant_ct", "user_liming", "../etc/passwd", ""); err == nil {
		t.Fatal("expected OpenPath to reject ../ path traversal")
	}
}
