package career

import (
	"github.com/gin-gonic/gin"
	"slices"
	"testing"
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
