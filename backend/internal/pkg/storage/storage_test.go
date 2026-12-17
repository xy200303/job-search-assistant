package storage_test

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/storage"
)

func TestLocalDriverTraversalGuardAndCOSPresign(t *testing.T) {
	tmp := t.TempDir()
	reg := storage.NewRegistry(
		config.UploadConfig{Mode: "cos", LocalDir: tmp},
		config.COSConfig{
			SecretID:      "AKIDEXAMPLE",
			SecretKey:     "SECRETKEYEXAMPLE",
			Bucket:        "aether-pm-1250000000",
			Region:        "ap-guangzhou",
			ExpireSeconds: 3600,
		},
	)

	if reg.DefaultDriverName() != "cos" {
		t.Fatalf("expected default driver cos, got %q", reg.DefaultDriverName())
	}

	// 1. Pure ASCII object key strips non-ASCII Chinese characters to avoid COS 403
	key := storage.BuildASCIIObjectKey("dossier", "ten_01", "a1b2c3d4", "戎安华府11月催缴研判方案.pdf")
	for i := 0; i < len(key); i++ {
		if key[i] > 127 {
			t.Fatalf("expected pure ASCII key, got %q", key)
		}
	}
	if !strings.HasSuffix(key, ".pdf") {
		t.Fatalf("expected .pdf extension in %q", key)
	}

	// 2. COS presigned PUT & signed GET URLs
	cosDrv, err := reg.For("cos")
	if err != nil {
		t.Fatalf("get cos driver: %v", err)
	}
	putURL, _, ok := cosDrv.PresignPut(key, 15*time.Minute)
	if !ok || !strings.Contains(putURL, "q-sign-algorithm=sha1") {
		t.Fatalf("expected valid COS presign PUT URL, got %q", putURL)
	}
	if _, _, ok := cosDrv.PresignPut("../escape.pdf", 15*time.Minute); ok {
		t.Fatal("expected traversal key to be rejected by COS driver")
	}

	// 3. Local driver always mounted & rejects ../ escape
	localDrv, err := reg.For("local")
	if err != nil {
		t.Fatalf("expected local fallback driver always mounted: %v", err)
	}
	if err := localDrv.Put("../outside.txt", bytes.NewReader([]byte("nope"))); err == nil {
		t.Fatal("expected local driver to reject ../ path traversal")
	}
	if err := localDrv.Put(key, bytes.NewReader([]byte("hello-dossier"))); err != nil {
		t.Fatalf("local put failed: %v", err)
	}
	got, err := localDrv.Read(key)
	if err != nil || string(got) != "hello-dossier" {
		t.Fatalf("local read mismatch: %q, err=%v", string(got), err)
	}
}
