package contract

import "context"

type NotifyInput struct {
	TenantID     string
	UserID       string
	Title        string
	MarkdownBody string
	Tag          string
	Category     string // alert | report | ""
	Severity     string // critical | warning | info | ""
}

type PushPolicy struct {
	AlertPush  bool `json:"alert_push" gorm:"column:alert_push"`
	ReportPush bool `json:"report_push" gorm:"column:report_push"`
	QuietHours bool `json:"quiet_hours" gorm:"column:quiet_hours"`
}

// Service delivers Markdown digests and proactive alerts to Enterprise WeChat / Webhook channels.
type Service interface {
	Notify(ctx context.Context, in NotifyInput) (pushedCount int, err error)
	SendWebhookMarkdown(ctx context.Context, webhookURL, title, tag, markdownBody string) error
	TestChannel(ctx context.Context, tenantID, channelID string) (simulated bool, todayPushed int, err error)
	GetPushPolicy(ctx context.Context, tenantID string) PushPolicy
	SavePushPolicy(ctx context.Context, tenantID string, pol PushPolicy) error
}
