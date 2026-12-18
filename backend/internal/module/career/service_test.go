package career

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestPublishedSnapshot(t *testing.T) {
	dir := os.Getenv("CAREER_TEST_SNAPSHOT")
	if dir == "" {
		t.Skip("set CAREER_TEST_SNAPSHOT to a published snapshot")
	}
	c, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	jobs, err := c.Search("数据分析", "", "", 0)
	if err != nil {
		t.Fatal(err)
	}
	rows := jobs.(map[string]any)["jobs"].([]job)
	if len(rows) != 5 || !strings.Contains(rows[0].Title+" "+rows[0].Company, "数据分析") {
		t.Fatal("unexpected search results")
	}
	matches, err := c.Match([]string{"SQL", "Python"})
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(matches)
	if !strings.Contains(string(data), "weighted_skill_coverage") {
		t.Fatal("missing occupation matches")
	}
	if _, err := c.Related(context.Background(), rows[0].Occupation); err != nil {
		t.Fatal(err)
	}
	t.Logf("version=%s jobs=%d occupations=%d", c.version, len(c.jobs), len(c.occupations))
}

func TestCareerBoundaries(t *testing.T) {
	c := &Catalog{occupations: map[string]occupation{"a": {ID: "a", Rates: map[string]float64{"x": 3, "y": 1}}}, codes: map[string]string{"x": "x", "z": "z"}, names: map[string]string{"x": "X", "y": "Y", "z": "Z"}}
	if _, err := c.Related(context.Background(), "invalid"); err == nil {
		t.Fatal("accepted unknown ID")
	}
	if _, err := c.Match([]string{"unknown"}); err == nil {
		t.Fatal("accepted unknown skill")
	}
	if _, err := c.Search("", "", "", -1); err == nil {
		t.Fatal("accepted unbounded search")
	}
	v, err := c.Match([]string{"X", "X", "Z"})
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(v)
	if !strings.Contains(string(data), `"weighted_skill_coverage":0.75`) {
		t.Fatal(string(data))
	}
}
