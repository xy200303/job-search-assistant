package database_test

import (
	"io/fs"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
)

func TestMigrationsGooseDirectivesAndUniqueVersions(t *testing.T) {
	entries, err := fs.ReadDir(database.MigrationsFS, "migrations")
	if err != nil {
		t.Fatalf("read embedded migrations: %v", err)
	}
	if len(entries) == 0 {
		t.Fatal("expected at least 1 baseline migration")
	}

	seenVersions := make(map[string]string)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		parts := strings.SplitN(entry.Name(), "_", 2)
		if len(parts) < 2 {
			t.Fatalf("invalid migration filename %q: must be <version>_<name>.sql", entry.Name())
		}
		ver := parts[0]
		if prev, dup := seenVersions[ver]; dup {
			t.Fatalf("duplicate goose migration version %s: %s and %s", ver, prev, entry.Name())
		}
		seenVersions[ver] = entry.Name()

		raw, err := fs.ReadFile(database.MigrationsFS, "migrations/"+entry.Name())
		if err != nil {
			t.Fatalf("read %s: %v", entry.Name(), err)
		}
		if !strings.Contains(string(raw), "-- +goose Up") {
			t.Fatalf("migration %s missing required '-- +goose Up' directive", entry.Name())
		}
	}
}
