package catalog

import (
	"os"
	"path/filepath"
	"testing"
)

func writeTestFile(t *testing.T, dir, name, body string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestLoadCatalog(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, dir, "manifest.json", `{"schema_version":1,"version":"test-v1","input":{"row_count":2},"lexicon":{"version":"test-v1","skill_count":2,"categories":["编程语言","数据库"]},"metrics":{"num_occupations":2}}`)
	writeTestFile(t, dir, "skills.json", `{"version":"test-v1","skills":[{"code":"python","name":"Python","aliases":["Python"],"category":"编程语言","general":false},{"code":"sql","name":"SQL","aliases":["SQL"],"category":"数据库","general":false}]}`)
	writeTestFile(t, dir, "occupations.json", `[
		{"id":"occ-0001","name":"Python开发","posting_count":1,"degree":1,"skill_rates":{"python":1},"category_rates":{"编程语言":1},"top_titles":[{"title":"Python开发","count":1}],"education":null,"company_type":null,"salary_band_monthly":null},
		{"id":"occ-0002","name":"数据分析","posting_count":2,"degree":1,"skill_rates":{"sql":0.5},"category_rates":{"数据库":0.5},"top_titles":[{"title":"数据分析","count":2}],"education":null,"company_type":null,"salary_band_monthly":null}
	]`)
	writeTestFile(t, dir, "edges.json", `[{"source":"occ-0001","target":"occ-0002","weight":0.4,"base_similarity":0.4,"skill_similarity":0.1,"category_similarity":0.6,"education_factor":1,"salary_factor":1,"company_factor":1}]`)
	writeTestFile(t, dir, "jobs.jsonl", `{"job_id":"1","title":"Python开发","skills":["python"],"occupation_id":"occ-0001","description":"熟悉Python"}
{"job_id":"2","title":"数据分析","skills":["sql"],"occupation_id":"occ-0002","description":"熟悉SQL"}`)

	catalog, err := Load(dir)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if catalog.Version() != "test-v1" {
		t.Fatalf("Version() = %q", catalog.Version())
	}
	if catalog.JobCount() != 2 || catalog.OccupationCount() != 2 {
		t.Fatalf("unexpected counts: jobs=%d occupations=%d", catalog.JobCount(), catalog.OccupationCount())
	}
	occupations := catalog.Occupations()
	if occupations[0].Name != "数据分析" {
		t.Fatalf("occupations must be sorted by posting count: %s", occupations[0].Name)
	}
	if len(catalog.Neighbors("occ-0001")) != 1 {
		t.Fatalf("expected one neighbor")
	}
	if len(catalog.JobsForOccupation("occ-0002")) != 1 {
		t.Fatalf("expected one job for occupation")
	}
}

func TestLoadCatalogRejectsMissingOccupation(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, dir, "manifest.json", `{"schema_version":1,"version":"test-v1","input":{"row_count":1},"lexicon":{"version":"test-v1"}}`)
	writeTestFile(t, dir, "skills.json", `{"version":"test-v1","skills":[]}`)
	writeTestFile(t, dir, "occupations.json", `[]`)
	writeTestFile(t, dir, "edges.json", `[]`)
	writeTestFile(t, dir, "jobs.jsonl", `{"job_id":"1","title":"未知岗位","skills":[],"occupation_id":"occ-missing"}`)
	if _, err := Load(dir); err == nil {
		t.Fatal("expected missing occupation error")
	}
}
