package neo4j

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
)

type Store struct {
	endpoint string
	password string
	client   *http.Client
}

func New(address, password string) (*Store, error) {
	parsed, err := url.Parse(address)
	if err != nil || parsed.Hostname() == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || (parsed.Scheme != "http" && parsed.Scheme != "https") || password == "" {
		return nil, errors.New("invalid Neo4j configuration")
	}
	return &Store{endpoint: strings.TrimRight(address, "/") + "/db/neo4j/query/v2", password: password, client: &http.Client{Timeout: 90 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}

type params = map[string]any

func (store *Store) query(ctx context.Context, statement string, args params) ([][]json.RawMessage, error) {
	payload, err := json.Marshal(params{"statement": statement, "parameters": args})
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, store.endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	request.SetBasicAuth("neo4j", store.password)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := store.client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode/100 != 2 {
		return nil, fmt.Errorf("Neo4j HTTP %d", response.StatusCode)
	}
	var result struct {
		Data   *struct{ Values [][]json.RawMessage }
		Errors []struct{ Code string }
	}
	if err = json.NewDecoder(io.LimitReader(response.Body, 8<<20)).Decode(&result); err != nil {
		return nil, err
	}
	if len(result.Errors) > 0 {
		return nil, fmt.Errorf("Neo4j error %s", result.Errors[0].Code)
	}
	if result.Data == nil {
		return nil, errors.New("missing Neo4j data")
	}
	return result.Data.Values, nil
}

func (store *Store) Incident(ctx context.Context, publication network.Publication, id string) ([]network.Edge, error) {
	rows, err := store.query(ctx, `
 MATCH (:CareerRelease {version:$version,digest:$digest,ready:true})
 MATCH (source:Occupation {version:$version,id:$id})
 OPTIONAL MATCH (source)-[edge:SIMILAR]-(other:Occupation {version:$version})
 RETURN properties(edge) ORDER BY edge.ordinal`, params{"version": publication.Version, "digest": publication.Digest, "id": id})
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errors.New("graph publication or occupation unavailable")
	}
	edges := make([]network.Edge, 0, len(rows))
	for _, row := range rows {
		if len(row) != 1 {
			return nil, errors.New("invalid graph response")
		}
		if string(row[0]) == "null" && len(rows) == 1 {
			return edges, nil
		}
		var edge network.Edge
		if err = json.Unmarshal(row[0], &edge); err != nil || (edge.Source != id && edge.Target != id) {
			return nil, errors.New("invalid incident edge")
		}
		edges = append(edges, edge)
	}
	return edges, nil
}
