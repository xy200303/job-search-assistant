import {
  BellOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  FileTextOutlined,
  PlusOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SendOutlined,
  SettingOutlined,
  WechatOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Checkbox,
  Col,
  Flex,
  Form,
  Input,
  Modal,
  QRCode,
  Row,
  Skeleton,
  Space,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { useAuthStore } from '@/stores/useAuthStore';
import { type AssistantChannelItem, L } from '@/types/domain';

interface EnrichedChannelItem extends AssistantChannelItem {
  hasWebhook?: boolean;
}

interface WebhookBindFormValues {
  name: string;
  webhookUrl: string;
  scopeLabel?: string;
  verifyNow?: boolean;
}

function channelTypeLabel(
  type: AssistantChannelItem['channelType'],
  t: (key: string) => string,
): string {
  if (type === 'wecom') return t('assistantPage.typeWecom');
  return t('assistantPage.typeWechat');
}

export function AssistantModule() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [channels, setChannels] = useState<EnrichedChannelItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [bindModalOpen, setBindModalOpen] = useState(false);
  const [bindMode, setBindMode] = useState<'webhook' | 'qr'>('webhook');
  const [submittingBind, setSubmittingBind] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [pushHigh, setPushHigh] = useState(true);
  const [pushSched, setPushSched] = useState(true);
  const [quietHours, setQuietHours] = useState(true);
  const [bindForm] = Form.useForm<WebhookBindFormValues>();

  const loadChannels = useCallback(() => {
    if (!accessToken) {
      setChannels([]);
      setLoadError(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    void Promise.all([
      hubApi.listAssistantChannels(accessToken, tenantId),
      hubApi.getAssistantPolicies(accessToken, tenantId).catch(() => null),
    ])
      .then(([rows, pol]) => {
        setChannels(
          rows.map((r) => ({
            id: r.id,
            channelType: r.channel_type,
            name: { zh: r.name, en: r.name },
            externalId: r.external_id,
            scopeLabel: { zh: r.scope_label, en: r.scope_label },
            status: r.status,
            todayPushed: r.today_pushed,
            hasWebhook: r.has_webhook,
          })),
        );
        if (pol) {
          setPushHigh(pol.alert_push);
          setPushSched(pol.report_push);
          setQuietHours(pol.quiet_hours);
        }
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [accessToken, tenantId]);

  const persistPushPolicies = async (next: {
    alert_push: boolean;
    report_push: boolean;
    quiet_hours: boolean;
  }) => {
    setPushHigh(next.alert_push);
    setPushSched(next.report_push);
    setQuietHours(next.quiet_hours);
    if (!accessToken) return;
    try {
      await hubApi.updateAssistantPolicies(accessToken, next, tenantId);
      void message.success(t('common.savedSuccess'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
      loadChannels();
    }
  };

  useEffect(() => {
    loadChannels();
  }, [loadChannels]);

  const handleTestPush = async (ch: EnrichedChannelItem) => {
    if (!accessToken) return;
    setTestingId(ch.id);
    try {
      const res = await hubApi.testAssistantChannel(accessToken, ch.id, tenantId);
      setChannels((prev) =>
        prev.map((item) => (item.id === ch.id ? { ...item, todayPushed: res.today_pushed } : item)),
      );
      void message.success(t('assistantPage.testPushSent'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setTestingId(null);
    }
  };

  const handleCreateWebhookChannel = async (vals: WebhookBindFormValues) => {
    if (!accessToken) return;
    setSubmittingBind(true);
    try {
      const created = await hubApi.createAssistantChannel(
        accessToken,
        {
          channel_type: 'wecom',
          name: vals.name,
          webhook_url: vals.webhookUrl,
          scope_label: vals.scopeLabel,
          verify_now: Boolean(vals.verifyNow),
        },
        tenantId,
      );
      setChannels((prev) => [
        ...prev,
        {
          id: created.id,
          channelType: created.channel_type,
          name: { zh: created.name, en: created.name },
          externalId: created.external_id,
          scopeLabel: { zh: created.scope_label, en: created.scope_label },
          status: created.status,
          todayPushed: created.today_pushed,
          hasWebhook: true,
        },
      ]);
      bindForm.resetFields();
      setBindModalOpen(false);
      void message.success(t('common.savedSuccess'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setSubmittingBind(false);
    }
  };

  const policyCards = [
    {
      key: 'high',
      icon: <BellOutlined />,
      title: t('assistantPage.policyAlertTitle'),
      desc: t('assistantPage.policyAlertDesc'),
      checked: pushHigh,
      onChange: (val: boolean) =>
        void persistPushPolicies({ alert_push: val, report_push: pushSched, quiet_hours: quietHours }),
    },
    {
      key: 'sched',
      icon: <FileTextOutlined />,
      title: t('assistantPage.policyReportTitle'),
      desc: t('assistantPage.policyReportDesc'),
      checked: pushSched,
      onChange: (val: boolean) =>
        void persistPushPolicies({ alert_push: pushHigh, report_push: val, quiet_hours: quietHours }),
    },
    {
      key: 'quiet',
      icon: <ClockCircleOutlined />,
      title: t('assistantPage.policyQuietTitle'),
      desc: t('assistantPage.policyQuietDesc'),
      checked: quietHours,
      onChange: (val: boolean) =>
        void persistPushPolicies({ alert_push: pushHigh, report_push: pushSched, quiet_hours: val }),
    },
  ];

  return (
    <div className="dsh-module-wrap">
      {/* Clean Page Header */}
      <Flex align="flex-start" justify="space-between" wrap gap={12} style={{ marginBottom: 18 }}>
        <div style={{ minWidth: 0 }}>
          <Flex align="center" gap={8}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t('assistantPage.title')}
            </Typography.Title>
            {!loading && (
              <Tag className="tabular-nums" style={{ marginInlineEnd: 0 }}>
                {channels.length}
              </Tag>
            )}
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 13, display: 'block', marginTop: 4 }}>
            {t('assistantPage.subtitle')}
          </Typography.Text>
        </div>
        <Space size={8}>
          <Tooltip title={t('common.refresh')}>
            <Button
              aria-label={t('common.refresh')}
              icon={<ReloadOutlined spin={loading} />}
              onClick={loadChannels}
            />
          </Tooltip>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setBindModalOpen(true)}>
            {t('assistantPage.bindBtn')}
          </Button>
        </Space>
      </Flex>

      {loadError && (
        <Alert
          type="error"
          showIcon
          title={t('common.loadFailed')}
          style={{ marginBottom: 16 }}
          action={
            <Button size="small" onClick={loadChannels}>
              {t('common.retry')}
            </Button>
          }
        />
      )}

      <Tabs
        items={[
          {
            key: 'channels',
            label: (
              <Space size={6}>
                <WechatOutlined />
                <span>{t('assistantPage.tabConnect')}</span>
              </Space>
            ),
            children: (
              <Row gutter={[16, 16]} style={{ paddingTop: 4 }}>
                {loading && channels.length === 0
                  ? [1, 2].map((sk) => (
                      <Col xs={24} md={12} lg={8} key={`sk_${sk}`}>
                        <div className="dsh-assist-card">
                          <Skeleton active paragraph={{ rows: 3 }} />
                        </div>
                      </Col>
                    ))
                  : channels.map((ch) => {
                  const online = ch.status === 'connected';
                  return (
                    <Col xs={24} md={12} lg={8} key={ch.id}>
                      <div className="dsh-assist-card">
                        <Flex align="flex-start" justify="space-between" gap={12}>
                          <Flex align="center" gap={12} style={{ minWidth: 0 }}>
                            <span className="dsh-assist-icon-tile is-wechat" aria-hidden="true">
                              <WechatOutlined />
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <Typography.Text
                                strong
                                ellipsis={{ tooltip: L(locale, ch.name) }}
                                style={{ display: 'block', fontSize: 14.5 }}
                              >
                                {L(locale, ch.name)}
                              </Typography.Text>
                              <Flex align="center" gap={6} wrap style={{ marginTop: 4 }}>
                                <Tag style={{ marginInlineEnd: 0, fontSize: 11.5 }}>
                                  {channelTypeLabel(ch.channelType, t)}
                                </Tag>
                                {ch.hasWebhook && (
                                  <Tag color="processing" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                    {t('assistantPage.webhookConfiguredTag')}
                                  </Tag>
                                )}
                                <Badge
                                  status={online ? 'success' : 'default'}
                                  text={
                                    <span style={{ fontSize: 12, color: 'var(--ant-color-text-secondary)' }}>
                                      {online ? t('common.online') : t('common.paused')}
                                    </span>
                                  }
                                />
                              </Flex>
                            </div>
                          </Flex>

                          <Switch
                            size="small"
                            style={{ flexShrink: 0, marginTop: 2 }}
                            checked={online}
                            onChange={(checked) => {
                              const nextStatus = checked ? 'connected' : 'paused';
                              setChannels((prev) =>
                                prev.map((item) =>
                                  item.id === ch.id ? { ...item, status: nextStatus } : item,
                                ),
                              );
                              if (accessToken) {
                                void hubApi
                                  .toggleAssistantChannel(accessToken, ch.id, nextStatus, tenantId)
                                  .catch(() => undefined);
                              }
                              void message.success(t('common.savedSuccess'));
                            }}
                          />
                        </Flex>

                        <div className="dsh-assist-card-meta">
                          <Typography.Text type="secondary" ellipsis style={{ fontSize: 12.5, display: 'block' }}>
                            {L(locale, ch.scopeLabel)}
                          </Typography.Text>
                          {ch.externalId && (
                            <Typography.Text
                              type="secondary"
                              ellipsis
                              className="tabular-nums"
                              style={{ fontSize: 11.5, display: 'block', marginTop: 4 }}
                            >
                              {ch.externalId}
                            </Typography.Text>
                          )}
                        </div>

                        <div className="dsh-assist-card-foot">
                          <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                            {t('assistantPage.todayPushed', { count: ch.todayPushed })}
                          </Typography.Text>
                          <Space size={2}>
                            <Button
                              type="text"
                              size="small"
                              icon={<SendOutlined />}
                              loading={testingId === ch.id}
                              disabled={!online}
                              onClick={() => void handleTestPush(ch)}
                            >
                              {t('assistantPage.testPushBtn')}
                            </Button>
                            <Button
                              type="text"
                              danger
                              size="small"
                              aria-label={t('common.delete')}
                              icon={<DeleteOutlined />}
                              onClick={() => setDeleteTargetId(ch.id)}
                            />
                          </Space>
                        </div>
                      </div>
                    </Col>
                  );
                })}

                <Col xs={24} md={12} lg={8}>
                  <button
                    type="button"
                    className="dsh-assist-card dsh-assist-card--add"
                    onClick={() => setBindModalOpen(true)}
                  >
                    <span className="dsh-assist-add-icon" aria-hidden="true">
                      <PlusOutlined />
                    </span>
                    <Typography.Text strong style={{ fontSize: 14 }}>
                      {t('assistantPage.bindBtn')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('assistantPage.addCardDesc')}
                    </Typography.Text>
                  </button>
                </Col>
              </Row>
            ),
          },
          {
            key: 'settings',
            label: (
              <Space size={6}>
                <SettingOutlined />
                <span>{t('assistantPage.tabConfig')}</span>
              </Space>
            ),
            children: (
              <Row gutter={[16, 16]} style={{ paddingTop: 4 }}>
                {policyCards.map((item) => (
                  <Col xs={24} md={8} key={item.key}>
                    <div className="dsh-assist-card dsh-assist-card--policy">
                      <Flex align="center" justify="space-between" gap={10}>
                        <Flex align="center" gap={10} style={{ minWidth: 0 }}>
                          <span className="dsh-assist-icon-tile is-policy" aria-hidden="true">
                            {item.icon}
                          </span>
                          <Typography.Text strong style={{ fontSize: 14 }}>
                            {item.title}
                          </Typography.Text>
                        </Flex>
                        <Switch
                          size="small"
                          checked={item.checked}
                          onChange={(val) => {
                            item.onChange(val);
                          }}
                        />
                      </Flex>
                      <Typography.Text
                        type="secondary"
                        style={{ fontSize: 12.5, lineHeight: 1.6, marginTop: 12, display: 'block' }}
                      >
                        {item.desc}
                      </Typography.Text>
                    </div>
                  </Col>
                ))}
              </Row>
            ),
          },
        ]}
      />

      <Modal
        open={bindModalOpen}
        centered
        width={480}
        title={t('assistantPage.bindModalTitle')}
        footer={
          bindMode === 'webhook' ? (
            <Flex justify="flex-end" gap={24}>
              <Button style={{ minWidth: 108 }} onClick={() => setBindModalOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="primary" loading={submittingBind} onClick={() => bindForm.submit()}>
                {t('common.save')}
              </Button>
            </Flex>
          ) : null
        }
        onCancel={() => setBindModalOpen(false)}
      >
        <Tabs
          activeKey={bindMode}
          onChange={(k) => setBindMode(k as 'webhook' | 'qr')}
          items={[
            {
              key: 'webhook',
              label: (
                <Space size={6}>
                  <WechatOutlined />
                  <span>{t('assistantPage.bindTabWebhook')}</span>
                </Space>
              ),
              children: (
                <Form<WebhookBindFormValues>
                  form={bindForm}
                  layout="vertical"
                  initialValues={{ verifyNow: true }}
                  onFinish={(vals) => void handleCreateWebhookChannel(vals)}
                >
                  <Form.Item
                    name="name"
                    label={t('assistantPage.channelNameLabel')}
                    rules={[{ required: true }]}
                  >
                    <Input placeholder={t('assistantPage.channelNamePlaceholder')} />
                  </Form.Item>
                  <Form.Item
                    name="webhookUrl"
                    label={t('assistantPage.webhookUrlLabel')}
                    rules={[{ required: true }]}
                  >
                    <Input spellCheck={false} placeholder={t('assistantPage.webhookUrlPlaceholder')} />
                  </Form.Item>
                  <Form.Item name="scopeLabel" label={t('assistantPage.scopeInputLabel')}>
                    <Input placeholder={t('assistantPage.policyReportDesc')} />
                  </Form.Item>
                  <Form.Item name="verifyNow" valuePropName="checked" style={{ marginBottom: 0 }}>
                    <Checkbox>{t('assistantPage.verifyOnBindLabel')}</Checkbox>
                  </Form.Item>
                </Form>
              ),
            },
            {
              key: 'qr',
              label: (
                <Space size={6}>
                  <QrcodeOutlined />
                  <span>{t('assistantPage.bindTabQr')}</span>
                </Space>
              ),
              children: (
                <Flex vertical align="center" gap={12} style={{ padding: '16px 0 8px' }}>
                  <QRCode value={window.location.origin} size={184} />
                  <Typography.Text type="secondary" style={{ fontSize: 13, textAlign: 'center' }}>
                    {t('assistantPage.scanToBindHint')}
                  </Typography.Text>
                </Flex>
              ),
            },
          ]}
        />
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTargetId)}
        title={t('common.delete')}
        description={t('assistantPage.deleteChannelConfirm')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (!deleteTargetId || !accessToken) return;
          const id = deleteTargetId;
          setDeleteTargetId(null);
          void hubApi
            .deleteAssistantChannel(accessToken, id, tenantId)
            .then(() => {
              setChannels((prev) => prev.filter((it) => it.id !== id));
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) => message.error(err instanceof Error ? err.message : t('common.actionFailed')));
        }}
      />
    </div>
  );
}
