package career

import (
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
)

func TestManifestIntHandlesNumericMetricTypes(t *testing.T) {
	metrics := map[string]any{
		"float": float64(645),
		"int":   int(3762),
		"text":  "not-a-number",
		"nil":   nil,
	}
	if manifestInt(metrics, "float") != 645 {
		t.Fatal("float metric was not read")
	}
	if manifestInt(metrics, "int") != 3762 {
		t.Fatal("int metric was not read")
	}
	if manifestInt(metrics, "text") != 0 || manifestInt(metrics, "missing") != 0 || manifestInt(metrics, "nil") != 0 {
		t.Fatal("invalid or missing metrics must become zero")
	}
}

func TestNetworkVersionSummaryBuildsMetricSnapshot(t *testing.T) {
	manifest := catalog.Manifest{
		Version:   "jobs-v1",
		CreatedAt: "2026-12-16T10:00:00+08:00",
		Input: catalog.ManifestInput{
			FileName: "jobs.xlsx",
			RowCount: 50000,
		},
		Lexicon: catalog.ManifestLexicon{Version: "lexicon-v1"},
		Metrics: map[string]any{
			"num_occupations":      float64(645),
			"num_edges":            float64(3762),
			"num_postings":         float64(50000),
			"num_skilled_postings": float64(36579),
			"num_skills_total":     float64(330),
		},
	}
	summary := networkVersionSummary(manifest, "jobs-v1", "jobs-v1")
	if !summary.Active || summary.OccupationCount != 645 || summary.EdgeCount != 3762 ||
		summary.PostingsCount != 50000 || summary.SkilledCount != 36579 || summary.SkillCount != 330 {
		t.Fatalf("unexpected summary: %+v", summary)
	}
	if summary.Warnings == nil {
		t.Fatal("warnings must be a JSON array, not nil")
	}
	rollback := networkVersionSummary(manifest, "jobs-v1", "jobs-v2")
	if rollback.Active {
		t.Fatal("a non-active version must not be marked active")
	}
}
