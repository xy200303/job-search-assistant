package filelink_test

import (
	"net/url"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
)

func TestSignerHourAlignedCacheAndScopeIsolation(t *testing.T) {
	s := filelink.NewSigner("unit-test-master-secret-32-bytes", 5*time.Hour)
	if !s.Enabled() {
		t.Fatal("expected signer to be enabled")
	}

	t1 := time.Date(2026, 11, 28, 10, 12, 5, 0, time.UTC)
	t2 := time.Date(2026, 11, 28, 10, 49, 55, 0, time.UTC)

	u1 := s.SignedAt("file_0193a8", t1)
	u2 := s.SignedAt("file_0193a8", t2)
	if u1 != u2 {
		t.Fatalf("expected identical hour-aligned URL within same hour window, got %q vs %q", u1, u2)
	}

	parsed, err := url.Parse(u1)
	if err != nil {
		t.Fatalf("parse signed url: %v", err)
	}
	exp := parsed.Query().Get(filelink.ParamExp)
	sig := parsed.Query().Get(filelink.ParamSig)

	if !s.VerifyMaterialAt(filelink.ScopeFilePreview, "file_0193a8", exp, sig, t1.Add(4*time.Hour)) {
		t.Fatal("expected valid signature within TTL")
	}
	// Cross-scope replay must fail
	if s.VerifyMaterialAt(filelink.ScopeSandboxPreview, "file_0193a8", exp, sig, t1) {
		t.Fatal("expected sandbox-preview scope to reject file-preview signature")
	}
	// Cross-file replay must fail
	if s.VerifyMaterialAt(filelink.ScopeFilePreview, "file_other", exp, sig, t1) {
		t.Fatal("expected signature bound to file_0193a8 to reject file_other")
	}
	// Expired link must fail
	if s.VerifyMaterialAt(filelink.ScopeFilePreview, "file_0193a8", exp, sig, t1.Add(7*time.Hour)) {
		t.Fatal("expected expired signature to fail")
	}

	// Sandbox relative path signature must verify only for exact (tenant, user, path)
	sbURL := s.SignedSandboxAt("t_1", "u_1", "out/report.xlsx", t1)
	sbParsed, err := url.Parse(sbURL)
	if err != nil {
		t.Fatalf("parse sandbox url: %v", err)
	}
	sbExp := sbParsed.Query().Get(filelink.ParamExp)
	sbSig := sbParsed.Query().Get(filelink.ParamSig)
	if !s.VerifyMaterialAt(filelink.ScopeSandboxPreview, filelink.SandboxMaterial("t_1", "u_1", "out/report.xlsx"), sbExp, sbSig, t1.Add(time.Hour)) {
		t.Fatal("expected valid sandbox signature")
	}
	if s.VerifyMaterialAt(filelink.ScopeSandboxPreview, filelink.SandboxMaterial("t_2", "u_1", "out/report.xlsx"), sbExp, sbSig, t1) {
		t.Fatal("expected cross-tenant sandbox signature replay to fail")
	}
	if s.VerifyMaterialAt(filelink.ScopeFilePreview, filelink.SandboxMaterial("t_1", "u_1", "out/report.xlsx"), sbExp, sbSig, t1) {
		t.Fatal("expected cross-scope sandbox signature replay to fail")
	}
}
