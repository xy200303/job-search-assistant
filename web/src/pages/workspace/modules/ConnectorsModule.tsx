import {
  ApiOutlined,
  CalculatorOutlined,
  DeleteOutlined,
  DesktopOutlined,
  FolderOpenOutlined,
  KeyOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Col,
  Divider,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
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
import { EnterpriseFormDrawer } from '@/components/admin/EnterpriseFormDrawer';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { ConnectorAuthModal } from '@/components/common/ConnectorAuthModal';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import {
  type ConnectorUserAuthMode,
  type DesktopDeviceRow,
  type EventRuleItem,
  L,
} from '@/types/domain';

interface WorkspaceConnectorFormValues {
  code: string;
  name: string;
  targetSystemUrl: string;
  userAuthMode: ConnectorUserAuthMode;
  hasMcp: boolean;
  hasEventStream: boolean;
  endpointUrl: string;
  authSecret?: string;
  transport: string;
  eventWindowSec: number;
}

function formatActionMode(mode: EventRuleItem['actionMode'], t: (k: string) => string): string {
  if (mode === 'agent_triage') return t('connectorsPage.modeAgentTriage');
  if (mode === 'auto_workflow') return t('connectorsPage.modeAutoWorkflow');
  if (mode === 'notify_only') return t('connectorsPage.modeNotifyOnly');
  return t('connectorsPage.modeDrop');
}

export function ConnectorsModule() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const permissions = useAuthStore((s) => s.permissions);
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);

  const connectors = useChatStore((s) => s.connectors);
  const setConnectorEnabled = useChatStore((s) => s.setConnectorEnabled);
  const probeConnectorById = useChatStore((s) => s.probeConnectorById);
  const deleteConnectorById = useChatStore((s) => s.deleteConnectorById);
  const bindConnectorCredential = useChatStore((s) => s.bindConnectorCredential);
  const unbindConnectorCredential = useChatStore((s) => s.unbindConnectorCredential);
  const registerConnector = useChatStore((s) => s.registerConnector);
  const refreshSessionsAndDossiers = useChatStore((s) => s.refreshSessionsAndDossiers);

  const canManageEnterprise =
    isSuperAdmin ||
    permissions.includes('tenant.connector.manage') ||
    permissions.includes('tenant.connector.list');

  const [eventRules, setEventRules] = useState<EventRuleItem[]>([]);
  const [devices, setDevices] = useState<DesktopDeviceRow[]>([]);
  const [subLoading, setSubLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authTargetId, setAuthTargetId] = useState<string | null>(null);
  const [unbindTargetId, setUnbindTargetId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [simulatingEvent, setSimulatingEvent] = useState(false);

  const loadRulesAndDevices = useCallback(() => {
    if (!accessToken) {
      setEventRules([]);
      setDevices([]);
      setLoadError(false);
      return;
    }
    setSubLoading(true);
    setLoadError(false);
    void Promise.all([
      hubApi.listEventRules(accessToken, tenantId).then((rows) => {
        setEventRules(
          rows.map((r) => ({
            id: r.id,
            sourceCode: r.source_code,
            pattern: r.pattern,
            minSeverity: r.min_severity,
            actionMode: r.action_mode,
            windowSec: r.window_sec,
            enabled: r.enabled,
          })),
        );
      }),
      hubApi.listWorkspaceDevices(accessToken, tenantId).then((rows) => {
        setDevices(
          rows.map((d) => ({
            id: d.id,
            name: { zh: d.name, en: d.name },
            owner: { zh: d.owner, en: d.owner },
            fingerprint: d.fingerprint,
            status: d.status,
            authorizedDirs: d.authorized_dirs,
            lastHeartbeat: d.last_heartbeat,
          })),
        );
      }),
    ])
      .catch(() => setLoadError(true))
      .finally(() => setSubLoading(false));
  }, [accessToken, tenantId]);

  useEffect(() => {
    loadRulesAndDevices();
  }, [loadRulesAndDevices]);

  const handleProbe = async (id: string) => {
    setProbingId(id);
    try {
      const res = await probeConnectorById(id);
      if (res.ok) {
        void message.success(
          t('connectorsPage.probeSuccess', { count: res.tools_count, ms: res.latency_ms }),
        );
      } else {
        void message.warning(
          t('connectorsPage.probeFailed', { err: res.error || t('common.actionFailed') }),
        );
      }
    } catch (err: unknown) {
      void message.error(
        t('connectorsPage.probeFailed', {
          err: err instanceof Error ? err.message : t('common.actionFailed'),
        }),
      );
    } finally {
      setProbingId(null);
    }
  };

  const handleSimulateEvent = async () => {
    if (!accessToken) return;
    setSimulatingEvent(true);
    try {
      await hubApi.simulateEvent(accessToken, {}, tenantId);
      void message.success(t('workspace.inboxSimulatedToast'));
      setTimeout(() => {
        void refreshSessionsAndDossiers();
      }, 3500);
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setSimulatingEvent(false);
    }
  };

  const authTarget = connectors.find((c) => c.id === authTargetId) ?? null;
  const unbindTarget = connectors.find((c) => c.id === unbindTargetId) ?? null;

  return (
    <div className="dsh-module-wrap">
      {/* Clean Page Header */}
      <Flex align="flex-start" justify="space-between" wrap gap={12} style={{ marginBottom: 18 }}>
        <div style={{ minWidth: 0 }}>
          <Flex align="center" gap={8}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t('connectorsPage.title')}
            </Typography.Title>
            <Tag className="tabular-nums" style={{ marginInlineEnd: 0 }}>
              {connectors.length}
            </Tag>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 13, display: 'block', marginTop: 4 }}>
            {t('connectorsPage.subtitle')}
          </Typography.Text>
        </div>
        <Space wrap>
          <Tooltip title={t('common.refresh')}>
            <Button
              aria-label={t('common.refresh')}
              icon={<ReloadOutlined spin={subLoading} />}
              onClick={() => {
                loadRulesAndDevices();
                void refreshSessionsAndDossiers();
              }}
            />
          </Tooltip>
          <Button
            icon={<ThunderboltOutlined />}
            loading={simulatingEvent}
            onClick={() => void handleSimulateEvent()}
          >
            {t('connectorsPage.simulateEventBtn')}
          </Button>
          {canManageEnterprise && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setDrawerOpen(true)}>
              {t('connectorsPage.addMcp')}
            </Button>
          )}
        </Space>
      </Flex>

      {loadError && (
        <Alert
          type="error"
          showIcon
          title={t('common.loadFailed')}
          style={{ marginBottom: 16 }}
          action={
            <Button size="small" onClick={loadRulesAndDevices}>
              {t('common.retry')}
            </Button>
          }
        />
      )}

      <Tabs
        items={[
          {
            key: 'mcp',
            label: (
              <Space size={6}>
                <ApiOutlined />
                <span>{t('connectorsPage.tabMcp')}</span>
              </Space>
            ),
            children: (
              <Row gutter={[16, 16]} style={{ paddingTop: 4 }}>
                {connectors.map((item) => {
                  const isBuiltin = item.sourceType === 'builtin' || Boolean(item.isBuiltin);
                  return (
                    <Col xs={24} md={12} key={item.id}>
                      <div className="dsh-assist-card">
                        <Flex align="flex-start" justify="space-between" gap={12}>
                          <Flex align="center" gap={12} style={{ minWidth: 0 }}>
                            <span
                              className={`dsh-assist-icon-tile ${isBuiltin ? 'is-primary' : 'is-neutral'}`}
                              aria-hidden="true"
                            >
                              {isBuiltin ? <CalculatorOutlined /> : <ApiOutlined />}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <Flex align="center" gap={8} wrap>
                                <Typography.Text
                                  strong
                                  ellipsis={{ tooltip: L(locale, item.name) }}
                                  style={{ fontSize: 14.5 }}
                                >
                                  {L(locale, item.name)}
                                </Typography.Text>
                                <Tag style={{ marginInlineEnd: 0, fontSize: 11.5 }}>
                                  {isBuiltin
                                    ? t('connectorsPage.sourceBuiltin')
                                    : t('connectorsPage.sourceExternal')}
                                </Tag>
                              </Flex>
                              <Typography.Text
                                type="secondary"
                                ellipsis
                                style={{ fontSize: 12, display: 'block', marginTop: 3 }}
                              >
                                <LinkOutlined style={{ marginInlineEnd: 4 }} />
                                {item.targetSystemUrl || item.endpointUrl}
                              </Typography.Text>
                            </div>
                          </Flex>

                          <Switch
                            size="small"
                            style={{ flexShrink: 0, marginTop: 2 }}
                            checked={item.enabled}
                            disabled={!canManageEnterprise || isBuiltin}
                            onChange={(checked) => {
                              setConnectorEnabled(item.id, checked);
                              void message.success(t('common.savedSuccess'));
                            }}
                          />
                        </Flex>

                        {/* Personal Account Authorization Bar */}
                        <div className="dsh-conn-auth-bar">
                          <Flex align="center" justify="space-between" wrap gap={8}>
                            <Flex align="center" gap={8} wrap style={{ minWidth: 0 }}>
                              <KeyOutlined style={{ color: 'var(--ant-color-text-tertiary)', fontSize: 13 }} />
                              {item.userAuthMode === 'none' ? (
                                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                                  {t('connectorsPage.noAuthNeeded')}
                                </Typography.Text>
                              ) : item.myCredential?.status === 'valid' ? (
                                <Space size={6}>
                                  <Badge
                                    status="success"
                                    text={
                                      <span style={{ fontSize: 12.5 }}>{t('connectorsPage.boundValid')}</span>
                                    }
                                  />
                                  <Typography.Text
                                    type="secondary"
                                    className="tabular-nums"
                                    style={{ fontSize: 12 }}
                                  >
                                    {item.myCredential.accountMask}
                                  </Typography.Text>
                                </Space>
                              ) : item.myCredential?.status === 'expired' ? (
                                <Space size={6}>
                                  <Badge
                                    status="warning"
                                    text={
                                      <span style={{ fontSize: 12.5, color: 'var(--ant-color-warning)' }}>
                                        {t('connectorsPage.boundExpired')}
                                      </span>
                                    }
                                  />
                                  <Typography.Text
                                    type="secondary"
                                    className="tabular-nums"
                                    style={{ fontSize: 12 }}
                                  >
                                    {item.myCredential.accountMask}
                                  </Typography.Text>
                                </Space>
                              ) : (
                                <Badge
                                  status="default"
                                  text={
                                    <span style={{ fontSize: 12.5, color: 'var(--ant-color-text-secondary)' }}>
                                      {t('connectorsPage.unbound')}
                                    </span>
                                  }
                                />
                              )}
                            </Flex>

                            {item.userAuthMode !== 'none' && (
                              <Space size={4}>
                                {item.myCredential?.status === 'valid' ? (
                                  <>
                                    <Button size="small" type="text" onClick={() => setAuthTargetId(item.id)}>
                                      {t('connectorsPage.updateCredBtn')}
                                    </Button>
                                    <Button
                                      size="small"
                                      danger
                                      type="text"
                                      onClick={() => setUnbindTargetId(item.id)}
                                    >
                                      {t('connectorsPage.unbindBtn')}
                                    </Button>
                                  </>
                                ) : item.myCredential?.status === 'expired' ? (
                                  <>
                                    <Button
                                      size="small"
                                      type="primary"
                                      onClick={() => setAuthTargetId(item.id)}
                                    >
                                      {t('connectorsPage.reauthBtn')}
                                    </Button>
                                    <Button
                                      size="small"
                                      danger
                                      type="text"
                                      onClick={() => setUnbindTargetId(item.id)}
                                    >
                                      {t('connectorsPage.unbindBtn')}
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    size="small"
                                    type="primary"
                                    onClick={() => setAuthTargetId(item.id)}
                                  >
                                    {t('connectorsPage.bindNowBtn')}
                                  </Button>
                                )}
                              </Space>
                            )}
                          </Flex>
                        </div>

                        <div className="dsh-assist-card-foot">
                          <Space size={10} wrap>
                            {item.hasMcp && (
                              <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                                {t('connectorsPage.toolsSummary', { count: item.toolsCount })}
                              </Typography.Text>
                            )}
                            {item.hasEventStream && (
                              <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                                {t('connectorsPage.eventStreamBadge', { sec: item.eventWindowSec })}
                              </Typography.Text>
                            )}
                            {item.avgLatencyMs > 0 && (
                              <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                                {item.avgLatencyMs}ms
                              </Typography.Text>
                            )}
                          </Space>

                          <Space size={2}>
                            {item.hasMcp && (
                              <Button
                                type="text"
                                size="small"
                                icon={<ReloadOutlined />}
                                loading={probingId === item.id}
                                onClick={() => void handleProbe(item.id)}
                              >
                                {t('connectorsPage.probeToolsBtn')}
                              </Button>
                            )}
                            {canManageEnterprise && !isBuiltin && (
                              <Button
                                type="text"
                                danger
                                size="small"
                                aria-label={t('common.delete')}
                                icon={<DeleteOutlined />}
                                onClick={() => setDeleteTargetId(item.id)}
                              />
                            )}
                          </Space>
                        </div>
                      </div>
                    </Col>
                  );
                })}

                {canManageEnterprise && (
                  <Col xs={24} md={12}>
                    <button
                      type="button"
                      className="dsh-assist-card dsh-assist-card--add"
                      onClick={() => setDrawerOpen(true)}
                    >
                      <span className="dsh-assist-add-icon" aria-hidden="true">
                        <PlusOutlined />
                      </span>
                      <Typography.Text strong style={{ fontSize: 14 }}>
                        {t('connectorsPage.addMcp')}
                      </Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                        {t('connectorsPage.addCardDesc')}
                      </Typography.Text>
                    </button>
                  </Col>
                )}
              </Row>
            ),
          },
          {
            key: 'events',
            label: (
              <Space size={6}>
                <ThunderboltOutlined />
                <span>{t('connectorsPage.tabEvents')}</span>
              </Space>
            ),
            children:
              subLoading && eventRules.length === 0 ? (
                <div style={{ paddingTop: 12 }}>
                  <Skeleton active paragraph={{ rows: 4 }} />
                </div>
              ) : eventRules.length === 0 ? (
                <Empty description={t('common.emptyData')} style={{ marginTop: 48 }} />
              ) : (
                <div className="dsh-rule-list" style={{ paddingTop: 4 }}>
                  <div className="dsh-rule-head">
                    <span>{t('admin.events.sourceCode')}</span>
                    <span className="dsh-rule-col-opt">{t('admin.events.pattern')}</span>
                    <span>{t('admin.events.actionMode')}</span>
                    <span style={{ textAlign: 'right' }}>{t('admin.events.windowSec')}</span>
                  </div>
                  {eventRules.map((rule) => (
                    <div key={rule.id} className="dsh-rule-row">
                      <Typography.Text strong ellipsis style={{ fontSize: 13.5 }}>
                        {rule.sourceCode}
                      </Typography.Text>
                      <Typography.Text
                        type="secondary"
                        ellipsis
                        className="dsh-rule-col-opt"
                        style={{ fontSize: 13, fontFamily: 'var(--ant-font-family-code)' }}
                      >
                        {rule.pattern}
                      </Typography.Text>
                      <div>
                        <Tag style={{ marginInlineEnd: 0, fontSize: 12 }}>
                          {formatActionMode(rule.actionMode, t)}
                        </Tag>
                      </div>
                      <Typography.Text
                        type="secondary"
                        className="tabular-nums"
                        style={{ fontSize: 13, textAlign: 'right' }}
                      >
                        {rule.windowSec}s
                      </Typography.Text>
                    </div>
                  ))}
                </div>
              ),
          },
          {
            key: 'desktop',
            label: (
              <Space size={6}>
                <DesktopOutlined />
                <span>{t('connectorsPage.tabDesktop')}</span>
              </Space>
            ),
            children:
              subLoading && devices.length === 0 ? (
                <Row gutter={[16, 16]} style={{ paddingTop: 4 }}>
                  {[1, 2].map((sk) => (
                    <Col xs={24} md={12} key={`dev_sk_${sk}`}>
                      <div className="dsh-assist-card">
                        <Skeleton active paragraph={{ rows: 3 }} />
                      </div>
                    </Col>
                  ))}
                </Row>
              ) : devices.length === 0 ? (
                <Empty description={t('common.emptyData')} style={{ marginTop: 48 }} />
              ) : (
                <Row gutter={[16, 16]} style={{ paddingTop: 4 }}>
                  {devices.map((dev) => {
                    const statusTone =
                      dev.status === 'online'
                        ? 'success'
                        : dev.status === 'paused'
                          ? 'warning'
                          : 'default';
                    return (
                      <Col xs={24} md={12} key={dev.id}>
                        <div className="dsh-assist-card">
                          <Flex align="flex-start" justify="space-between" gap={12}>
                            <Flex align="center" gap={12} style={{ minWidth: 0 }}>
                              <span className="dsh-assist-icon-tile is-neutral" aria-hidden="true">
                                <DesktopOutlined />
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <Typography.Text
                                  strong
                                  ellipsis={{ tooltip: L(locale, dev.name) }}
                                  style={{ display: 'block', fontSize: 14.5 }}
                                >
                                  {L(locale, dev.name)}
                                </Typography.Text>
                                <Flex align="center" gap={8} style={{ marginTop: 3 }}>
                                  <Badge
                                    status={statusTone}
                                    text={
                                      <span style={{ fontSize: 12, color: 'var(--ant-color-text-secondary)' }}>
                                        {t(`common.${dev.status}`)}
                                      </span>
                                    }
                                  />
                                  <Typography.Text
                                    type="secondary"
                                    className="tabular-nums"
                                    style={{ fontSize: 12 }}
                                  >
                                    {L(locale, dev.owner)}
                                  </Typography.Text>
                                </Flex>
                              </div>
                            </Flex>
                          </Flex>

                          <div className="dsh-assist-card-meta">
                            <Typography.Text
                              type="secondary"
                              style={{ fontSize: 12, display: 'block', marginBottom: 8 }}
                            >
                              {t('connectorsPage.authorizedDirs')}
                            </Typography.Text>
                            <Flex wrap gap={6}>
                              {dev.authorizedDirs.map((dir) => (
                                <Tag
                                  key={dir}
                                  icon={<FolderOpenOutlined />}
                                  style={{ marginInlineEnd: 0, fontSize: 12 }}
                                >
                                  {dir}
                                </Tag>
                              ))}
                            </Flex>
                          </div>

                          <div className="dsh-assist-card-foot">
                            <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                              {t('admin.devices.lastHeartbeat')}: {dev.lastHeartbeat}
                            </Typography.Text>
                          </div>
                        </div>
                      </Col>
                    );
                  })}
                </Row>
              ),
          },
        ]}
      />

      <EnterpriseFormDrawer<WorkspaceConnectorFormValues>
        open={drawerOpen}
        title={t('connectorsPage.addMcp')}
        initialValues={{
          userAuthMode: 'password_or_sms',
          hasMcp: true,
          hasEventStream: true,
          transport: 'Streamable HTTP',
          eventWindowSec: 60,
        }}
        onClose={() => setDrawerOpen(false)}
        onSubmit={async (vals) => {
          if (!vals.hasMcp && !vals.hasEventStream) {
            void message.warning(t('admin.connectors.requireOneCap'));
            return false;
          }
          try {
            const probeWarn = await registerConnector(
              {
                id: `con_${Date.now()}`,
                code: vals.code,
                name: { zh: vals.name, en: vals.name },
                sourceType: 'external',
                targetSystemUrl: vals.targetSystemUrl,
                userAuthMode: vals.userAuthMode,
                authScopes:
                  vals.userAuthMode === 'none'
                    ? []
                    : [
                        {
                          zh: '以您本人账号身份在权限范围内查询业务台账与执行受控写操作',
                          en: 'Query records and execute ticket-guarded writes under your own account',
                        },
                      ],
                myCredential: null,
                hasMcp: vals.hasMcp,
                hasEventStream: vals.hasEventStream,
                endpointUrl: vals.hasMcp ? vals.endpointUrl : `webhook://hmac-sha256/${vals.code}`,
                transport: vals.hasMcp ? vals.transport : 'Event Stream Push',
                toolsCount: 0,
                eventActionMode: 'agent_triage',
                eventWindowSec: vals.eventWindowSec,
                avgLatencyMs: 0,
                enabled: true,
                allowedRoles: { zh: '按角色 AI 策略全局生效', en: 'Governed by Global Role AI Policy' },
              },
              vals.authSecret,
            );
            loadRulesAndDevices();
            if (probeWarn) {
              void message.warning(t('connectorsPage.probeFailed', { err: probeWarn }));
            } else {
              void message.success(t('common.savedSuccess'));
            }
            return true;
          } catch (err: unknown) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        {(form) => (
          <>
            <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}>
              <Input spellCheck={false} placeholder="legacy-parking-connector" />
            </Form.Item>
            <Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}>
              <Input placeholder="捷顺道闸车场连接器" />
            </Form.Item>
            <Form.Item
              name="targetSystemUrl"
              label={t('admin.connectors.targetUrl')}
              rules={[{ required: true }]}
            >
              <Input spellCheck={false} placeholder="http://47.108.84.12" />
            </Form.Item>
            <Form.Item
              name="userAuthMode"
              label={t('admin.connectors.userAuthMode')}
              rules={[{ required: true }]}
            >
              <Select
                options={[
                  { value: 'password_or_sms', label: t('admin.connectors.authBoth') },
                  { value: 'password', label: t('admin.connectors.authPassword') },
                  { value: 'sms_otp', label: t('admin.connectors.authSms') },
                  { value: 'none', label: t('admin.connectors.authNone') },
                ]}
              />
            </Form.Item>
            <Divider style={{ margin: '12px 0' }} />
            <Form.Item name="hasMcp" label={t('admin.connectors.enableMcp')} valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.hasMcp !== cur.hasMcp}>
              {() =>
                Boolean(form.getFieldValue('hasMcp')) && (
                  <>
                    <Form.Item
                      name="endpointUrl"
                      label={t('admin.connectors.mcpEndpointLabel')}
                      rules={[{ required: true }]}
                    >
                      <Input spellCheck={false} placeholder="https://mcp-gw.ct-prop.com/parking/connector" />
                    </Form.Item>
                    <Form.Item name="authSecret" label={t('connectorsPage.authSecretLabel')}>
                      <Input.Password placeholder="Bearer token / API Secret" autoComplete="new-password" />
                    </Form.Item>
                    <Form.Item name="transport" label={t('admin.platform.protocol')}>
                      <Select options={[{ value: 'Streamable HTTP', label: 'Streamable HTTP' }]} />
                    </Form.Item>
                  </>
                )
              }
            </Form.Item>
            <Divider style={{ margin: '12px 0' }} />
            <Form.Item
              name="hasEventStream"
              label={t('admin.connectors.enableEventStream')}
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.hasEventStream !== cur.hasEventStream}>
              {() =>
                Boolean(form.getFieldValue('hasEventStream')) && (
                  <Form.Item name="eventWindowSec" label={t('admin.events.windowSec')}>
                    <InputNumber min={5} max={3600} style={{ width: '100%' }} />
                  </Form.Item>
                )
              }
            </Form.Item>
          </>
        )}
      </EnterpriseFormDrawer>

      <ConnectorAuthModal
        open={Boolean(authTarget)}
        connector={authTarget}
        onCancel={() => setAuthTargetId(null)}
        onSuccess={(connectorId, cred, rawAccount, rawSecret) => {
          bindConnectorCredential(connectorId, cred, rawAccount, rawSecret);
          setAuthTargetId(null);
        }}
      />

      <ConfirmModal
        open={Boolean(unbindTarget)}
        title={t('connectorsPage.unbindBtn')}
        description={t('connectorsPage.unbindConfirmDesc')}
        confirmText={t('connectorsPage.unbindBtn')}
        onCancel={() => setUnbindTargetId(null)}
        onConfirm={() => {
          if (!unbindTarget) return;
          unbindConnectorCredential(unbindTarget.id);
          setUnbindTargetId(null);
          void message.success(t('connectorsPage.unboundSuccess'));
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTargetId)}
        title={t('common.delete')}
        description={t('connectorsPage.deleteConnectorConfirm')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (!deleteTargetId) return;
          const id = deleteTargetId;
          setDeleteTargetId(null);
          void deleteConnectorById(id)
            .then(() => message.success(t('common.actionSuccess')))
            .catch((err: unknown) => message.error(err instanceof Error ? err.message : t('common.actionFailed')));
        }}
      />
    </div>
  );
}
