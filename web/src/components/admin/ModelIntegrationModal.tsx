import {
  CheckCircleFilled,
  CloseOutlined,
  DeleteOutlined,
  DownloadOutlined,
  ExclamationCircleFilled,
  PlusOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  StarOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Button,
  Checkbox,
  Col,
  Empty,
  Flex,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import {
  findProviderTemplate,
  PROTOCOL_OPTIONS,
  PROVIDER_TEMPLATES,
  type ProviderProtocol,
  type ProviderTemplate,
} from '@/config/providerTemplates';
import { useAuthStore } from '@/stores/useAuthStore';
import type { ModelCapabilityKey, ModelProviderItem, TenantModelRow } from '@/types/domain';

export interface DraftModelItem {
  modelCode: string;
  displayName: string;
  capabilities: ModelCapabilityKey[];
  costInputYuan: string;
  costOutputYuan: string;
  inputPriceYuan: string;
  outputPriceYuan: string;
  rpmLimit: number;
}

interface DiscoveredItem {
  id: string;
  displayName: string;
  capabilities: ModelCapabilityKey[];
}

interface ModelIntegrationModalProps {
  open: boolean;
  editingProvider: ModelProviderItem | null;
  existingModels: TenantModelRow[];
  capabilityOptions: Array<{ value: ModelCapabilityKey; label: string }>;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

function inferCapabilitiesFromCode(modelId: string): ModelCapabilityKey[] {
  const lower = modelId.toLowerCase();
  const caps: ModelCapabilityKey[] = ['tool_call'];
  if (
    lower.includes('reason') ||
    lower.includes('-r1') ||
    lower.includes('/r1') ||
    lower.startsWith('o1') ||
    lower.startsWith('o3') ||
    lower.startsWith('o4') ||
    lower.includes('thinking') ||
    lower.includes('t1')
  ) {
    caps.push('reasoning');
  }
  if (
    lower.includes('vl') ||
    lower.includes('vision') ||
    lower.includes('4o') ||
    lower.includes('gpt-4.1') ||
    lower.includes('claude') ||
    lower.includes('gemini')
  ) {
    caps.push('vision');
  }
  caps.push('structured_output');
  return caps;
}

export function ModelIntegrationModal({
  open,
  editingProvider,
  existingModels,
  capabilityOptions,
  onClose,
  onSaved,
}: ModelIntegrationModalProps) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const multiTenant = useAuthStore((s) => s.multiTenant);

  const [presetId, setPresetId] = useState<string>('deepseek');
  const [name, setName] = useState<string>('DeepSeek');
  const [protocol, setProtocol] = useState<ProviderProtocol>('openai_chat');
  const [baseUrl, setBaseUrl] = useState<string>('https://api.deepseek.com');
  const [apiKey, setApiKey] = useState<string>('');
  const [models, setModels] = useState<DraftModelItem[]>([]);

  const [manualInputOpen, setManualInputOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');

  const [pulling, setPulling] = useState(false);
  const [pullModalOpen, setPullModalOpen] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredItem[]>([]);
  const [pullLatencyMs, setPullLatencyMs] = useState<number>(0);
  const [pullSearch, setPullSearch] = useState('');
  const [selectedPullIds, setSelectedPullIds] = useState<string[]>([]);

  const [probing, setProbing] = useState(false);
  const [probeSummary, setProbeSummary] = useState<{ ms: number; count: number } | null>(null);
  const [verifiedMap, setVerifiedMap] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  // Sync initial form state whenever modal opens
  useEffect(() => {
    if (!open) return;
    setManualInputOpen(false);
    setManualCode('');
    setProbeSummary(null);
    setVerifiedMap({});
    setApiKey('');

    if (editingProvider) {
      const matched = findProviderTemplate(
        editingProvider.presetId,
        editingProvider.code,
        editingProvider.baseUrl,
      );
      setPresetId(matched?.id ?? 'custom');
      setName(editingProvider.name);
      setProtocol(editingProvider.protocol);
      setBaseUrl(editingProvider.baseUrl);
      const bound = existingModels
        .filter(
          (m) =>
            (m.endpointId && m.endpointId === editingProvider.id) ||
            m.providerCode === editingProvider.code,
        )
        .map((m) => ({
          modelCode: m.modelCode,
          displayName: m.displayName,
          capabilities: m.capabilities.length > 0 ? m.capabilities : inferCapabilitiesFromCode(m.modelCode),
          costInputYuan: m.costInputYuan,
          costOutputYuan: m.costOutputYuan,
          inputPriceYuan: m.inputPriceYuan,
          outputPriceYuan: m.outputPriceYuan,
          rpmLimit: m.rpmLimit || 120,
        }));
      setModels(bound);
    } else {
      const ds = PROVIDER_TEMPLATES.find((it) => it.id === 'deepseek') ?? PROVIDER_TEMPLATES[0];
      setPresetId(ds.id);
      setName(locale === 'en-US' ? ds.defaultDisplayNameEn : ds.defaultDisplayNameZh);
      setProtocol(ds.protocol);
      setBaseUrl(ds.baseUrl);
      setModels([]);
    }
  }, [editingProvider, existingModels, locale, open]);

  const activeTemplate: ProviderTemplate = useMemo(
    () =>
      PROVIDER_TEMPLATES.find((it) => it.id === presetId) ??
      PROVIDER_TEMPLATES[PROVIDER_TEMPLATES.length - 1],
    [presetId],
  );

  const handleSelectPreset = (nextId: string) => {
    const tpl = PROVIDER_TEMPLATES.find((it) => it.id === nextId);
    if (!tpl) return;
    setPresetId(tpl.id);
    setName(locale === 'en-US' ? tpl.defaultDisplayNameEn : tpl.defaultDisplayNameZh);
    setProtocol(tpl.protocol);
    setBaseUrl(tpl.baseUrl);
    setProbeSummary(null);
    setVerifiedMap({});
  };

  const defaultPricesFor = (preset?: {
    costInputYuan?: string;
    costOutputYuan?: string;
    inputPriceYuan?: string;
    outputPriceYuan?: string;
  }) => {
    if (!multiTenant) {
      return {
        costInputYuan: '0',
        costOutputYuan: '0',
        inputPriceYuan: '0',
        outputPriceYuan: '0',
      };
    }
    return {
      costInputYuan: preset?.costInputYuan ?? '1.00',
      costOutputYuan: preset?.costOutputYuan ?? '3.00',
      inputPriceYuan: preset?.inputPriceYuan ?? '2.00',
      outputPriceYuan: preset?.outputPriceYuan ?? '6.00',
    };
  };

  const handleAddRecommended = () => {
    if (activeTemplate.recommendedModels.length === 0) return;
    const existingSet = new Set(models.map((m) => m.modelCode));
    const toAppend: DraftModelItem[] = [];
    for (const rec of activeTemplate.recommendedModels) {
      if (existingSet.has(rec.modelCode)) continue;
      toAppend.push({
        modelCode: rec.modelCode,
        displayName: rec.displayName,
        capabilities: [...rec.capabilities],
        ...defaultPricesFor(rec),
        rpmLimit: 120,
      });
    }
    if (toAppend.length === 0) {
      void message.info(t('admin.models.addedBadge'));
      return;
    }
    setModels((prev) => [...prev, ...toAppend]);
  };

  const handleConfirmManualAdd = () => {
    const clean = manualCode.trim();
    if (!clean) return;
    if (models.some((m) => m.modelCode === clean)) {
      setManualCode('');
      setManualInputOpen(false);
      return;
    }
    const matchedRec = activeTemplate.recommendedModels.find((r) => r.modelCode === clean);
    setModels((prev) => [
      ...prev,
      {
        modelCode: clean,
        displayName: matchedRec?.displayName ?? clean,
        capabilities: matchedRec ? [...matchedRec.capabilities] : inferCapabilitiesFromCode(clean),
        ...defaultPricesFor(matchedRec),
        rpmLimit: 120,
      },
    ]);
    setManualCode('');
    setManualInputOpen(false);
  };

  const handlePullModels = async () => {
    if (!accessToken) return;
    if (!baseUrl.trim() || (!editingProvider && !apiKey.trim())) {
      void message.warning(`${t('admin.models.baseUrl')} / ${t('admin.models.apiKeyLabel')}`);
      return;
    }
    setPulling(true);
    try {
      const res = await hubApi.fetchUpstreamModels(
        accessToken,
        {
          endpoint_id: editingProvider?.id,
          protocol,
          base_url: baseUrl.trim(),
          api_key: apiKey.trim() || undefined,
        },
        tenantId,
      );
      const mapped: DiscoveredItem[] = res.models.map((m) => ({
        id: m.id,
        displayName: m.display_name || m.id,
        capabilities: (m.capabilities?.length
          ? m.capabilities
          : inferCapabilitiesFromCode(m.id)) as ModelCapabilityKey[],
      }));
      setDiscovered(mapped);
      setPullLatencyMs(res.latency_ms);
      setPullSearch('');
      setSelectedPullIds([]);
      setPullModalOpen(true);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setPulling(false);
    }
  };

  const handleProbeAll = async () => {
    if (!accessToken) return;
    if (!baseUrl.trim() || (!editingProvider && !apiKey.trim())) {
      void message.warning(`${t('admin.models.baseUrl')} / ${t('admin.models.apiKeyLabel')}`);
      return;
    }
    setProbing(true);
    try {
      const res = await hubApi.probeEndpointIntegration(
        accessToken,
        {
          endpoint_id: editingProvider?.id,
          protocol,
          base_url: baseUrl.trim(),
          api_key: apiKey.trim() || undefined,
          model_codes: models.map((m) => m.modelCode),
        },
        tenantId,
      );
      setProbeSummary({ ms: res.latency_ms, count: res.discovered_count });
      const nextMap: Record<string, boolean> = {};
      for (const chk of res.checks) {
        nextMap[chk.model_code] = chk.verified;
      }
      setVerifiedMap(nextMap);
      void message.success(
        t('admin.models.probeOk', { ms: res.latency_ms, count: res.discovered_count }),
      );
    } catch (err) {
      setProbeSummary(null);
      void message.error(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setProbing(false);
    }
  };

  const handleSave = async () => {
    if (!accessToken) return;
    if (!name.trim() || !baseUrl.trim() || (!editingProvider && !apiKey.trim())) {
      void message.warning(
        `${t('admin.models.providerName')} / ${t('admin.models.baseUrl')} / ${t('admin.models.apiKeyLabel')}`,
      );
      return;
    }
    setSaving(true);
    try {
      const wireModels = models.map((m) => ({
        model_code: m.modelCode,
        display_name: m.displayName.trim() || m.modelCode,
        capabilities: m.capabilities,
        cost_input_yuan: m.costInputYuan,
        cost_output_yuan: m.costOutputYuan,
        input_price: m.inputPriceYuan,
        output_price: m.outputPriceYuan,
        rpm_limit: m.rpmLimit || 120,
      }));

      if (editingProvider) {
        await hubApi.updateAdminEndpoint(
          accessToken,
          editingProvider.id,
          {
            preset_id: presetId,
            name: name.trim(),
            protocol,
            base_url: baseUrl.trim(),
            api_key: apiKey.trim() || undefined,
            models: wireModels,
          },
          tenantId,
        );
      } else {
        await hubApi.createAdminEndpoint(
          accessToken,
          {
            preset_id: presetId,
            name: name.trim(),
            protocol,
            base_url: baseUrl.trim(),
            api_key: apiKey.trim(),
            models: wireModels,
          },
          tenantId,
        );
      }
      await onSaved();
      void message.success(t('common.savedSuccess'));
      onClose();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : t('err.internal'));
    } finally {
      setSaving(false);
    }
  };

  const presetOptions = useMemo(() => {
    const buildPresetOption = (tpl: ProviderTemplate) => {
      const title = locale === 'en-US' ? tpl.nameEn : tpl.nameZh;
      const tag = locale === 'en-US' ? tpl.tagEn : tpl.tagZh;
      return {
        value: tpl.id,
        badge: tpl.badge,
        shortTitle: title,
        searchText: `${tpl.nameZh} ${tpl.nameEn} ${tpl.badge} ${tpl.code} ${tpl.baseUrl}`.toLowerCase(),
        label: (
          <Flex align="center" justify="space-between" gap={8}>
            <Space size={8}>
              <span className="pm-mi-badge">{tpl.badge}</span>
              <span>{title}</span>
            </Space>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {tag}
            </Typography.Text>
          </Flex>
        ),
      };
    };

    return [
      {
        label: t('admin.models.groupChina'),
        options: PROVIDER_TEMPLATES.filter((it) => it.group === 'china').map(buildPresetOption),
      },
      {
        label: t('admin.models.groupGlobal'),
        options: PROVIDER_TEMPLATES.filter((it) => it.group === 'global').map(buildPresetOption),
      },
      {
        label: t('admin.models.groupLocal'),
        options: PROVIDER_TEMPLATES.filter((it) => it.group === 'local' || it.group === 'custom').map(
          buildPresetOption,
        ),
      },
    ];
  }, [locale, t]);

  const existingCodeSet = useMemo(() => new Set(models.map((m) => m.modelCode)), [models]);

  const filteredDiscovered = useMemo(() => {
    const kw = pullSearch.trim().toLowerCase();
    if (!kw) return discovered;
    return discovered.filter(
      (d) => d.id.toLowerCase().includes(kw) || d.displayName.toLowerCase().includes(kw),
    );
  }, [discovered, pullSearch]);

  const selectableFilteredIds = useMemo(
    () => filteredDiscovered.filter((d) => !existingCodeSet.has(d.id)).map((d) => d.id),
    [existingCodeSet, filteredDiscovered],
  );

  const handleConfirmPullSelection = () => {
    if (selectedPullIds.length === 0) {
      setPullModalOpen(false);
      return;
    }
    const pickSet = new Set(selectedPullIds);
    const additions: DraftModelItem[] = discovered
      .filter((d) => pickSet.has(d.id) && !existingCodeSet.has(d.id))
      .map((d) => {
        const matchedRec = activeTemplate.recommendedModels.find((r) => r.modelCode === d.id);
        return {
          modelCode: d.id,
          displayName: matchedRec?.displayName ?? d.displayName,
          capabilities: matchedRec ? [...matchedRec.capabilities] : d.capabilities,
          ...defaultPricesFor(matchedRec),
          rpmLimit: 120,
        };
      });
    setModels((prev) => [...prev, ...additions]);
    setPullModalOpen(false);
  };

  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');
  const canProbeOrPull = Boolean(baseUrl.trim() && (editingProvider || apiKey.trim()));

  return (
    <>
      <Modal
        open={open}
        width={760}
        centered
        closable={false}
        maskClosable={false}
        destroyOnHidden
        footer={null}
        styles={{
          container: { padding: 0, overflow: 'hidden', borderRadius: 16 },
          body: { padding: 0 },
        }}
        onCancel={onClose}
      >
        {/* Top Header */}
        <div className="pm-mi-header">
          <span className="pm-mi-title">
            {editingProvider ? t('admin.models.editProvider') : t('admin.models.addProvider')}
          </span>
          <div className="pm-mi-head-links">
            {activeTemplate.consoleUrl && (
              <a
                className="pm-mi-ext-link"
                href={activeTemplate.consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('admin.models.consoleLink')} ↗
              </a>
            )}
            {activeTemplate.docsUrl && (
              <a
                className="pm-mi-ext-link"
                href={activeTemplate.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('admin.models.docsLink')} ↗
              </a>
            )}
            <button
              type="button"
              className="pm-mi-close-btn"
              aria-label={t('common.cancel')}
              onClick={onClose}
            >
              <CloseOutlined />
            </button>
          </div>
        </div>

        {/* Main Body */}
        <div className="pm-mi-body">
          {/* Row 1: Provider Preset + Integration Name */}
          <Row gutter={16} style={{ marginBottom: 16 }}>
            <Col xs={24} sm={12}>
              <div className="pm-mi-field-label">{t('admin.models.providerPreset')}</div>
              <Select
                size="large"
                style={{ width: '100%' }}
                showSearch
                value={presetId}
                onChange={handleSelectPreset}
                filterOption={(input, option) =>
                  Boolean(
                    (option as { searchText?: string } | undefined)?.searchText?.includes(
                      input.trim().toLowerCase(),
                    ),
                  )
                }
                labelRender={() => (
                  <Space size={8}>
                    <span className="pm-mi-badge">{activeTemplate.badge}</span>
                    <span>
                      {locale === 'en-US' ? activeTemplate.nameEn : activeTemplate.nameZh}
                    </span>
                  </Space>
                )}
                options={presetOptions}
              />
            </Col>
            <Col xs={24} sm={12}>
              <div className="pm-mi-field-label">{t('admin.models.providerName')}</div>
              <Input
                size="large"
                autoComplete="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="DeepSeek"
              />
            </Col>
          </Row>

          {/* Row 2: 4-Card API Protocol Selector */}
          <div style={{ marginBottom: 16 }}>
            <div className="pm-mi-field-label">
              <span>{t('admin.models.apiProtocol')}</span>
              <Tooltip title={t('admin.models.apiProtocolTip')}>
                <QuestionCircleOutlined style={{ fontSize: 13, cursor: 'help' }} />
              </Tooltip>
            </div>
            <div className="pm-mi-proto-grid">
              {PROTOCOL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`pm-mi-proto-card${protocol === opt.value ? ' is-active' : ''}`}
                  onClick={() => {
                    setProtocol(opt.value);
                    setProbeSummary(null);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row 3: Quick Endpoints */}
          {activeTemplate.quickEndpoints.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div className="pm-mi-field-label">{t('admin.models.quickEndpoints')}</div>
              <div className="pm-mi-quick-list">
                {activeTemplate.quickEndpoints.map((qe) => {
                  const isActive =
                    protocol === qe.protocol &&
                    normalizedBaseUrl === qe.baseUrl.replace(/\/+$/, '');
                  return (
                    <button
                      key={qe.id}
                      type="button"
                      className={`pm-mi-quick-pill${isActive ? ' is-active' : ''}`}
                      onClick={() => {
                        setProtocol(qe.protocol);
                        setBaseUrl(qe.baseUrl);
                        setProbeSummary(null);
                      }}
                    >
                      {locale === 'en-US' ? qe.labelEn : qe.labelZh}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Row 4: API URL + API Key */}
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <div className="pm-mi-field-label">{t('admin.models.baseUrl')}</div>
              <Input
                size="large"
                autoComplete="off"
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  setProbeSummary(null);
                }}
                placeholder={activeTemplate.baseUrl || 'https://api.deepseek.com'}
              />
            </Col>
            <Col xs={24} sm={12}>
              <div className="pm-mi-field-label">{t('admin.models.apiKeyLabel')}</div>
              <Input.Password
                size="large"
                autoComplete="new-password"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setProbeSummary(null);
                }}
                placeholder={
                  editingProvider
                    ? t('admin.models.apiKeyKeepPlaceholder')
                    : activeTemplate.apiKeyPlaceholder
                }
              />
            </Col>
          </Row>

          <div className="pm-mi-divider" />

          {/* Row 5: Model List Section */}
          <div className="pm-mi-models-head">
            <div className="pm-mi-models-title">
              <span>
                {t('admin.models.inlineModelList')} ({models.length})
              </span>
              <Tooltip title={t('admin.models.inlineModelListTip')}>
                <QuestionCircleOutlined
                  style={{ fontSize: 13, color: 'var(--ant-color-text-tertiary)', cursor: 'help' }}
                />
              </Tooltip>
            </div>
            <Space size={8} wrap>
              <Button
                icon={<DownloadOutlined />}
                loading={pulling}
                onClick={() => void handlePullModels()}
              >
                {t('admin.models.pullModelsBtn')}
              </Button>
              <Button
                type="text"
                icon={<StarOutlined />}
                disabled={activeTemplate.recommendedModels.length === 0}
                onClick={handleAddRecommended}
              >
                {t('admin.models.recommendBtn')}
              </Button>
              <Button
                icon={<PlusOutlined />}
                onClick={() => setManualInputOpen((v) => !v)}
              >
                {t('admin.models.addInlineBtn')}
              </Button>
            </Space>
          </div>

          {manualInputOpen && (
            <Flex gap={8} style={{ marginBottom: 10 }}>
              <Input
                autoFocus
                autoComplete="off"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onPressEnter={handleConfirmManualAdd}
                placeholder={t('admin.models.manualInputPlaceholder')}
              />
              <Button type="primary" onClick={handleConfirmManualAdd}>
                {t('admin.models.addInlineBtn')}
              </Button>
              <Button
                onClick={() => {
                  setManualCode('');
                  setManualInputOpen(false);
                }}
              >
                {t('common.cancel')}
              </Button>
            </Flex>
          )}

          {models.length === 0 ? (
            <div className="pm-mi-empty-box">{t('admin.models.emptyModelsHint')}</div>
          ) : (
            <div className="pm-mi-model-list">
              {models.map((item, idx) => {
                const verified = verifiedMap[item.modelCode];
                return (
                  <div key={item.modelCode} className="pm-mi-model-row">
                    <Space size={8} style={{ minWidth: 0, flex: '1 1 220px' }}>
                      {verified === true && (
                        <CheckCircleFilled style={{ color: 'var(--ant-color-success)' }} />
                      )}
                      {verified === false && (
                        <ExclamationCircleFilled style={{ color: 'var(--ant-color-warning)' }} />
                      )}
                      <Typography.Text
                        code
                        ellipsis={{ tooltip: item.modelCode }}
                        style={{ maxWidth: 185 }}
                      >
                        {item.modelCode}
                      </Typography.Text>
                      <Input
                        size="small"
                        value={item.displayName}
                        placeholder={t('admin.models.displayName')}
                        style={{ width: 145 }}
                        onChange={(e) => {
                          const v = e.target.value;
                          setModels((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, displayName: v } : row)),
                          );
                        }}
                      />
                    </Space>

                    <Space size={6} wrap style={{ justifyContent: 'flex-end' }}>
                      <Select
                        mode="multiple"
                        size="small"
                        maxTagCount={2}
                        style={{ minWidth: 165, maxWidth: 210 }}
                        value={item.capabilities}
                        options={capabilityOptions}
                        onChange={(caps) => {
                          setModels((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, capabilities: caps } : row,
                            ),
                          );
                        }}
                      />
                      {multiTenant && (
                        <Tooltip title={`${t('admin.models.inputPrice')} / ${t('admin.models.outputPrice')}`}>
                          <Space.Compact size="small">
                            <Input
                              prefix="¥"
                              style={{ width: 74 }}
                              value={item.inputPriceYuan}
                              onChange={(e) => {
                                const v = e.target.value;
                                setModels((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, inputPriceYuan: v } : row,
                                  ),
                                );
                              }}
                            />
                            <Input
                              prefix="¥"
                              style={{ width: 74 }}
                              value={item.outputPriceYuan}
                              onChange={(e) => {
                                const v = e.target.value;
                                setModels((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, outputPriceYuan: v } : row,
                                  ),
                                );
                              }}
                            />
                          </Space.Compact>
                        </Tooltip>
                      )}
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() =>
                          setModels((prev) => prev.filter((_, i) => i !== idx))
                        }
                      />
                    </Space>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Footer */}
        <div className="pm-mi-footer">
          <Space size={10} wrap>
            <Button
              icon={<ThunderboltOutlined />}
              disabled={!canProbeOrPull}
              loading={probing}
              onClick={() => void handleProbeAll()}
            >
              {t('admin.models.testAllBtn')}
            </Button>
            {probeSummary && (
              <Tag color="success">
                {t('admin.models.probeOk', {
                  ms: probeSummary.ms,
                  count: probeSummary.count,
                })}
              </Tag>
            )}
          </Space>

          <Space size={12}>
            <Button type="text" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              type="primary"
              loading={saving}
              style={{ minWidth: 84, borderRadius: 10 }}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </Space>
        </div>
      </Modal>

      {/* Searchable Live Upstream Model Picker Modal */}
      <Modal
        open={pullModalOpen}
        width={560}
        centered
        maskClosable={false}
        title={t('admin.models.pullModalTitle')}
        onCancel={() => setPullModalOpen(false)}
        footer={
          <Flex align="center" justify="space-between">
            <Space size={8}>
              <Button
                size="small"
                disabled={selectableFilteredIds.length === 0}
                onClick={() =>
                  setSelectedPullIds((prev) =>
                    Array.from(new Set([...prev, ...selectableFilteredIds])),
                  )
                }
              >
                {t('admin.models.pullSelectAll')}
              </Button>
              <Button size="small" onClick={() => setSelectedPullIds([])}>
                {t('admin.models.pullClearSelect')}
              </Button>
            </Space>
            <Space size={10}>
              <Button onClick={() => setPullModalOpen(false)}>{t('common.cancel')}</Button>
              <Button
                type="primary"
                disabled={selectedPullIds.length === 0}
                onClick={handleConfirmPullSelection}
              >
                {t('admin.models.pullAddSelected', { count: selectedPullIds.length })}
              </Button>
            </Space>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginBottom: 10 }}>
          {t('admin.models.pullSuccessHint', { ms: pullLatencyMs, count: discovered.length })}
        </Typography.Text>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          value={pullSearch}
          onChange={(e) => setPullSearch(e.target.value)}
          placeholder={t('admin.models.pullSearchPlaceholder')}
        />

        {filteredDiscovered.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={t('admin.models.pullEmpty')}
            style={{ marginBlock: 28 }}
          />
        ) : (
          <div className="pm-mi-pull-list">
            {filteredDiscovered.map((item) => {
              const alreadyAdded = existingCodeSet.has(item.id);
              const checked = alreadyAdded || selectedPullIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  className={`pm-mi-pull-item${checked && !alreadyAdded ? ' is-selected' : ''}`}
                  onClick={() => {
                    if (alreadyAdded) return;
                    setSelectedPullIds((prev) =>
                      prev.includes(item.id)
                        ? prev.filter((k) => k !== item.id)
                        : [...prev, item.id],
                    );
                  }}
                >
                  <Space size={10} style={{ minWidth: 0 }}>
                    <Checkbox checked={checked} disabled={alreadyAdded} />
                    <Typography.Text code ellipsis={{ tooltip: item.id }} style={{ maxWidth: 260 }}>
                      {item.id}
                    </Typography.Text>
                  </Space>
                  <Space size={4}>
                    {alreadyAdded ? (
                      <Tag color="success">{t('admin.models.addedBadge')}</Tag>
                    ) : (
                      item.capabilities.slice(0, 2).map((cap) => (
                        <Tag key={cap} style={{ marginInlineEnd: 0 }}>
                          {t(`admin.models.cap_${cap}`)}
                        </Tag>
                      ))
                    )}
                  </Space>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </>
  );
}
