package career

import (
	"context"
	"fmt"
	"slices"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestAtlas(t *testing.T) {
	catalog := &Catalog{occupations: map[string]occupation{
		"a": {ID: "a", Count: 10, Rates: map[string]float64{"z": 1, "y": 1, "unknown": 2}},
		"b": {ID: "b"}, "c": {ID: "c"}, "d": {ID: "d"},
	}, names: map[string]string{"y": "Y", "z": "Z"},
		edges: []edge{{Source: "a", Target: "b", Weight: 0.4}, {Source: "c", Target: "b", Weight: 0.8}}}
	overview := catalog.overview(0).(gin.H)
	nodes := overview["nodes"].([]atlasNode)
	if len(overview["edges"].([]atlasEdge)) != 2 {
		t.Fatal("overview lost a similarity edge")
	}
	tail := catalog.overview(2).(gin.H)["edges"].([]atlasEdge)
	if !slices.Equal(tail, []atlasEdge{{Source: "c", Target: "b", Weight: 0.8}}) {
		t.Fatal("edge must travel with its source", tail)
	}
	if len(nodes) != 4 || nodes[1].Anchor != "c" || !slices.Equal(nodes[0].Skills, []string{"Y", "Z"}) {
		t.Fatal(nodes)
	}
	if !slices.Equal(catalog.shortestPath("c", "a"), []string{"c", "b", "a"}) || len(catalog.shortestPath("a", "d")) != 0 || len(catalog.shortestPath("a", "a")) != 1 {
		t.Fatal("invalid route")
	}
}

func TestJobNeighborhood(test *testing.T) {
	catalog := Catalog{
		occupations: map[string]occupation{"a": {Rates: map[string]float64{"ai": 1}}, "b": {}, "c": {}},
		edges:       []edge{{Source: "b", Target: "a", Weight: 0.9}},
		byRole:      map[string][]int{},
	}
	add := func(group, title string, skills ...string) {
		index := len(catalog.jobs)
		catalog.jobs = append(catalog.jobs, job{ID: fmt.Sprint(index), Occupation: group, Title: title})
		catalog.jobSkills = append(catalog.jobSkills, skills)
		catalog.byRole[group] = append(catalog.byRole[group], index)
	}
	add("a", "助理")
	add("a", "AI Agent开发工程师（工业场景）", "ai")
	add("b", "ai agent开发工程师（工业场景）", "ai")
	add("b", "AI训练师", "ai")
	add("b", "AI训练师…")
	add("c", "无关岗位", "ai")
	for index := range 25 {
		add("b", fmt.Sprintf("研发方向%d", index))
	}
	catalog.rankExamples()
	center, found := catalog.centerJob("a", "")
	if !found || center != 1 {
		test.Fatal("expected real title with relevant skills")
	}
	if _, found := catalog.centerJob("a", "3"); found {
		test.Fatal("accepted job from a different group")
	}
	result, err := catalog.expandJobs(context.Background(), center)
	if err != nil || len(result.Nearby) != 20 || result.Nearby[0].ID != "3" {
		test.Fatal(result, err)
	}
	reader := &graphExample{}
	catalog.graph = reader
	sparse, err := catalog.expandJobs(context.Background(), center)
	if err != nil || len(sparse.Nearby) != 1 || sparse.Nearby[0].ID != "0" {
		test.Fatal(sparse, err)
	}
}
