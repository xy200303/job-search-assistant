package contract

import "context"

type NotifyInput struct {
	TenantID     string
	UserID       string
	Title        string
	MarkdownBody string
	Tag          string
}

// Service delivers Markdown digests and proactive alerts to Enterprise WeChat / Webhook channels.
type Service interface {
	Notify(ctx context.Context, in NotifyInput) (pushedCount int, err error)
	SendWebhookMarkdown(ctx context.Context, webhookURL, title, tag, markdownBody string) error
	TestChannel(ctx context.Context, tenantID, channelID string) (simulated bool, todayPushed int, err error)
}
