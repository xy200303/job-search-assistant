package contract

import "context"

// Service reads only the operator-published recruitment snapshot.
type Service interface {
	Search(query, city, occupationID string, offset int) (any, error)
	Match(skills []string) (any, error)
	Related(ctx context.Context, id string) (any, error)
}
