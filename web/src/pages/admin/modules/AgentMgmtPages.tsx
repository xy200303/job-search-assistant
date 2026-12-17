import {
  CheckCircleOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  MessageOutlined,
  PauseCircleOutlined,
  PlusOutlined,
  SafetyOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Checkbox,
  Col,
  Descriptions,
  Divider,
  Drawer,
  Dropdown,
  Flex,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { hubApi } from '@/api/hubApi';
import { EnterpriseFormDrawer } from '@/components/admin/EnterpriseFormDrawer';
import { EnterpriseTable } from '@/components/admin/EnterpriseTable';
import { ModelIntegrationModal } from '@/components/admin/ModelIntegrationModal';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { findProviderTemplate, PROTOCOL_OPTIONS } from '@/config/providerTemplates';
import { useUrlTableState } from '@/hooks/useUrlTableState';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import {
  type AiAccessMode,
  type DesktopDeviceRow,
  type EventLogRow,
  type EventRuleItem,
  L,
  type McpConnectorItem,
  type ModelCapabilityKey,
  type ModelProviderItem,
  type RoleItem,
  type TenantModelRow,
} from '@/types/domain';

/* ==========================================================================
   1. Model Integrations & Models (/admin/agent/models)
      Unified Billing:
      - SaaS: Super Admin configures integrations & CNY pricing; Tenants pick default model
      - Standalone: Admin configures integrations directly (¥0.00 zero-charge by default)
   ========================================================================== */

const ALL_MODEL_CAPABILITIES: readonly { key: ModelCapabilityKey; color: string }[] = [
  { key: 'tool_call', color: 'blue' },
  { key: 'vision', color: 'purple' },
  { key: 'reasoning', color: 'geekblue' },
  { key: 'audio_input', color: 'cyan' },
  { key: 'structured_output', color: 'green' },
  { key: 'prompt_cache', color: 'default' },
];

const PROTOCOL_LABEL_MAP: Record<string, string> = Object.fromEntries(
  PROTOCOL_OPTIONS.map((p) => [p.value, p.label]),
);

interface ModelFormValues {
  providerCode: string;
  modelCode: string;
  displayName: string;
  contextWindow: string;
  capabilities: ModelCapabilityKey[];
  costInputYuan: string;
  costOutputYuan: string;
  inputPriceYuan: string;
  outputPriceYuan: string;
  rpmLimit: number;
}

export function AgentProvidersModelsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const [searchParams] = useSearchParams();
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const multiTenant = useAuthStore((s) => s.multiTenant);
  const adminScope = useAuthStore((s) => s.adminScope);

  const isTenantReadOnlyView = multiTenant && (!isSuperAdmin || adminScope === 'tenant');
  const canManageIntegrations = !isTenantReadOnlyView;
  const effectiveScope = isSuperAdmin && (!multiTenant || adminScope === 'platform') ? 'platform' : 'tenant';

  const [providers, setProviders] = useState<ModelProviderItem[]>([]);
  const [models, setModels] = useState<TenantModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const initialExpandedRef = useRef(false);

  const reloadProvidersAndModels = useCallback(async () => {
    if (!accessToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [epRes, mList] = await Promise.all([
        hubApi.listAdminEndpoints(accessToken, effectiveScope, tenantId),
        hubApi.listAdminModels(accessToken, tenantId),
      ]);
      const nextProviders: ModelProviderItem[] = epRes.list.map((ep) => ({
        id: ep.id,
        code: ep.code,
        presetId: ep.preset_id,
        name: ep.name,
        protocol: ep.protocol,
        baseUrl: ep.base_url,
        maskedKey: ep.masked_key,
        enabled: ep.enabled,
        modelCount: ep.model_count,
        updatedAt: ep.updated_at,
      }));
      const nextModels: TenantModelRow[] = mList.map((m) => ({
        id: m.id,
        endpointId: m.endpoint_id,
        providerCode: m.provider_code,
        providerName: m.provider_name,
        modelCode: m.model_code,
        displayName: m.display_name,
        contextWindow: m.context_window,
        capabilities: m.capabilities as ModelCapabilityKey[],
        costInputYuan: m.cost_input_yuan,
        costOutputYuan: m.cost_output_yuan,
        inputPriceYuan: m.input_price,
        outputPriceYuan: m.output_price,
        rpmLimit: m.rpm_limit,
        isDefault: m.is_default,
        enabled: m.enabled,
      }));
      setProviders(nextProviders);
      setModels(nextModels);
      if (!initialExpandedRef.current && nextProviders.length > 0) {
        initialExpandedRef.current = true;
        const withModels = nextProviders
          .filter((p) =>
            nextModels.some((m) => m.endpointId === p.id || m.providerCode === p.code),
          )
          .map((p) => p.id);
        setExpandedKeys(withModels.length > 0 ? withModels : [nextProviders[0].id]);
      }
      void useChatStore.getState().refreshAvailableModels();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, effectiveScope, t, tenantId]);

  useEffect(() => {
    void reloadProvidersAndModels();
  }, [reloadProvidersAndModels]);

  // Single Model Fine-Tune Modal & Delete state
  const [modelFormOpen, setModelFormOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<TenantModelRow | null>(null);
  const [deletingModel, setDeletingModel] = useState<TenantModelRow | null>(null);

  // Unified Provider Integration Modal & Delete state
  const [providerFormOpen, setProviderFormOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ModelProviderItem | null>(null);
  const [deletingProvider, setDeletingProvider] = useState<ModelProviderItem | null>(null);

  const modelsByProviderId = useMemo(() => {
    const map: Record<string, TenantModelRow[]> = {};
    for (const p of providers) {
      map[p.id] = models.filter(
        (m) => (m.endpointId && m.endpointId === p.id) || m.providerCode === p.code,
      );
    }
    return map;
  }, [models, providers]);

  const capabilityOptions = useMemo(
    () =>
      ALL_MODEL_CAPABILITIES.map((c) => ({
        value: c.key,
        label: t(`admin.models.cap_${c.key}`),
      })),
    [t],
  );

  const capabilityColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of ALL_MODEL_CAPABILITIES) map[c.key] = c.color;
    return map;
  }, []);

  const activeKeyword = (searchParams.get('prv_keyword') ?? '').trim().toLowerCase();
  const activeCapFilter = (searchParams.get('prv_capability') ?? '').trim() as ModelCapabilityKey | '';

  const toggleExpandRow = (providerId: string) => {
    setExpandedKeys((prev) =>
      prev.includes(providerId) ? prev.filter((k) => k !== providerId) : [...prev, providerId],
    );
  };

  const handleSetDefaultModel = (target: TenantModelRow) => {
    if (!accessToken) return;
    setModels((prev) =>
      prev.map((m) => ({
        ...m,
        isDefault: m.id === target.id,
        enabled: m.id === target.id ? true : m.enabled,
      })),
    );
    void hubApi
      .updateAdminModel(accessToken, target.id, { is_default: true }, tenantId)
      .then(() => {
        void message.success(t('common.savedSuccess'));
        void useChatStore.getState().refreshAvailableModels();
      })
      .catch(() => undefined);
  };

  const handleToggleModelEnabled = (target: TenantModelRow, checked: boolean) => {
    if (!accessToken) return;
    setModels((prev) => prev.map((m) => (m.id === target.id ? { ...m, enabled: checked } : m)));
    void hubApi
      .updateAdminModel(accessToken, target.id, { enabled: checked }, tenantId)
      .then(() => void useChatStore.getState().refreshAvailableModels())
      .catch(() => undefined);
  };

  const renderNestedModels = (provider: ModelProviderItem) => {
    const allChildModels = modelsByProviderId[provider.id] ?? [];
    const providerSelfMatchesKw =
      !activeKeyword ||
      provider.name.toLowerCase().includes(activeKeyword) ||
      provider.code.toLowerCase().includes(activeKeyword);

    const displayedModels = allChildModels.filter((m) => {
      if (activeCapFilter && !m.capabilities.includes(activeCapFilter)) return false;
      if (activeKeyword && !providerSelfMatchesKw) {
        return (
          m.modelCode.toLowerCase().includes(activeKeyword) ||
          m.displayName.toLowerCase().includes(activeKeyword)
        );
      }
      return true;
    });

    if (allChildModels.length === 0) {
      return (
        <div className="pm-nested-models-wrap">
          <div className="pm-nested-models-empty">
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {t('admin.models.nestedEmptyHint')}
            </Typography.Text>
            <Button
              size="small"
              type="primary"
              ghost
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingProvider(provider);
                setProviderFormOpen(true);
              }}
            >
              {t('admin.models.manageProviderModelsBtn')}
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="pm-nested-models-wrap">
        <div className="pm-nested-models-head">
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t('admin.models.inlineModelList')} ({displayedModels.length})
          </Typography.Text>
          <Button
            size="small"
            type="link"
            icon={<PlusOutlined />}
            style={{ paddingInline: 0 }}
            onClick={() => {
              setEditingProvider(provider);
              setProviderFormOpen(true);
            }}
          >
            {t('admin.models.manageProviderModelsBtn')}
          </Button>
        </div>

        <Table<TenantModelRow>
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={displayedModels}
          columns={[
            {
              title: t('admin.models.modelCode'),
              dataIndex: 'modelCode',
              width: 210,
              render: (v: string) => <Typography.Text code copyable>{v}</Typography.Text>,
            },
            {
              title: t('admin.models.displayName'),
              dataIndex: 'displayName',
              minWidth: 160,
              ellipsis: true,
            },
            {
              title: t('admin.models.capabilities'),
              key: 'capabilities',
              minWidth: 210,
              render: (_, row) => (
                <Space size={[4, 4]} wrap>
                  {row.capabilities.map((cap) => (
                    <Tag key={cap} color={capabilityColorMap[cap]} style={{ marginInlineEnd: 0 }}>
                      {t(`admin.models.cap_${cap}`)}
                    </Tag>
                  ))}
                </Space>
              ),
            },
            ...(multiTenant
              ? [
                  {
                    title: t('admin.models.costPairCol'),
                    key: 'costPair',
                    width: 180,
                    align: 'right' as const,
                    render: (_: unknown, row: TenantModelRow) => (
                      <span className="tabular-nums" style={{ color: 'var(--ant-color-text-secondary)' }}>
                        ¥{row.costInputYuan} / ¥{row.costOutputYuan}
                      </span>
                    ),
                  },
                  {
                    title: t('admin.models.pricePairCol'),
                    key: 'pricePair',
                    width: 180,
                    align: 'right' as const,
                    render: (_: unknown, row: TenantModelRow) => (
                      <strong className="tabular-nums">
                        ¥{row.inputPriceYuan} / ¥{row.outputPriceYuan}
                      </strong>
                    ),
                  },
                ]
              : []),
            {
              title: t('admin.models.rpmLimit'),
              dataIndex: 'rpmLimit',
              width: 95,
              align: 'right',
              render: (v: number) => <span className="tabular-nums">{v}</span>,
            },
            {
              title: t('admin.models.defaultModel'),
              key: 'default',
              width: 90,
              align: 'center',
              render: (_, row) => (
                <Switch
                  size="small"
                  checked={row.isDefault}
                  onChange={() => handleSetDefaultModel(row)}
                />
              ),
            },
            {
              title: t('common.status'),
              key: 'enabled',
              width: 80,
              align: 'center',
              render: (_, row) => (
                <Switch
                  size="small"
                  disabled={row.isDefault}
                  checked={row.enabled}
                  onChange={(checked) => handleToggleModelEnabled(row, checked)}
                />
              ),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              width: 105,
              align: 'right',
              render: (_, row) => (
                <Space size={2}>
                  <Button
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingModel(row);
                      setModelFormOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    danger
                    type="link"
                    aria-label={t('common.delete')}
                    disabled={row.isDefault}
                    icon={<DeleteOutlined />}
                    onClick={() => setDeletingModel(row)}
                  />
                </Space>
              ),
            },
          ]}
        />
      </div>
    );
  };

  const bannerText = !multiTenant
    ? t('admin.models.standaloneModelBanner')
    : canManageIntegrations
      ? t('admin.models.platformPricingBanner')
      : t('admin.models.tenantModelBanner');

  const effectiveExpandedKeys = useMemo(() => {
    if (!activeKeyword && !activeCapFilter) return expandedKeys;
    const autoIds = providers
      .filter((p) => {
        const childList = modelsByProviderId[p.id] ?? [];
        if (activeCapFilter && !childList.some((m) => m.capabilities.includes(activeCapFilter))) {
          return false;
        }
        if (activeKeyword) {
          return (
            p.name.toLowerCase().includes(activeKeyword) ||
            p.code.toLowerCase().includes(activeKeyword) ||
            childList.some(
              (m) =>
                m.modelCode.toLowerCase().includes(activeKeyword) ||
                m.displayName.toLowerCase().includes(activeKeyword),
            )
          );
        }
        return true;
      })
      .map((p) => p.id);
    return Array.from(new Set([...expandedKeys, ...autoIds]));
  }, [activeCapFilter, activeKeyword, expandedKeys, modelsByProviderId, providers]);

  return (
    <>
      <Alert type="info" showIcon style={{ marginBottom: 14 }} title={bannerText} />

      {canManageIntegrations ? (
        <EnterpriseTable<ModelProviderItem>
          rowKey="id"
          urlPrefix="prv"
          data={providers}
          loading={loading}
          error={loadError}
          exportFileName="model_integrations"
          onRefresh={reloadProvidersAndModels}
          expandable={{
            expandedRowKeys: effectiveExpandedKeys,
            onExpandedRowsChange: (keys) => setExpandedKeys(keys.map(String)),
            expandedRowRender: renderNestedModels,
          }}
          extraToolbarLeft={
            providers.length > 0 ? (
              <Button
                onClick={() =>
                  setExpandedKeys((prev) =>
                    prev.length === providers.length ? [] : providers.map((p) => p.id),
                  )
                }
              >
                {expandedKeys.length === providers.length
                  ? t('admin.models.collapseAllProviders')
                  : t('admin.models.expandAllProviders')}
              </Button>
            ) : null
          }
          filterFields={[
            {
              name: 'keyword',
              label: t('admin.models.providerName'),
              placeholder: t('admin.models.searchPlaceholder'),
              width: 215,
            },
            {
              name: 'protocol',
              label: t('admin.models.apiProtocol'),
              type: 'select',
              width: 185,
              options: PROTOCOL_OPTIONS.map((p) => ({ value: p.value, label: p.label })),
            },
            {
              name: 'capability',
              label: t('admin.models.capabilities'),
              type: 'select',
              width: 150,
              options: capabilityOptions,
            },
            {
              name: 'status',
              label: t('common.status'),
              type: 'select',
              options: [
                { value: 'enabled', label: t('common.enabled') },
                { value: 'disabled', label: t('common.disabled') },
              ],
            },
          ]}
          matchFilter={(row, filters) => {
            const kw = (filters.keyword ?? '').toLowerCase();
            const childList = modelsByProviderId[row.id] ?? [];
            if (kw) {
              const hitProvider =
                row.code.toLowerCase().includes(kw) || row.name.toLowerCase().includes(kw);
              const hitModel = childList.some(
                (m) =>
                  m.modelCode.toLowerCase().includes(kw) ||
                  m.displayName.toLowerCase().includes(kw),
              );
              if (!hitProvider && !hitModel) return false;
            }
            if (filters.protocol && row.protocol !== filters.protocol) return false;
            if (
              filters.capability &&
              !childList.some((m) => m.capabilities.includes(filters.capability as ModelCapabilityKey))
            ) {
              return false;
            }
            if (filters.status === 'enabled' && !row.enabled) return false;
            if (filters.status === 'disabled' && row.enabled) return false;
            return true;
          }}
          primaryAction={{
            label: t('admin.models.addProvider'),
            icon: <PlusOutlined />,
            onClick: () => {
              setEditingProvider(null);
              setProviderFormOpen(true);
            },
          }}
          columns={[
            {
              title: t('admin.models.providerName'),
              dataIndex: 'name',
              minWidth: 205,
              render: (v: string, r) => {
                const tpl = findProviderTemplate(r.presetId, r.code, r.baseUrl);
                const hasDefault = (modelsByProviderId[r.id] ?? []).some((m) => m.isDefault);
                return (
                  <Space size={8}>
                    <span className="pm-mi-badge">{tpl?.badge ?? 'AI'}</span>
                    <Typography.Text strong>{v}</Typography.Text>
                    {hasDefault && (
                      <Tag color="success" style={{ marginInlineEnd: 0 }}>
                        {t('admin.models.hasDefaultBadge')}
                      </Tag>
                    )}
                  </Space>
                );
              },
            },
            {
              title: t('admin.models.apiProtocol'),
              dataIndex: 'protocol',
              width: 175,
              render: (v: string) => <Tag color="processing">{PROTOCOL_LABEL_MAP[v] ?? v}</Tag>,
            },
            {
              title: t('admin.models.baseUrl'),
              dataIndex: 'baseUrl',
              minWidth: 215,
              ellipsis: { showTitle: false },
              render: (v: string) => <Tooltip title={v}>{v}</Tooltip>,
            },
            {
              title: t('admin.models.secretCol'),
              dataIndex: 'maskedKey',
              width: 135,
              render: (v: string) => (
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {v.replace(/^AES-GCM\s+/i, '')}
                </Typography.Text>
              ),
            },
            {
              title: t('admin.models.modelCount'),
              key: 'count',
              width: 115,
              align: 'right',
              render: (_, r) => {
                const count = (modelsByProviderId[r.id] ?? []).length;
                return (
                  <Button
                    size="small"
                    type="text"
                    className="tabular-nums"
                    style={{
                      color: count > 0 ? 'var(--ant-color-primary)' : 'var(--ant-color-text-tertiary)',
                      fontWeight: 500,
                    }}
                    onClick={() => toggleExpandRow(r.id)}
                  >
                    {t('admin.models.modelCountBadge', { count })}
                  </Button>
                );
              },
            },
            {
              title: t('common.status'),
              key: 'enabled',
              width: 80,
              align: 'center',
              render: (_, r) => (
                <Switch
                  size="small"
                  checked={r.enabled}
                  onChange={(checked) => {
                    if (!accessToken) return;
                    setProviders((prev) => prev.map((p) => (p.id === r.id ? { ...p, enabled: checked } : p)));
                    void hubApi
                      .updateAdminEndpoint(accessToken, r.id, { enabled: checked }, tenantId)
                      .then(() => void useChatStore.getState().refreshAvailableModels())
                      .catch(() => undefined);
                  }}
                />
              ),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 190,
              render: (_, r) => (
                <Space size={2}>
                  <Button
                    size="small"
                    type="link"
                    loading={testingId === r.id}
                    onClick={() => {
                      if (!accessToken) return;
                      setTestingId(r.id);
                      void hubApi
                        .testAdminEndpoint(accessToken, r.id, tenantId)
                        .then((res) => {
                          void message.success(`${r.name} HTTP ${res.status_code} OK (${res.latency_ms}ms)`);
                        })
                        .catch((err: unknown) => {
                          void message.error(err instanceof Error ? err.message : t('err.network'));
                        })
                        .finally(() => setTestingId(null));
                    }}
                  >
                    {t('common.testConn')}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      setEditingProvider(r);
                      setProviderFormOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    danger
                    type="link"
                    onClick={() => setDeletingProvider(r)}
                  >
                    {t('common.delete')}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      ) : (
        <EnterpriseTable<TenantModelRow>
          rowKey="id"
          urlPrefix="mdl"
          data={models}
          loading={loading}
          error={loadError}
          exportFileName="agent_models_cny"
          onRefresh={reloadProvidersAndModels}
          filterFields={[
            { name: 'keyword', label: t('admin.models.displayName'), width: 185 },
            {
              name: 'provider',
              label: t('admin.models.provider'),
              type: 'select',
              width: 185,
              options: providers.map((p) => ({ value: p.code, label: p.name })),
            },
            {
              name: 'capability',
              label: t('admin.models.capabilities'),
              type: 'select',
              width: 155,
              options: capabilityOptions,
            },
          ]}
          matchFilter={(row, filters) => {
            const kw = (filters.keyword ?? '').toLowerCase();
            if (kw && !row.modelCode.toLowerCase().includes(kw) && !row.displayName.toLowerCase().includes(kw)) {
              return false;
            }
            if (filters.provider && row.providerCode !== filters.provider) return false;
            if (filters.capability && !row.capabilities.includes(filters.capability as ModelCapabilityKey)) {
              return false;
            }
            return true;
          }}
          columns={[
            {
              title: t('admin.models.modelCode'),
              dataIndex: 'modelCode',
              width: 210,
              render: (v: string) => <Typography.Text code copyable>{v}</Typography.Text>,
            },
            {
              title: t('admin.models.displayName'),
              dataIndex: 'displayName',
              minWidth: 195,
              ellipsis: true,
            },
            {
              title: t('admin.models.provider'),
              dataIndex: 'providerName',
              width: 175,
              ellipsis: true,
            },
            {
              title: t('admin.models.capabilities'),
              key: 'capabilities',
              minWidth: 235,
              render: (_, row) => (
                <Space size={[4, 4]} wrap>
                  {row.capabilities.map((cap) => (
                    <Tag key={cap} color={capabilityColorMap[cap]}>
                      {t(`admin.models.cap_${cap}`)}
                    </Tag>
                  ))}
                </Space>
              ),
            },
            {
              title: t('admin.models.contextWindow'),
              dataIndex: 'contextWindow',
              width: 105,
              align: 'right',
              render: (v: string) => <Tag className="tabular-nums">{v}</Tag>,
            },
            {
              title: t('admin.models.pricePairCol'),
              key: 'pricePair',
              width: 165,
              align: 'right',
              render: (_, row) => (
                <strong className="tabular-nums">
                  ¥{row.inputPriceYuan} / ¥{row.outputPriceYuan}
                </strong>
              ),
            },
            {
              title: t('admin.models.rpmLimit'),
              dataIndex: 'rpmLimit',
              width: 110,
              align: 'right',
              render: (v: number) => <span className="tabular-nums">{v}</span>,
            },
            {
              title: t('admin.models.defaultModel'),
              key: 'default',
              width: 95,
              align: 'center',
              render: (_, row) => (
                <Switch
                  size="small"
                  checked={row.isDefault}
                  onChange={() => handleSetDefaultModel(row)}
                />
              ),
            },
          ]}
        />
      )}

      {/* Single Model Fine-Tuning Modal (Display Name / Capabilities / CNY Pricing / RPM) */}
      <EnterpriseFormDrawer<ModelFormValues>
        open={modelFormOpen}
        defaultWidth={540}
        title={editingModel ? t('admin.models.editModel') : t('admin.models.addByok')}
        initialValues={
          editingModel
            ? {
                providerCode: editingModel.providerCode,
                modelCode: editingModel.modelCode,
                displayName: editingModel.displayName,
                contextWindow: editingModel.contextWindow,
                capabilities: editingModel.capabilities,
                costInputYuan: editingModel.costInputYuan,
                costOutputYuan: editingModel.costOutputYuan,
                inputPriceYuan: editingModel.inputPriceYuan,
                outputPriceYuan: editingModel.outputPriceYuan,
                rpmLimit: editingModel.rpmLimit,
              }
            : {
                providerCode: providers[0]?.code ?? '',
                contextWindow: '128K',
                capabilities: ['tool_call', 'reasoning', 'structured_output'],
                costInputYuan: multiTenant ? '1.00' : '0',
                costOutputYuan: multiTenant ? '3.00' : '0',
                inputPriceYuan: multiTenant ? '2.00' : '0',
                outputPriceYuan: multiTenant ? '6.00' : '0',
                rpmLimit: 120,
              }
        }
        onClose={() => setModelFormOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          try {
            if (editingModel) {
              await hubApi.updateAdminModel(
                accessToken,
                editingModel.id,
                {
                  display_name: vals.displayName,
                  capabilities: vals.capabilities ?? [],
                  cost_input_yuan: multiTenant ? vals.costInputYuan : '0',
                  cost_output_yuan: multiTenant ? vals.costOutputYuan : '0',
                  input_price: multiTenant ? vals.inputPriceYuan : '0',
                  output_price: multiTenant ? vals.outputPriceYuan : '0',
                  rpm_limit: vals.rpmLimit,
                },
                tenantId,
              );
            } else {
              await hubApi.createAdminModel(
                accessToken,
                {
                  provider_code: vals.providerCode,
                  model_code: vals.modelCode,
                  display_name: vals.displayName,
                  capabilities: vals.capabilities ?? [],
                  cost_input_yuan: multiTenant ? (vals.costInputYuan ?? '1.00') : '0',
                  cost_output_yuan: multiTenant ? (vals.costOutputYuan ?? '3.00') : '0',
                  input_price: multiTenant ? (vals.inputPriceYuan ?? '2.00') : '0',
                  output_price: multiTenant ? (vals.outputPriceYuan ?? '6.00') : '0',
                  rpm_limit: vals.rpmLimit,
                },
                tenantId,
              );
            }
            await reloadProvidersAndModels();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('err.internal'));
            return false;
          }
        }}
      >
        {() => (
          <>
            <Row gutter={14}>
              <Col xs={24} sm={12}>
                <Form.Item name="providerCode" label={t('admin.models.provider')} rules={[{ required: true }]}>
                  <Select
                    disabled={Boolean(editingModel)}
                    options={providers.map((p) => ({ value: p.code, label: p.name }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="modelCode" label={t('admin.models.modelCode')} rules={[{ required: true }]}>
                  <Input disabled={Boolean(editingModel)} placeholder="deepseek-chat" />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={14}>
              <Col xs={24} sm={14}>
                <Form.Item name="displayName" label={t('admin.models.displayName')} rules={[{ required: true }]}>
                  <Input />
                </Form.Item>
              </Col>
              <Col xs={24} sm={10}>
                <Form.Item name="contextWindow" label={t('admin.models.contextWindow')} rules={[{ required: true }]}>
                  <Select
                    options={[
                      { value: '32K', label: '32K' },
                      { value: '64K', label: '64K' },
                      { value: '128K', label: '128K' },
                      { value: '200K', label: '200K' },
                      { value: '256K', label: '256K' },
                      { value: '1M', label: '1M' },
                    ]}
                  />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item
              name="capabilities"
              label={t('admin.models.capabilities')}
              extra={t('admin.models.capabilitiesHint')}
              rules={[{ required: true }]}
            >
              <Checkbox.Group style={{ width: '100%' }}>
                <Row gutter={[8, 8]}>
                  {capabilityOptions.map((opt) => (
                    <Col span={12} key={opt.value}>
                      <Checkbox value={opt.value}>{opt.label}</Checkbox>
                    </Col>
                  ))}
                </Row>
              </Checkbox.Group>
            </Form.Item>

            {multiTenant && (
              <>
                <Row gutter={14}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="costInputYuan"
                      label={t('admin.platform.costInput')}
                      rules={[{ required: true }]}
                    >
                      <Input prefix="¥" suffix="/ 1M" placeholder="1.00" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="costOutputYuan"
                      label={t('admin.platform.costOutput')}
                      rules={[{ required: true }]}
                    >
                      <Input prefix="¥" suffix="/ 1M" placeholder="3.00" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={14}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="inputPriceYuan"
                      label={t('admin.models.inputPrice')}
                      rules={[{ required: true }]}
                    >
                      <Input prefix="¥" suffix="/ 1M" placeholder="2.00" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="outputPriceYuan"
                      label={t('admin.models.outputPrice')}
                      rules={[{ required: true }]}
                    >
                      <Input prefix="¥" suffix="/ 1M" placeholder="6.00" />
                    </Form.Item>
                  </Col>
                </Row>
              </>
            )}

            <Form.Item name="rpmLimit" label={t('admin.models.rpmLimit')} rules={[{ required: true }]}>
              <InputNumber min={1} max={5000} style={{ width: '100%' }} />
            </Form.Item>
          </>
        )}
      </EnterpriseFormDrawer>

      {/* Unified One-Stop Model Integration Modal */}
      <ModelIntegrationModal
        open={providerFormOpen}
        editingProvider={editingProvider}
        existingModels={models}
        capabilityOptions={capabilityOptions}
        onClose={() => setProviderFormOpen(false)}
        onSaved={reloadProvidersAndModels}
      />

      <ConfirmModal
        open={Boolean(deletingModel)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeletingModel(null)}
        onConfirm={() => {
          if (!deletingModel || !accessToken) return;
          void hubApi
            .deleteAdminModel(accessToken, deletingModel.id, tenantId)
            .then(() => reloadProvidersAndModels())
            .catch(() => undefined);
          setDeletingModel(null);
          void message.success(t('common.actionSuccess'));
        }}
      />

      <ConfirmModal
        open={Boolean(deletingProvider)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeletingProvider(null)}
        onConfirm={() => {
          if (!deletingProvider || !accessToken) return;
          void hubApi
            .deleteAdminEndpoint(accessToken, deletingProvider.id, tenantId)
            .then(() => reloadProvidersAndModels())
            .catch(() => undefined);
          setDeletingProvider(null);
          void message.success(t('common.actionSuccess'));
        }}
      />
    </>
  );
}

/* ==========================================================================
   2. Terminal Devices List (/admin/agent/devices)
   ========================================================================== */

interface DeviceFormValues {
  name: string;
  owner: string;
  fingerprint: string;
  dirsText: string;
}

export function AgentDevicesPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [devices, setDevices] = useState<DesktopDeviceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<DesktopDeviceRow | null>(null);
  const [unbinding, setUnbinding] = useState<DesktopDeviceRow | null>(null);

  const loadDevices = useCallback(async () => {
    if (!accessToken) {
      setDevices([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await hubApi.listDesktopDevices(accessToken, tenantId);
      setDevices(
        list.map((d) => ({
          id: d.id,
          name: { zh: d.name, en: d.name },
          owner: { zh: d.owner, en: d.owner },
          fingerprint: d.fingerprint,
          status: d.status,
          authorizedDirs: d.authorized_dirs,
          lastHeartbeat: d.last_heartbeat,
        })),
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  return (
    <>
      <EnterpriseTable<DesktopDeviceRow>
        rowKey="id"
        data={devices}
        loading={loading}
        error={loadError}
        onRefresh={loadDevices}
        exportFileName="terminal_devices"
        filterFields={[
          { name: 'name', label: t('admin.devices.deviceName'), width: 185 },
          { name: 'owner', label: t('admin.devices.owner'), width: 155 },
          {
            name: 'status',
            label: t('common.status'),
            type: 'select',
            options: [
              { value: 'online', label: t('common.online') },
              { value: 'paused', label: t('common.paused') },
              { value: 'offline', label: t('common.offline') },
            ],
          },
        ]}
        matchFilter={(row, filters) => {
          const nm = (filters.name ?? '').toLowerCase();
          const ow = (filters.owner ?? '').toLowerCase();
          if (nm && !L(locale, row.name).toLowerCase().includes(nm)) return false;
          if (ow && !L(locale, row.owner).toLowerCase().includes(ow)) return false;
          if (filters.status && row.status !== filters.status) return false;
          return true;
        }}
        primaryAction={{
          label: t('admin.devices.addDevice'),
          icon: <PlusOutlined />,
          onClick: () => {
            setEditingRow(null);
            setFormOpen(true);
          },
        }}
        batchDeleteConfirmDesc={t('admin.devices.unbindWarn')}
        onBatchDelete={(keys) => {
          if (!accessToken) return;
          void Promise.all(keys.map((id) => hubApi.deleteDesktopDevice(accessToken, id, tenantId)))
            .then(async () => {
              await loadDevices();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
        columns={[
          {
            title: t('admin.devices.deviceName'),
            key: 'name',
            minWidth: 205,
            render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
          },
          {
            title: t('admin.devices.owner'),
            key: 'owner',
            width: 120,
            render: (_, r) => L(locale, r.owner),
          },
          {
            title: t('admin.devices.fingerprint'),
            dataIndex: 'fingerprint',
            width: 195,
            render: (v: string) => <Typography.Text code copyable>{v}</Typography.Text>,
          },
          {
            title: t('common.status'),
            key: 'status',
            width: 110,
            render: (_, r) => (
              <Badge
                status={r.status === 'online' ? 'success' : r.status === 'paused' ? 'warning' : 'default'}
                text={t(`common.${r.status}`)}
              />
            ),
          },
          {
            title: t('admin.devices.dirs'),
            key: 'dirs',
            minWidth: 240,
            render: (_, r) => (
              <Space wrap size={4}>
                {r.authorizedDirs.map((d) => (
                  <Tag key={d}>{d}</Tag>
                ))}
              </Space>
            ),
          },
          { title: t('admin.devices.lastHeartbeat'), dataIndex: 'lastHeartbeat', width: 165 },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 245,
            render: (_, r) => (
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  icon={<EditOutlined />}
                  onClick={() => {
                    setEditingRow(r);
                    setFormOpen(true);
                  }}
                >
                  {t('admin.devices.editDirs')}
                </Button>
                <Button
                  size="small"
                  type="link"
                  disabled={r.status === 'offline'}
                  icon={<PauseCircleOutlined />}
                  onClick={() => {
                    if (!accessToken) return;
                    const nextStatus = r.status === 'online' ? 'paused' : 'online';
                    void hubApi
                      .toggleDesktopDeviceStatus(accessToken, r.id, nextStatus, tenantId)
                      .then(async () => {
                        await loadDevices();
                        void message.success(t('common.actionSuccess'));
                      })
                      .catch((err: unknown) =>
                        message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                      );
                  }}
                >
                  {t('admin.devices.pauseResume')}
                </Button>
                <Button
                  size="small"
                  danger
                  type="link"
                  icon={<DisconnectOutlined />}
                  onClick={() => setUnbinding(r)}
                >
                  {t('admin.devices.forceUnbind')}
                </Button>
              </Space>
            ),
          },
        ]}
      />

      <EnterpriseFormDrawer<DeviceFormValues>
        open={formOpen}
        title={editingRow ? t('admin.devices.editDirs') : t('admin.devices.addDevice')}
        initialValues={
          editingRow
            ? {
                name: L(locale, editingRow.name),
                owner: L(locale, editingRow.owner),
                fingerprint: editingRow.fingerprint,
                dirsText: editingRow.authorizedDirs.join('\n'),
              }
            : {
                dirsText: 'D:\\求职资料\\简历',
              }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          const dirs = vals.dirsText
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
          try {
            if (editingRow) {
              await hubApi.updateDeviceDirs(accessToken, editingRow.id, dirs, tenantId);
            } else {
              await hubApi.registerDesktopDevice(
                accessToken,
                {
                  name: vals.name.trim(),
                  owner: vals.owner.trim(),
                  fingerprint: vals.fingerprint.trim(),
                  authorized_dirs: dirs,
                },
                tenantId,
              );
            }
            await loadDevices();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        <Form.Item name="name" label={t('admin.devices.deviceName')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="owner" label={t('admin.devices.owner')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="fingerprint" label={t('admin.devices.fingerprint')} rules={[{ required: true }]}>
          <Input spellCheck={false} disabled={Boolean(editingRow)} placeholder="fp_win11_8c02a7b1" />
        </Form.Item>
        <Form.Item name="dirsText" label={t('admin.devices.dirs')} rules={[{ required: true }]}>
          <Input.TextArea spellCheck={false} rows={4} placeholder="D:\求职资料\简历" />
        </Form.Item>
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(unbinding)}
        title={t('admin.devices.forceUnbind')}
        description={t('admin.devices.unbindWarn')}
        confirmText={t('admin.devices.forceUnbind')}
        onCancel={() => setUnbinding(null)}
        onConfirm={() => {
          if (!unbinding || !accessToken) return;
          const devId = unbinding.id;
          setUnbinding(null);
          void hubApi
            .deleteDesktopDevice(accessToken, devId, tenantId)
            .then(async () => {
              await loadDevices();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />
    </>
  );
}

/* ==========================================================================
   3. Unified Connectors List (/admin/agent/connectors)
      Unified Connector Protocol = Optional MCP Tools + Optional Event Stream
   ========================================================================== */

interface ConnectorFormValues {
  code: string;
  name: string;
  sourceType: McpConnectorItem['sourceType'];
  targetSystemUrl: string;
  userAuthMode: McpConnectorItem['userAuthMode'];
  hasMcp: boolean;
  hasEventStream: boolean;
  transport: string;
  endpointUrl: string;
  mcpAuthSecret?: string;
  eventActionMode: McpConnectorItem['eventActionMode'];
  eventWindowSec: number;
  hmacSecret?: string;
}

interface RuleFormValues {
  sourceCode: string;
  pattern: string;
  minSeverity: EventRuleItem['minSeverity'];
  actionMode: EventRuleItem['actionMode'];
  windowSec: number;
}

export function AgentConnectorsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const selectSession = useChatStore((s) => s.selectSession);
  const setActiveModule = useChatStore((s) => s.setActiveModule);
  const { tab, setTab } = useUrlTableState('registry');

  const [connectors, setConnectors] = useState<McpConnectorItem[]>([]);
  const [rules, setRules] = useState<EventRuleItem[]>([]);
  const [eventLogs, setEventLogs] = useState<EventLogRow[]>([]);
  const [roleList, setRoleList] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [probingId, setProbingId] = useState<string | null>(null);

  const actionModeLabels: Record<string, string> = useMemo(
    () => ({
      agent_triage: t('connectorsPage.modeAgentTriage'),
      auto_workflow: t('connectorsPage.modeAutoWorkflow'),
      notify_only: t('connectorsPage.modeNotifyOnly'),
      drop: t('connectorsPage.modeDrop'),
    }),
    [t],
  );

  const severityMeta: Record<string, { label: string; color: string }> = useMemo(
    () => ({
      critical: { label: t('admin.events.severityCritical'), color: 'error' },
      warning: { label: t('admin.events.severityWarning'), color: 'warning' },
      info: { label: t('admin.events.severityInfo'), color: 'default' },
    }),
    [t],
  );

  const eventStatusMeta: Record<string, { label: string; color: string }> = useMemo(
    () => ({
      triaged: { label: t('admin.events.statusTriaged'), color: 'success' },
      triaging: { label: t('admin.events.statusTriaging'), color: 'processing' },
      coalesced: { label: t('admin.events.statusCoalesced'), color: 'purple' },
      delivered: { label: t('admin.events.statusNotified'), color: 'default' },
      notified: { label: t('admin.events.statusNotified'), color: 'default' },
    }),
    [t],
  );

  const loadConnectorsAndEvents = useCallback(async () => {
    if (!accessToken) {
      setConnectors([]);
      setRules([]);
      setEventLogs([]);
      setRoleList([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [connRes, ruleRes, logRes, roleRes] = await Promise.allSettled([
        hubApi.listAdminConnectors(accessToken, tenantId),
        hubApi.listEventRules(accessToken, tenantId),
        hubApi.listEventLogs(accessToken, tenantId),
        hubApi.listRoles(accessToken, tenantId),
      ]);

      if (connRes.status === 'fulfilled') {
        setConnectors(
          connRes.value.map((c) => ({
            id: c.id,
            code: c.code,
            name: { zh: c.name, en: c.name },
            sourceType: c.source_type,
            targetSystemUrl: c.target_system_url,
            userAuthMode: c.user_auth_mode,
            authScopes: c.auth_scopes,
            myCredential: c.my_credential
              ? {
                  authMethod: c.my_credential.method,
                  accountMask: c.my_credential.account_mask,
                  status: c.my_credential.status,
                  boundAt: c.my_credential.bound_at,
                }
              : null,
            hasMcp: c.has_mcp,
            hasEventStream: c.has_event_stream,
            endpointUrl: c.endpoint_url,
            transport: c.transport,
            toolsCount: c.tools_count,
            eventActionMode: c.event_action_mode,
            eventWindowSec: c.event_window_sec,
            avgLatencyMs: c.avg_latency_ms,
            isBuiltin: c.is_builtin,
            enabled: c.enabled,
            rolePolicies: c.role_policies ?? {},
            allowedRoles: { zh: '按角色 AI 策略全局生效', en: 'Governed by Global Role AI Policy' },
          })),
        );
      } else {
        setLoadError(connRes.reason instanceof Error ? connRes.reason.message : t('err.network'));
      }

      if (ruleRes.status === 'fulfilled') {
        setRules(
          ruleRes.value.map((r) => ({
            id: r.id,
            sourceCode: r.source_code,
            pattern: r.pattern,
            minSeverity: r.min_severity,
            actionMode: r.action_mode,
            windowSec: r.window_sec,
            enabled: r.enabled,
          })),
        );
      }

      if (logRes.status === 'fulfilled') {
        setEventLogs(
          (logRes.value.list ?? []).map((l) => {
            const rawStatus = l.status || 'delivered';
            const normalizedStatus: EventLogRow['status'] =
              rawStatus === 'coalesced' ||
              rawStatus === 'triaged' ||
              rawStatus === 'triaging' ||
              rawStatus === 'notified'
                ? rawStatus
                : 'delivered';
            const summaryStr = l.summary || l.event_type;
            return {
              id: l.id.slice(0, 14),
              sourceCode: l.source_code,
              eventType: l.event_type,
              severity: l.severity,
              status: normalizedStatus,
              triageSessionId: l.triage_session_id ?? null,
              summary: { zh: summaryStr, en: summaryStr },
              occurredAt: l.occurred_at,
            };
          }),
        );
      }

      if (roleRes.status === 'fulfilled') {
        setRoleList(
          roleRes.value.map((r) => ({
            id: r.id,
            code: r.code,
            name: { zh: r.name, en: r.name },
            levelRank: r.level_rank,
            dataScope: r.data_scope,
            isBuiltin: r.is_builtin,
            userCount: r.user_count,
            status: 'active',
            remark: { zh: '', en: '' },
            updatedAt: '',
            checkedPerms: r.permissions,
          })),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadConnectorsAndEvents();
  }, [loadConnectorsAndEvents]);

  const handleToggleConnector = (row: McpConnectorItem, checked: boolean) => {
    if (!accessToken) return;
    setConnectors((prev) => prev.map((c) => (c.id === row.id ? { ...c, enabled: checked } : c)));
    void hubApi
      .toggleAdminConnector(accessToken, row.id, checked, tenantId)
      .then(() => message.success(t('common.savedSuccess')))
      .catch((err: unknown) => {
        setConnectors((prev) => prev.map((c) => (c.id === row.id ? { ...c, enabled: !checked } : c)));
        void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
      });
  };

  const handleProbeConnector = async (row: McpConnectorItem) => {
    if (!accessToken) return;
    setProbingId(row.id);
    try {
      const res = await hubApi.probeAdminConnector(accessToken, row.id, tenantId);
      if (res.ok) {
        setConnectors((prev) =>
          prev.map((c) =>
            c.id === row.id
              ? { ...c, toolsCount: res.tools_count, avgLatencyMs: res.latency_ms }
              : c,
          ),
        );
        void message.success(
          t('connectorsPage.probeSuccess', { count: res.tools_count, ms: res.latency_ms }),
        );
      } else {
        void message.warning(
          t('connectorsPage.probeFailed', { err: res.error || t('err.network') }),
        );
      }
    } catch (err) {
      void message.error(
        t('connectorsPage.probeFailed', {
          err: err instanceof Error ? err.message : t('err.network'),
        }),
      );
    } finally {
      setProbingId(null);
    }
  };

  // Connector drawer/delete/role-scope
  const [connOpen, setConnOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<McpConnectorItem | null>(null);
  const [roleScopeConnId, setRoleScopeConnId] = useState<string | null>(null);
  const [savingRoleScope, setSavingRoleScope] = useState(false);
  const [deletingConn, setDeletingConn] = useState<McpConnectorItem | null>(null);

  const activeScopeConn = useMemo(
    () => connectors.find((c) => c.id === roleScopeConnId) ?? null,
    [connectors, roleScopeConnId],
  );

  // Event rule drawer/delete + log detail
  const [ruleOpen, setRuleOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<EventRuleItem | null>(null);
  const [deletingRule, setDeletingRule] = useState<EventRuleItem | null>(null);
  const [inspectLog, setInspectLog] = useState<EventLogRow | null>(null);

  return (
    <>
      <Alert
        type="info"
        showIcon
        title={t('admin.connectors.protocolNote')}
        style={{ marginBottom: 14 }}
      />

      <div className="pm-filter-card" style={{ paddingBlock: '6px 0', marginBottom: 14 }}>
        <Tabs
          activeKey={tab}
          tabBarStyle={{ marginBottom: 0, borderBottom: 'none' }}
          onChange={setTab}
          items={[
            { key: 'registry', label: t('admin.connectors.tabRegistry') },
            { key: 'rules', label: t('admin.connectors.tabRules') },
            { key: 'logs', label: t('admin.connectors.tabLogs') },
          ]}
        />
      </div>

      {tab === 'registry' && (
        <EnterpriseTable<McpConnectorItem>
          rowKey="id"
          urlPrefix="con"
          data={connectors}
          loading={loading}
          error={loadError}
          onRefresh={loadConnectorsAndEvents}
          exportFileName="unified_connectors"
          getCheckboxProps={(r) => ({ disabled: Boolean(r.isBuiltin) })}
          filterFields={[
            { name: 'keyword', label: t('common.name'), width: 185 },
            {
              name: 'sourceType',
              label: t('admin.connectors.sourceType'),
              type: 'select',
              width: 150,
              options: [
                { value: 'builtin', label: t('connectorsPage.sourceBuiltin') },
                { value: 'external', label: t('connectorsPage.sourceExternal') },
              ],
            },
            {
              name: 'capability',
              label: t('admin.connectors.capabilities'),
              type: 'select',
              width: 160,
              options: [
                { value: 'both', label: t('admin.connectors.capBoth') },
                { value: 'mcp_only', label: t('admin.connectors.capMcpOnly') },
                { value: 'event_only', label: t('admin.connectors.capEventOnly') },
              ],
            },
            {
              name: 'userAuthMode',
              label: t('admin.connectors.userAuthMode'),
              type: 'select',
              width: 165,
              options: [
                { value: 'password_or_sms', label: t('admin.connectors.authBoth') },
                { value: 'password', label: t('admin.connectors.authPassword') },
                { value: 'sms_otp', label: t('admin.connectors.authSms') },
                { value: 'none', label: t('admin.connectors.authNone') },
              ],
            },
            {
              name: 'status',
              label: t('common.status'),
              type: 'select',
              options: [
                { value: 'enabled', label: t('common.enabled') },
                { value: 'disabled', label: t('common.disabled') },
              ],
            },
          ]}
          matchFilter={(row, filters) => {
            const kw = (filters.keyword ?? '').toLowerCase();
            if (
              kw &&
              !row.code.toLowerCase().includes(kw) &&
              !L(locale, row.name).toLowerCase().includes(kw) &&
              !row.targetSystemUrl.toLowerCase().includes(kw)
            ) {
              return false;
            }
            if (filters.sourceType && row.sourceType !== filters.sourceType) return false;
            if (filters.userAuthMode && row.userAuthMode !== filters.userAuthMode) return false;
            if (filters.capability === 'both' && !(row.hasMcp && row.hasEventStream)) return false;
            if (filters.capability === 'mcp_only' && !(row.hasMcp && !row.hasEventStream)) return false;
            if (filters.capability === 'event_only' && !(!row.hasMcp && row.hasEventStream)) return false;
            if (filters.status === 'enabled' && !row.enabled) return false;
            if (filters.status === 'disabled' && row.enabled) return false;
            return true;
          }}
          primaryAction={{
            label: t('admin.connectors.addConnector'),
            icon: <PlusOutlined />,
            onClick: () => {
              setEditingConn(null);
              setConnOpen(true);
            },
          }}
          batchActions={[
            {
              key: 'enable',
              label: t('common.batchEnable'),
              icon: <CheckCircleOutlined />,
              onClick: (keys, _, clear) => {
                setConnectors((prev) => prev.map((c) => (keys.includes(c.id) ? { ...c, enabled: true } : c)));
                if (accessToken && !accessToken.startsWith('demo-jwt-')) {
                  for (const id of keys) {
                    if (!id.startsWith('con_')) {
                      void hubApi.toggleAdminConnector(accessToken, id, true, tenantId).catch(() => undefined);
                    }
                  }
                }
                clear();
                void message.success(t('common.actionSuccess'));
              },
            },
            {
              key: 'disable',
              label: t('common.batchDisable'),
              icon: <StopOutlined />,
              onClick: (keys, _, clear) => {
                setConnectors((prev) =>
                  prev.map((c) => (!c.isBuiltin && keys.includes(c.id) ? { ...c, enabled: false } : c)),
                );
                if (accessToken && !accessToken.startsWith('demo-jwt-')) {
                  for (const id of keys) {
                    if (!id.startsWith('con_')) {
                      void hubApi.toggleAdminConnector(accessToken, id, false, tenantId).catch(() => undefined);
                    }
                  }
                }
                clear();
                void message.success(t('common.actionSuccess'));
              },
            },
          ]}
          onBatchDelete={(keys) => {
            if (accessToken && !accessToken.startsWith('demo-jwt-')) {
              for (const id of keys) {
                if (!id.startsWith('con_')) {
                  void hubApi.deleteAdminConnector(accessToken, id, tenantId).catch(() => undefined);
                }
              }
            }
            setConnectors((prev) => prev.filter((c) => c.isBuiltin || !keys.includes(c.id)));
            void message.success(t('common.actionSuccess'));
          }}
          columns={[
            {
              title: t('common.code'),
              dataIndex: 'code',
              width: 195,
              render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
            },
            {
              title: t('common.name'),
              key: 'name',
              minWidth: 205,
              render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
            },
            {
              title: t('admin.connectors.sourceType'),
              dataIndex: 'sourceType',
              width: 135,
              render: (v: McpConnectorItem['sourceType']) => (
                <Tag color={v === 'builtin' ? 'cyan' : 'geekblue'}>
                  {v === 'builtin' ? t('connectorsPage.sourceBuiltin') : t('connectorsPage.sourceExternal')}
                </Tag>
              ),
            },
            {
              title: t('admin.connectors.targetUrl'),
              dataIndex: 'targetSystemUrl',
              width: 195,
              ellipsis: { showTitle: false },
              render: (v: string) => (
                <Tooltip title={v}>
                  <Typography.Text code style={{ fontSize: 12 }}>
                    {v}
                  </Typography.Text>
                </Tooltip>
              ),
            },
            {
              title: t('admin.connectors.userAuthMode'),
              dataIndex: 'userAuthMode',
              width: 145,
              render: (mode: McpConnectorItem['userAuthMode']) => {
                if (mode === 'password_or_sms') return <Tag color="processing">{t('admin.connectors.authBoth')}</Tag>;
                if (mode === 'password') return <Tag color="blue">{t('admin.connectors.authPassword')}</Tag>;
                if (mode === 'sms_otp') return <Tag color="purple">{t('admin.connectors.authSms')}</Tag>;
                return <Tag>{t('admin.connectors.authNone')}</Tag>;
              },
            },
            {
              title: t('admin.connectors.capabilities'),
              key: 'caps',
              width: 225,
              render: (_, r) => (
                <Space size={4} wrap>
                  {r.hasMcp && (
                    <Tag color="blue" className="tabular-nums">
                      {t('connectorsPage.toolsSummary', { count: r.toolsCount })}
                    </Tag>
                  )}
                  {r.hasEventStream && (
                    <Tag color="purple" className="tabular-nums">
                      {t('connectorsPage.eventStreamBadge', { sec: r.eventWindowSec })}
                    </Tag>
                  )}
                </Space>
              ),
            },
            {
              title: t('admin.connectors.endpointCol'),
              dataIndex: 'endpointUrl',
              minWidth: 230,
              ellipsis: { showTitle: false },
              render: (v: string) => <Tooltip title={v}>{v}</Tooltip>,
            },
            {
              title: t('connectorsPage.avgLatency'),
              dataIndex: 'avgLatencyMs',
              width: 110,
              align: 'right',
              render: (v: number) => <span className="tabular-nums">{v}ms</span>,
            },
            {
              title: t('common.status'),
              key: 'enabled',
              width: 95,
              render: (_, r) => (
                <Switch
                  size="small"
                  checked={r.enabled}
                  onChange={(checked) => handleToggleConnector(r, checked)}
                />
              ),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 225,
              render: (_, r) => (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    disabled={!r.hasMcp}
                    icon={<SafetyOutlined />}
                    onClick={() => setRoleScopeConnId(r.id)}
                  >
                    {t('admin.connectors.roleScopeBtn')}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingConn(r);
                      setConnOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        {
                          key: 'test',
                          disabled: probingId === r.id,
                          label: t('common.testConn'),
                          onClick: () => void handleProbeConnector(r),
                        },
                        { type: 'divider' },
                        {
                          key: 'delete',
                          danger: true,
                          disabled: Boolean(r.isBuiltin),
                          icon: <DeleteOutlined />,
                          label: t('common.delete'),
                          onClick: () => setDeletingConn(r),
                        },
                      ],
                    }}
                  >
                    <Button size="small" type="link" loading={probingId === r.id}>
                      {t('common.more')} <DownOutlined style={{ fontSize: 10 }} />
                    </Button>
                  </Dropdown>
                </Space>
              ),
            },
          ]}
        />
      )}

      {tab === 'rules' && (
        <EnterpriseTable<EventRuleItem>
          rowKey="id"
          urlPrefix="evr"
          data={rules}
          loading={loading}
          error={loadError}
          onRefresh={loadConnectorsAndEvents}
          exportFileName="event_stream_rules"
          filterFields={[
            { name: 'sourceCode', label: t('admin.events.sourceCode'), width: 175 },
            {
              name: 'actionMode',
              label: t('admin.events.actionMode'),
              type: 'select',
              width: 165,
              options: [
                { value: 'agent_triage', label: t('connectorsPage.modeAgentTriage') },
                { value: 'auto_workflow', label: t('connectorsPage.modeAutoWorkflow') },
                { value: 'notify_only', label: t('connectorsPage.modeNotifyOnly') },
              ],
            },
            {
              name: 'status',
              label: t('common.status'),
              type: 'select',
              options: [
                { value: 'enabled', label: t('common.enabled') },
                { value: 'disabled', label: t('common.disabled') },
              ],
            },
          ]}
          matchFilter={(row, filters) => {
            const sc = (filters.sourceCode ?? '').toLowerCase();
            if (sc && !row.sourceCode.toLowerCase().includes(sc) && !row.pattern.toLowerCase().includes(sc)) {
              return false;
            }
            if (filters.actionMode && row.actionMode !== filters.actionMode) return false;
            if (filters.status === 'enabled' && !row.enabled) return false;
            if (filters.status === 'disabled' && row.enabled) return false;
            return true;
          }}
          primaryAction={{
            label: t('admin.events.addRule'),
            icon: <PlusOutlined />,
            onClick: () => {
              setEditingRule(null);
              setRuleOpen(true);
            },
          }}
          onBatchDelete={(keys) => {
            if (!accessToken) return;
            void Promise.all(keys.map((id) => hubApi.deleteEventRule(accessToken, id, tenantId)))
              .then(async () => {
                await loadConnectorsAndEvents();
                void message.success(t('common.actionSuccess'));
              })
              .catch((err: unknown) =>
                message.error(err instanceof Error ? err.message : t('common.actionFailed')),
              );
          }}
          columns={[
            {
              title: t('admin.events.sourceCode'),
              dataIndex: 'sourceCode',
              width: 195,
              render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
            },
            { title: t('admin.events.pattern'), dataIndex: 'pattern', minWidth: 210 },
            {
              title: t('admin.events.severity'),
              dataIndex: 'minSeverity',
              width: 115,
              render: (v: string) => (
                <Tag color={severityMeta[v]?.color ?? 'default'}>
                  {severityMeta[v]?.label ?? v}
                </Tag>
              ),
            },
            {
              title: t('admin.events.actionMode'),
              dataIndex: 'actionMode',
              width: 150,
              render: (v: string) => <Tag color="processing">{actionModeLabels[v] ?? v}</Tag>,
            },
            {
              title: t('admin.events.windowSec'),
              dataIndex: 'windowSec',
              width: 135,
              align: 'right',
              render: (v: number) => <span className="tabular-nums">{v}s</span>,
            },
            {
              title: t('common.status'),
              key: 'status',
              width: 100,
              render: (_, row) => (
                <Switch
                  size="small"
                  checked={row.enabled}
                  onChange={(checked) => {
                    if (!accessToken) return;
                    setRules((prev) => prev.map((r) => (r.id === row.id ? { ...r, enabled: checked } : r)));
                    void hubApi
                      .updateEventRule(accessToken, row.id, { enabled: checked }, tenantId)
                      .then(() => message.success(t('common.savedSuccess')))
                      .catch((err: unknown) => {
                        setRules((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, enabled: !checked } : r)),
                        );
                        void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
                      });
                  }}
                />
              ),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 150,
              render: (_, row) => (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingRule(row);
                      setRuleOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    danger
                    type="link"
                    icon={<DeleteOutlined />}
                    onClick={() => setDeletingRule(row)}
                  >
                    {t('common.delete')}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      )}

      {tab === 'logs' && (
        <EnterpriseTable<EventLogRow>
          rowKey="id"
          urlPrefix="evl"
          data={eventLogs}
          loading={loading}
          error={loadError}
          onRefresh={loadConnectorsAndEvents}
          virtual
          scrollX={1160}
          scrollY={420}
          exportFileName="event_stream_logs"
          filterFields={[
            { name: 'sourceCode', label: t('admin.events.sourceCode'), width: 175 },
            {
              name: 'severity',
              label: t('admin.events.severity'),
              type: 'select',
              options: [
                { value: 'critical', label: t('admin.events.severityCritical') },
                { value: 'warning', label: t('admin.events.severityWarning') },
                { value: 'info', label: t('admin.events.severityInfo') },
              ],
            },
            { name: 'summary', label: t('admin.events.summary'), width: 195 },
          ]}
          matchFilter={(row, filters) => {
            const sc = (filters.sourceCode ?? '').toLowerCase();
            const sm = (filters.summary ?? '').toLowerCase();
            if (sc && !row.sourceCode.toLowerCase().includes(sc)) return false;
            if (filters.severity && row.severity !== filters.severity) return false;
            if (sm && !L(locale, row.summary).toLowerCase().includes(sm)) return false;
            return true;
          }}
          columns={[
            {
              title: t('admin.events.eventId'),
              dataIndex: 'id',
              width: 155,
              render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
            },
            {
              title: t('admin.events.sourceCode'),
              dataIndex: 'sourceCode',
              width: 165,
              render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
            },
            {
              title: t('admin.events.severity'),
              dataIndex: 'severity',
              width: 100,
              render: (v: string) => (
                <Tag color={severityMeta[v]?.color ?? 'default'}>
                  {severityMeta[v]?.label ?? v}
                </Tag>
              ),
            },
            {
              title: t('common.status'),
              dataIndex: 'status',
              width: 120,
              render: (v: string) => (
                <Tag color={eventStatusMeta[v]?.color ?? 'default'}>
                  {eventStatusMeta[v]?.label ?? v}
                </Tag>
              ),
            },
            {
              title: t('admin.events.summary'),
              key: 'summary',
              minWidth: 290,
              ellipsis: { showTitle: false },
              render: (_, row) => (
                <Tooltip title={L(locale, row.summary)}>{L(locale, row.summary)}</Tooltip>
              ),
            },
            { title: t('common.createdAt'), dataIndex: 'occurredAt', width: 165 },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 195,
              render: (_, row) => (
                <Space size={4}>
                  {row.triageSessionId && (
                    <Button
                      size="small"
                      type="link"
                      icon={<MessageOutlined />}
                      onClick={() => {
                        setActiveModule('projects');
                        selectSession(row.triageSessionId ?? null);
                        void navigate('/');
                      }}
                    >
                      {t('admin.events.openTriageSession')}
                    </Button>
                  )}
                  <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setInspectLog(row)}>
                    {t('common.detail')}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      )}

      {/* Unified Connector Form Drawer (Flexible: MCP Only / Event Stream Only / Both) */}
      <EnterpriseFormDrawer<ConnectorFormValues>
        open={connOpen}
        defaultWidth={540}
        title={editingConn ? t('admin.connectors.editConnector') : t('admin.connectors.addConnector')}
        initialValues={
          editingConn
            ? {
                code: editingConn.code,
                name: L(locale, editingConn.name),
                sourceType: editingConn.sourceType,
                targetSystemUrl: editingConn.targetSystemUrl,
                userAuthMode: editingConn.userAuthMode,
                hasMcp: editingConn.hasMcp,
                hasEventStream: editingConn.hasEventStream,
                transport: editingConn.transport,
                endpointUrl: editingConn.endpointUrl,
                eventActionMode: editingConn.eventActionMode,
                eventWindowSec: editingConn.eventWindowSec,
              }
            : {
                sourceType: 'external',
                userAuthMode: 'password_or_sms',
                hasMcp: true,
                hasEventStream: true,
                transport: 'Streamable HTTP',
                eventActionMode: 'agent_triage',
                eventWindowSec: 60,
              }
        }
        onClose={() => setConnOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          if (!vals.hasMcp && !vals.hasEventStream) {
            void message.warning(t('admin.connectors.requireOneCap'));
            return false;
          }
          const resolvedEndpoint = vals.hasMcp
            ? vals.endpointUrl
            : `webhook://hmac-sha256/${vals.code}`;
          const resolvedTransport = vals.hasMcp ? vals.transport : 'Event Stream Push';

          try {
            if (editingConn) {
              const res = await hubApi.updateAdminConnector(
                accessToken,
                editingConn.id,
                {
                  name: vals.name,
                  target_system_url: vals.targetSystemUrl,
                  user_auth_mode: vals.userAuthMode,
                  endpoint_url: resolvedEndpoint,
                  transport: resolvedTransport,
                  has_mcp: vals.hasMcp,
                  has_event_stream: vals.hasEventStream,
                  event_window_sec: vals.eventWindowSec,
                  auth_secret: vals.mcpAuthSecret || vals.hmacSecret || '',
                },
                tenantId,
              );
              if (res.probe_warning) {
                void message.warning(res.probe_warning);
              }
            } else {
              const res = await hubApi.registerAdminConnector(
                accessToken,
                {
                  code: vals.code,
                  name: vals.name,
                  target_system_url: vals.targetSystemUrl,
                  user_auth_mode: vals.userAuthMode,
                  endpoint_url: resolvedEndpoint,
                  transport: resolvedTransport,
                  has_mcp: vals.hasMcp,
                  has_event_stream: vals.hasEventStream,
                  event_window_sec: vals.eventWindowSec,
                  auth_secret: vals.mcpAuthSecret || vals.hmacSecret || '',
                },
                tenantId,
              );
              if (res.probe_warning) {
                void message.warning(res.probe_warning);
              }
            }
            await loadConnectorsAndEvents();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        {(form) => (
          <>
            <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}>
              <Input spellCheck={false} disabled={Boolean(editingConn)} placeholder="epinxing-connector" />
            </Form.Item>
            <Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}>
              <Input placeholder="MCP" />
            </Form.Item>
            <Form.Item name="sourceType" label={t('admin.connectors.sourceType')} rules={[{ required: true }]}>
              <Radio.Group
                disabled={Boolean(editingConn?.isBuiltin)}
                options={[
                  { value: 'external', label: t('connectorsPage.sourceExternal') },
                  { value: 'builtin', label: t('connectorsPage.sourceBuiltin') },
                ]}
              />
            </Form.Item>
            <Form.Item name="targetSystemUrl" label={t('admin.connectors.targetUrl')} rules={[{ required: true }]}>
              <Input spellCheck={false} placeholder="http://47.108.84.12" />
            </Form.Item>
            <Form.Item name="userAuthMode" label={t('admin.connectors.userAuthMode')} rules={[{ required: true }]}>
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
                    <Form.Item name="transport" label={t('admin.platform.protocol')} rules={[{ required: true }]}>
                      <Select
                        options={[
                          { value: 'Streamable HTTP', label: 'Streamable HTTP' },
                          { value: 'SSE Legacy', label: 'SSE Legacy' },
                        ]}
                      />
                    </Form.Item>
                    <Form.Item name="endpointUrl" label={t('admin.connectors.mcpEndpointLabel')} rules={[{ required: true }]}>
                      <Input spellCheck={false} placeholder="https://mcp-gw.ct-prop.com/parking/connector" />
                    </Form.Item>
                    <Form.Item name="mcpAuthSecret" label={t('admin.connectors.mcpSecretLabel')}>
                      <Input.Password placeholder="••••••••" />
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
                  <>
                    <Form.Item name="eventActionMode" label={t('admin.events.actionMode')}>
                      <Select
                        options={[
                          { value: 'agent_triage', label: t('connectorsPage.modeAgentTriage') },
                          { value: 'auto_workflow', label: t('connectorsPage.modeAutoWorkflow') },
                          { value: 'notify_only', label: t('connectorsPage.modeNotifyOnly') },
                        ]}
                      />
                    </Form.Item>
                    <Form.Item name="eventWindowSec" label={t('admin.events.windowSec')}>
                      <InputNumber min={5} max={3600} style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item name="hmacSecret" label={t('admin.connectors.hmacSecret')}>
                      <Input.Password placeholder="••••••••" />
                    </Form.Item>
                  </>
                )
              }
            </Form.Item>
          </>
        )}
      </EnterpriseFormDrawer>

      {/* Event Stream Routing Rule Form Drawer */}
      <EnterpriseFormDrawer<RuleFormValues>
        open={ruleOpen}
        title={editingRule ? t('admin.events.editRule') : t('admin.events.addRule')}
        initialValues={
          editingRule
            ? {
                sourceCode: editingRule.sourceCode,
                pattern: editingRule.pattern,
                minSeverity: editingRule.minSeverity,
                actionMode: editingRule.actionMode,
                windowSec: editingRule.windowSec,
              }
            : {
                sourceCode: connectors.find((c) => c.hasEventStream)?.code ?? '',
                minSeverity: 'warning',
                actionMode: 'agent_triage',
                windowSec: 60,
              }
        }
        onClose={() => setRuleOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          try {
            if (editingRule) {
              await hubApi.updateEventRule(
                accessToken,
                editingRule.id,
                {
                  source_code: vals.sourceCode,
                  pattern: vals.pattern,
                  min_severity: vals.minSeverity,
                  action_mode: vals.actionMode,
                  window_sec: vals.windowSec,
                },
                tenantId,
              );
            } else {
              await hubApi.createEventRule(
                accessToken,
                {
                  source_code: vals.sourceCode,
                  pattern: vals.pattern,
                  min_severity: vals.minSeverity,
                  action_mode: vals.actionMode,
                  window_sec: vals.windowSec,
                  enabled: true,
                },
                tenantId,
              );
            }
            await loadConnectorsAndEvents();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        <Form.Item name="sourceCode" label={t('admin.events.sourceCode')} rules={[{ required: true }]}>
          <Select
            options={connectors
              .filter((c) => c.hasEventStream)
              .map((c) => ({ value: c.code, label: `${L(locale, c.name)} (${c.code})` }))}
          />
        </Form.Item>
        <Form.Item name="pattern" label={t('admin.events.pattern')} rules={[{ required: true }]}>
          <Input spellCheck={false} placeholder="property.fee.arrears_alert" />
        </Form.Item>
        <Form.Item name="minSeverity" label={t('admin.events.severity')} rules={[{ required: true }]}>
          <Select
            options={[
              { value: 'critical', label: t('admin.events.severityCritical') },
              { value: 'warning', label: t('admin.events.severityWarning') },
              { value: 'info', label: t('admin.events.severityInfo') },
            ]}
          />
        </Form.Item>
        <Form.Item name="actionMode" label={t('admin.events.actionMode')} rules={[{ required: true }]}>
          <Select
            options={[
              { value: 'agent_triage', label: t('connectorsPage.modeAgentTriage') },
              { value: 'auto_workflow', label: t('connectorsPage.modeAutoWorkflow') },
              { value: 'notify_only', label: t('connectorsPage.modeNotifyOnly') },
            ]}
          />
        </Form.Item>
        <Form.Item name="windowSec" label={t('admin.events.windowSec')} rules={[{ required: true }]}>
          <InputNumber min={5} max={3600} style={{ width: '100%' }} />
        </Form.Item>
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(deletingConn)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeletingConn(null)}
        onConfirm={() => {
          if (!deletingConn || !accessToken) return;
          const targetId = deletingConn.id;
          setDeletingConn(null);
          void hubApi
            .deleteAdminConnector(accessToken, targetId, tenantId)
            .then(async () => {
              await loadConnectorsAndEvents();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />

      <ConfirmModal
        open={Boolean(deletingRule)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeletingRule(null)}
        onConfirm={() => {
          if (!deletingRule || !accessToken) return;
          const targetId = deletingRule.id;
          setDeletingRule(null);
          void hubApi
            .deleteEventRule(accessToken, targetId, tenantId)
            .then(async () => {
              await loadConnectorsAndEvents();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />

      <Drawer
        open={Boolean(activeScopeConn)}
        title={
          activeScopeConn
            ? `${t('admin.connectors.roleScopeTitle')} · ${L(locale, activeScopeConn.name)}`
            : ''
        }
        onClose={() => setRoleScopeConnId(null)}
        resizable={{ onResize: () => {} }}
        styles={{ wrapper: { width: 580 } }}
        footer={
          <Flex justify="flex-end" gap={24}>
            <Button style={{ width: 108 }} disabled={savingRoleScope} onClick={() => setRoleScopeConnId(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="primary"
              loading={savingRoleScope}
              style={{ minWidth: 108 }}
              onClick={() => {
                if (!activeScopeConn || !accessToken) return;
                const payload: Record<string, 'allow' | 'read_only' | 'deny'> = {};
                for (const rl of roleList) {
                  payload[rl.code] = activeScopeConn.rolePolicies?.[rl.code] ?? 'read_only';
                }
                setSavingRoleScope(true);
                void hubApi
                  .updateConnectorRolePolicies(accessToken, activeScopeConn.id, payload, tenantId)
                  .then(async () => {
                    setRoleScopeConnId(null);
                    await loadConnectorsAndEvents();
                    void message.success(t('common.savedSuccess'));
                  })
                  .catch((err: unknown) =>
                    message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                  )
                  .finally(() => setSavingRoleScope(false));
              }}
            >
              {t('common.save')}
            </Button>
          </Flex>
        }
      >
        {activeScopeConn && (
          <Flex vertical gap={14}>
            <Alert type="info" showIcon title={t('admin.connectors.roleScopeHint')} />
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={roleList}
              columns={[
                {
                  title: t('admin.system.roleListTitle'),
                  key: 'roleName',
                  width: 175,
                  render: (_, rl) => (
                    <div>
                      <Typography.Text strong>{L(locale, rl.name)}</Typography.Text>
                      <div>
                        <Typography.Text type="secondary" code style={{ fontSize: 11.5 }}>
                          {rl.code}
                        </Typography.Text>
                      </div>
                    </div>
                  ),
                },
                {
                  title: t('admin.system.connectorPolicyCol'),
                  key: 'policy',
                  render: (_, rl) => (
                    <Radio.Group
                      size="small"
                      value={activeScopeConn.rolePolicies?.[rl.code] ?? 'read_only'}
                      onChange={(e) => {
                        const mode = e.target.value as AiAccessMode;
                        setConnectors((prev) =>
                          prev.map((c) =>
                            c.id !== activeScopeConn.id
                              ? c
                              : {
                                  ...c,
                                  rolePolicies: { ...(c.rolePolicies ?? {}), [rl.code]: mode },
                                },
                          ),
                        );
                      }}
                      options={[
                        { value: 'allow', label: t('admin.system.accessAllow') },
                        { value: 'read_only', label: t('admin.system.accessReadOnly') },
                        { value: 'deny', label: t('admin.system.accessDeny') },
                      ]}
                    />
                  ),
                },
              ]}
            />
          </Flex>
        )}
      </Drawer>

      <Drawer
        open={Boolean(inspectLog)}
        title={t('admin.events.detailTitle')}
        onClose={() => setInspectLog(null)}
        resizable={{ onResize: () => {} }}
        styles={{ wrapper: { width: 520 } }}
      >
        {inspectLog && (
          <Flex vertical gap={14}>
            <Descriptions bordered column={1} size="small">
              <Descriptions.Item label={t('admin.events.eventId')}>{inspectLog.id}</Descriptions.Item>
              <Descriptions.Item label={t('admin.events.sourceCode')}>
                <Typography.Text code>{inspectLog.sourceCode}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('admin.events.pattern')}>{inspectLog.eventType}</Descriptions.Item>
              <Descriptions.Item label={t('admin.events.severity')}>
                <Tag color={severityMeta[inspectLog.severity]?.color ?? 'warning'}>
                  {severityMeta[inspectLog.severity]?.label ?? inspectLog.severity}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('admin.events.hmacGuardLabel')}>
                {t('admin.events.hmacVerifiedText')}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.status')}>
                <Tag color={eventStatusMeta[inspectLog.status]?.color ?? 'processing'}>
                  {eventStatusMeta[inspectLog.status]?.label ?? inspectLog.status}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('admin.events.summary')}>
                {L(locale, inspectLog.summary)}
              </Descriptions.Item>
              <Descriptions.Item label={t('common.createdAt')}>{inspectLog.occurredAt}</Descriptions.Item>
            </Descriptions>
            {inspectLog.triageSessionId && (
              <Button
                type="primary"
                icon={<MessageOutlined />}
                onClick={() => {
                  const sid = inspectLog.triageSessionId ?? null;
                  setInspectLog(null);
                  setActiveModule('projects');
                  selectSession(sid);
                  void navigate('/');
                }}
              >
                {t('admin.events.openTriageSession')}
              </Button>
            )}
          </Flex>
        )}
      </Drawer>
    </>
  );
}
