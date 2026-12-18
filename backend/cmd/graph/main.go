package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"slices"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network/neo4j"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	if len(os.Args) != 2 || (os.Args[1] != "import" && os.Args[1] != "verify") {
		return errors.New("usage: graph import|verify")
	}
	store, err := neo4j.New(os.Getenv("CAREER_GRAPH_URL"), os.Getenv("CAREER_GRAPH_PASSWORD"))
	if err != nil {
		return err
	}
	snapshot, err := network.Open(os.Getenv("CAREER_SNAPSHOT_DIR"))
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	defer cancel()
	if os.Args[1] == "import" {
		err = store.Import(ctx, snapshot)
	} else {
		err = store.Verify(ctx, snapshot)
	}
	if err != nil {
		return err
	}
	expected := map[string][]network.Edge{}
	for _, edge := range snapshot.Edges {
		expected[edge.Source] = append(expected[edge.Source], edge)
		expected[edge.Target] = append(expected[edge.Target], edge)
	}
	for _, role := range snapshot.Occupations {
		edges, err := store.Incident(ctx, snapshot.Publication, role.ID)
		if err != nil {
			return err
		}
		if !slices.Equal(edges, expected[role.ID]) {
			return fmt.Errorf("edge mismatch for %s", role.ID)
		}
	}
	fmt.Printf("verified version=%s jobs=%d occupations=%d skills=%d similarities=%d\n", snapshot.Publication.Version, snapshot.Jobs, len(snapshot.Occupations), len(snapshot.Skills), len(snapshot.Edges))
	return nil
}
