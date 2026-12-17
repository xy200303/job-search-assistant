package contract

import "context"

type OperationLogInput struct {
	TenantID   string
	OperatorID string
	Module     string
	Action     string
	TargetID   string
	RequestIP  string
	StatusCode int
}

// Service records sanitized operation & tool execution audit logs (partitioned monthly).
type Service interface {
	RecordOperation(ctx context.Context, in OperationLogInput) error
}
