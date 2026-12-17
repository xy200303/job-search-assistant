package contract

import "context"

// Service executes user & enterprise cron-scheduled Agent tasks (`scheduled_tasks`).
type Service interface {
	TriggerNow(ctx context.Context, tenantID, userID, taskID string) (runID string, err error)
}
