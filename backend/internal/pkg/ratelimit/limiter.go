package ratelimit

import "context"

type Decision struct {
	Allowed   bool
	Remaining int64
	ResetInMs int64
}

type Limiter interface {
	Allow(ctx context.Context, key string, limit int64, windowSeconds int64) (Decision, error)
}
