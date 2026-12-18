package career

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
)

type graphExample struct {
	publication network.Publication
	edges       []network.Edge
	failed      bool
}

func (reader *graphExample) Incident(ctx context.Context, publication network.Publication, id string) ([]network.Edge, error) {
	reader.publication = publication
	if reader.failed {
		return nil, errors.New("unavailable")
	}
	return reader.edges, ctx.Err()
}

func TestGraphParityAndFallback(test *testing.T) {
	reader := &graphExample{}
	catalog := &Catalog{version: "v2", occupations: map[string]occupation{"one": {Name: "One"}, "two": {Name: "Two"}, "three": {Name: "Three"}},
		edges: []edge{{Source: "one", Target: "two", Weight: 0.6}, {Source: "three", Target: "one", Weight: 0.9}}}
	query := func() string {
		payload, err := catalog.Related(context.Background(), "one")
		if err != nil {
			test.Fatal(err)
		}
		encoded, err := json.Marshal(payload)
		if err != nil {
			test.Fatal(err)
		}
		return string(encoded)
	}
	baseline := query()
	catalog.graph = reader
	catalog.publication = network.Publication{Version: "v2", Digest: "sample"}
	reader.edges = catalog.edges
	if query() != baseline || reader.publication != catalog.publication {
		test.Fatal("wrong graph query")
	}
	reader.edges = nil
	if query() == baseline {
		test.Fatal("ignored graph result")
	}
	reader.failed = true
	if query() != baseline {
		test.Fatal("unexpected fallback")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := catalog.Related(ctx, "one"); !errors.Is(err, context.Canceled) {
		test.Fatal("ignored cancellation")
	}
}
