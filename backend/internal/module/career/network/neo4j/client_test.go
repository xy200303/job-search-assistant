package neo4j

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
)

func TestIncident(test *testing.T) {
	for _, sample := range []struct {
		body string
		want int
	}{
		{`{"data":{"values":[[{"source":"a","target":"b","weight":0.7}]]}}`, 1},
		{`{"data":{"values":[[null]]}}`, 0},
		{`{"data":{"values":[]}}`, -1},
		{`{"errors":[{"code":"Unavailable"}]}`, -1},
		{`{"data":{"values":[[{"source":"other","target":"b"}]]}}`, -1},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			if request.URL.Path != "/db/neo4j/query/v2" || request.Method != "POST" {
				test.Error("invalid endpoint")
			}
			writer.WriteHeader(202)
			fmt.Fprint(writer, sample.body)
		}))
		store, err := New(server.URL, "unit-test")
		if err != nil {
			test.Fatal(err)
		}
		result, err := store.Incident(context.Background(), network.Publication{Version: "v1", Digest: "abc"}, "a")
		server.Close()
		if (err != nil) != (sample.want < 0) || (err == nil && len(result) != sample.want) {
			test.Fatal(sample, err)
		}
	}
}
