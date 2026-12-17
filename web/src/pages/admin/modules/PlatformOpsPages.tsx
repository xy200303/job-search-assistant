import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CrownOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  GiftOutlined,
  LockOutlined,
  LoginOutlined,
  PlusOutlined,
  StopOutlined,
  UndoOutlined,
  UnorderedListOutlined,
  WechatOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Card,
  Col,
  Divider,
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
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { type AdminAuthSettingsDTO, hubApi } from '@/api/hubApi';
import { EnterpriseFormDrawer } from '@/components/admin/EnterpriseFormDrawer';
import { EnterpriseTable } from '@/components/admin/EnterpriseTable';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { useAuthStore } from '@/stores/useAuthStore';
import {
  type DictCategory,
  type DictDataItem,
  L,
  type PlatformTenantRow,
  type SysConfigRow,
} from '@/types/domain';

/* ==========================================================================
   1. SaaS Tenants Management (/admin/tenants — Super Admin & SaaS Mode Only)
   ========================================================================== */

interface TenantFormValues {
  code: string;
  name: string;
  plan: string;
  dailyAutoCapYuan: string;
}

interface GrantFormValues {
  changeKind: 'topup' | 'grant';
  amount: string;
  remark: string;
}

export function PlatformTenantsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const setAdminScope = useAuthStore((s) => s.setAdminScope);

  const [tenants, setTenants] = useState<PlatformTenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<PlatformTenantRow | null>(null);
  const [grantTarget, setGrantTarget] = useState<PlatformTenantRow | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<PlatformTenantRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlatformTenantRow | null>(null);

  const planLabels: Record<string, string> = useMemo(
    () => ({
      enterprise: t('admin.platform.planEnterprise'),
      standard: t('admin.platform.planStandard'),
    }),
    [t],
  );

  const loadTenants = useCallback(async () => {
    if (!accessToken) {
      setTenants([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await hubApi.listTenants(accessToken);
      setTenants(
        (res.list ?? []).map((tRow) => ({
          id: tRow.id,
          code: tRow.code,
          name: { zh: tRow.name, en: tRow.name },
          plan: tRow.plan_code,
          balanceYuan: Number(tRow.balance).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
          dailyAutoCapYuan: tRow.daily_auto_cap,
          status: tRow.status,
          createdAt: tRow.created_at.slice(0, 10),
        })),
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, t]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  return (
    <>
      <EnterpriseTable<PlatformTenantRow>
        rowKey="id"
        data={tenants}
        loading={loading}
        error={loadError}
        onRefresh={loadTenants}
        exportFileName="saas_tenants"
        filterFields={[
          { name: 'keyword', label: t('admin.platform.tenantName'), width: 200 },
          {
            name: 'plan',
            label: t('admin.platform.plan'),
            type: 'select',
            width: 155,
            options: [
              { value: 'enterprise', label: t('admin.platform.planEnterprise') },
              { value: 'standard', label: t('admin.platform.planStandard') },
            ],
          },
          {
            name: 'status',
            label: t('common.status'),
            type: 'select',
            options: [
              { value: 'active', label: t('common.enabled') },
              { value: 'suspended', label: t('common.disabled') },
            ],
          },
        ]}
        matchFilter={(row, filters) => {
          const kw = (filters.keyword ?? '').toLowerCase();
          if (kw && !row.code.toLowerCase().includes(kw) && !L(locale, row.name).toLowerCase().includes(kw)) {
            return false;
          }
          if (filters.plan && row.plan !== filters.plan) return false;
          if (filters.status && row.status !== filters.status) return false;
          return true;
        }}
        primaryAction={{
          label: t('admin.platform.addTenant'),
          icon: <PlusOutlined />,
          onClick: () => {
            setEditingRow(null);
            setFormOpen(true);
          },
        }}
        batchActions={[
          {
            key: 'enable',
            label: t('common.batchEnable'),
            icon: <CheckCircleOutlined />,
            onClick: (keys, _, clear) => {
              if (accessToken && !accessToken.startsWith('demo-jwt-')) {
                for (const id of keys) {
                  if (!id.startsWith('ten_')) {
                    void hubApi.updateTenantStatus(accessToken, id, 'active').catch(() => undefined);
                  }
                }
              }
              setTenants((prev) =>
                prev.map((item) => (keys.includes(item.id) ? { ...item, status: 'active' } : item)),
              );
              clear();
              void message.success(t('common.actionSuccess'));
            },
          },
          {
            key: 'disable',
            label: t('common.batchDisable'),
            icon: <StopOutlined />,
            onClick: (keys, _, clear) => {
              if (accessToken && !accessToken.startsWith('demo-jwt-')) {
                for (const id of keys) {
                  if (!id.startsWith('ten_')) {
                    void hubApi.updateTenantStatus(accessToken, id, 'suspended').catch(() => undefined);
                  }
                }
              }
              setTenants((prev) =>
                prev.map((item) => (keys.includes(item.id) ? { ...item, status: 'suspended' } : item)),
              );
              clear();
              void message.success(t('common.actionSuccess'));
            },
          },
        ]}
        onBatchDelete={(keys) => {
          setTenants((prev) => prev.filter((item) => !keys.includes(item.id)));
          void message.success(t('common.actionSuccess'));
        }}
        columns={[
          {
            title: t('admin.platform.tenantCode'),
            dataIndex: 'code',
            width: 165,
            render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
          },
          {
            title: t('admin.platform.tenantName'),
            key: 'name',
            minWidth: 210,
            render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
          },
          {
            title: t('admin.platform.plan'),
            dataIndex: 'plan',
            width: 130,
            render: (v: string) => (
              <Tag color={v === 'enterprise' ? 'blue' : 'default'}>{planLabels[v] ?? v}</Tag>
            ),
          },
          {
            title: t('workspace.pointsBalance'),
            dataIndex: 'balanceYuan',
            width: 165,
            align: 'right',
            render: (v: string) => <strong className="tabular-nums">¥{v}</strong>,
          },
          {
            title: t('admin.platform.dailyAutoCap'),
            dataIndex: 'dailyAutoCapYuan',
            width: 180,
            align: 'right',
            render: (v: string) => <span className="tabular-nums">¥{v}</span>,
          },
          {
            title: t('common.status'),
            key: 'status',
            width: 105,
            render: (_, r) => (
              <Badge
                status={r.status === 'active' ? 'success' : 'error'}
                text={r.status === 'active' ? t('common.enabled') : t('common.disabled')}
              />
            ),
          },
          { title: t('common.createdAt'), dataIndex: 'createdAt', width: 125 },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 255,
            render: (_, r) => (
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  icon={<LoginOutlined />}
                  onClick={() => {
                    setAdminScope('tenant', r.id);
                    void message.info(t('admin.scope.switchedTenant', { name: L(locale, r.name) }));
                    void navigate('/admin/dashboard');
                  }}
                >
                  {t('admin.scope.enterTenantBtn')}
                </Button>
                <Button size="small" type="link" icon={<GiftOutlined />} onClick={() => setGrantTarget(r)}>
                  {t('admin.platform.topupGrant')}
                </Button>
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      {
                        key: 'edit',
                        icon: <EditOutlined />,
                        label: t('common.edit'),
                        onClick: () => {
                          setEditingRow(r);
                          setFormOpen(true);
                        },
                      },
                      {
                        key: 'toggle',
                        icon: r.status === 'active' ? <StopOutlined /> : <CheckCircleOutlined />,
                        label:
                          r.status === 'active'
                            ? t('admin.platform.suspendTenant')
                            : t('admin.platform.activateTenant'),
                        onClick: () => {
                          if (r.status === 'active') {
                            setSuspendTarget(r);
                          } else {
                            if (accessToken && !accessToken.startsWith('demo-jwt-')) {
                              void hubApi.updateTenantStatus(accessToken, r.id, 'active').catch(() => undefined);
                            }
                            setTenants((prev) =>
                              prev.map((it) => (it.id === r.id ? { ...it, status: 'active' } : it)),
                            );
                            void message.success(t('common.actionSuccess'));
                          }
                        },
                      },
                      { type: 'divider' },
                      {
                        key: 'delete',
                        danger: true,
                        icon: <DeleteOutlined />,
                        label: t('common.delete'),
                        onClick: () => setDeleteTarget(r),
                      },
                    ],
                  }}
                >
                  <Button size="small" type="link">
                    {t('common.more')} <DownOutlined style={{ fontSize: 10 }} />
                  </Button>
                </Dropdown>
              </Space>
            ),
          },
        ]}
      />

      <EnterpriseFormDrawer<TenantFormValues>
        open={formOpen}
        title={editingRow ? t('admin.platform.editTenant') : t('admin.platform.addTenant')}
        initialValues={
          editingRow
            ? {
                code: editingRow.code,
                name: L(locale, editingRow.name),
                plan: editingRow.plan,
                dailyAutoCapYuan: editingRow.dailyAutoCapYuan,
              }
            : { plan: 'enterprise', dailyAutoCapYuan: '80.00' }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={(vals) => {
          if (editingRow) {
            setTenants((prev) =>
              prev.map((it) =>
                it.id === editingRow.id
                  ? {
                      ...it,
                      name: { zh: vals.name, en: vals.name },
                      plan: vals.plan,
                      dailyAutoCapYuan: vals.dailyAutoCapYuan,
                    }
                  : it,
              ),
            );
          } else {
            const cleanCap = vals.dailyAutoCapYuan.replace(/,/g, '').trim();
            if (accessToken && !accessToken.startsWith('demo-jwt-')) {
              void hubApi
                .createTenant(accessToken, {
                  code: vals.code,
                  name: vals.name,
                  plan_code: vals.plan,
                  daily_auto_cap: cleanCap,
                })
                .then((res) => {
                  setTenants((prev) => [
                    {
                      id: res.id,
                      code: vals.code,
                      name: { zh: vals.name, en: vals.name },
                      plan: vals.plan,
                      balanceYuan: '0.00',
                      dailyAutoCapYuan: cleanCap,
                      status: 'active',
                      createdAt: new Date().toISOString().slice(0, 10),
                    },
                    ...prev,
                  ]);
                })
                .catch(() => undefined);
            } else {
              setTenants((prev) => [
                {
                  id: `ten_${Date.now()}`,
                  code: vals.code,
                  name: { zh: vals.name, en: vals.name },
                  plan: vals.plan,
                  balanceYuan: '1,000.00',
                  dailyAutoCapYuan: vals.dailyAutoCapYuan,
                  status: 'active',
                  createdAt: new Date().toISOString().slice(0, 10),
                },
                ...prev,
              ]);
            }
          }
          void message.success(t('common.savedSuccess'));
        }}
      >
        <Form.Item name="code" label={t('admin.platform.tenantCode')} rules={[{ required: true }]}>
          <Input spellCheck={false} disabled={Boolean(editingRow)} placeholder="wuhan-chengtou" />
        </Form.Item>
        <Form.Item name="name" label={t('admin.platform.tenantName')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="plan" label={t('admin.platform.plan')} rules={[{ required: true }]}>
          <Select
            options={[
              { value: 'enterprise', label: t('admin.platform.planEnterprise') },
              { value: 'standard', label: t('admin.platform.planStandard') },
            ]}
          />
        </Form.Item>
        <Form.Item name="dailyAutoCapYuan" label={t('admin.platform.dailyAutoCap')} rules={[{ required: true }]}>
          <Input prefix="¥" placeholder="80.00" />
        </Form.Item>
      </EnterpriseFormDrawer>

      <EnterpriseFormDrawer<GrantFormValues>
        open={Boolean(grantTarget)}
        title={grantTarget ? `${t('admin.platform.topupGrant')} · ${L(locale, grantTarget.name)}` : ''}
        initialValues={{ changeKind: 'topup', amount: '5,000.00' }}
        onClose={() => setGrantTarget(null)}
        onSubmit={(vals) => {
          if (!grantTarget) return;
          const cleanAmt = vals.amount.replace(/,/g, '').trim();
          const addNum = Number(cleanAmt) || 0;
          if (accessToken && !accessToken.startsWith('demo-jwt-')) {
            void hubApi
              .grantTenantWallet(accessToken, {
                tenant_id: grantTarget.id,
                change_type: vals.changeKind,
                amount: cleanAmt,
                remark: vals.remark,
              })
              .then(() => loadTenants())
              .catch(() => undefined);
          }
          setTenants((prev) =>
            prev.map((it) => {
              if (it.id !== grantTarget.id) return it;
              const cur = Number(it.balanceYuan.replace(/,/g, '')) || 0;
              const nextFormatted = (cur + addNum).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
              return { ...it, balanceYuan: nextFormatted };
            }),
          );
          void message.success(t('common.actionSuccess'));
        }}
      >
        <Form.Item name="changeKind" label={t('admin.platform.grantTypeLabel')}>
          <Radio.Group
            options={[
              { value: 'topup', label: t('admin.platform.grantTopupOption') },
              { value: 'grant', label: t('admin.platform.grantGiftOption') },
            ]}
          />
        </Form.Item>
        <Form.Item name="amount" label={t('admin.platform.grantAmountLabel')} rules={[{ required: true }]}>
          <Input prefix="¥" placeholder="5,000.00" />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input.TextArea rows={2} />
        </Form.Item>
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(suspendTarget)}
        title={t('admin.platform.suspendTenant')}
        description={t('admin.platform.suspendWarn')}
        confirmText={t('admin.platform.suspendTenant')}
        onCancel={() => setSuspendTarget(null)}
        onConfirm={() => {
          if (!suspendTarget) return;
          if (accessToken && !accessToken.startsWith('demo-jwt-')) {
            void hubApi.updateTenantStatus(accessToken, suspendTarget.id, 'suspended').catch(() => undefined);
          }
          setTenants((prev) =>
            prev.map((item) => (item.id === suspendTarget.id ? { ...item, status: 'suspended' } : item)),
          );
          setSuspendTarget(null);
          void message.success(t('common.actionSuccess'));
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          setTenants((prev) => prev.filter((item) => item.id !== deleteTarget.id));
          setDeleteTarget(null);
          void message.success(t('common.actionSuccess'));
        }}
      />
    </>
  );
}

/* ==========================================================================
   2. Unified System Parameters Config (/admin/system/configs)
      Supports Platform Global Baseline + Per-Tenant Copy-on-Write Override
   ========================================================================== */

interface ConfigFormValues {
  name: string;
  key: string;
  group: SysConfigRow['group'];
  type: SysConfigRow['type'];
  value: string;
  allowOverride: boolean;
  desc: string;
}

function AuthPolicyConfigCard({
  accessToken,
  scope,
  tenantId,
  isSuperAdmin,
  multiTenant,
  onSaved,
}: {
  accessToken: string | null;
  scope: 'platform' | 'tenant';
  tenantId: string;
  isSuperAdmin: boolean;
  multiTenant: boolean;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const refreshPublicAuthConfig = useAuthStore((s) => s.refreshPublicAuthConfig);
  const [form] = Form.useForm<{
    register_enabled: boolean;
    allow_create_tenant: boolean;
    sms_login_enabled: boolean;
    wechat_login_enabled: boolean;
  }>();
  const [saving, setSaving] = useState(false);
  const [meta, setMeta] = useState<AdminAuthSettingsDTO | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    void hubApi
      .getAdminAuthSettings(accessToken, scope, tenantId)
      .then((res) => {
        setMeta(res);
        form.setFieldsValue({
          register_enabled: res.register_enabled,
          allow_create_tenant: res.allow_create_tenant,
          sms_login_enabled: res.sms_login_enabled,
          wechat_login_enabled: res.wechat_login_enabled,
        });
      })
      .catch(() => undefined);
  }, [accessToken, form, scope, tenantId]);

  const handleSave = async () => {
    if (!accessToken) return;
    const vals = await form.validateFields();
    setSaving(true);
    try {
      const updated = await hubApi.updateAdminAuthSettings(
        accessToken,
        {
          register_enabled: vals.register_enabled,
          allow_create_tenant: isSuperAdmin && multiTenant ? vals.allow_create_tenant : undefined,
          sms_login_enabled: vals.sms_login_enabled,
          wechat_login_enabled: vals.wechat_login_enabled,
        },
        scope === 'tenant' ? tenantId : undefined,
      );
      setMeta(updated);
      await refreshPublicAuthConfig();
      onSaved();
      void message.success(t('common.savedSuccess'));
    } catch (err) {
      void message.error(err instanceof Error ? err.message : t('err.internal'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      size="small"
      style={{ marginBottom: 14 }}
      title={
        <Space size={8} wrap>
          <WechatOutlined style={{ color: 'var(--ant-color-success)' }} />
          <span>{t('auth.adminPolicyTitle')}</span>
          {meta?.wechat_configured ? (
            <Tag color="success">
              {t('auth.envWechatReady', { appId: meta.wechat_app_id_masked })}
            </Tag>
          ) : (
            <Tag color="default">{t('auth.envWechatMissing')}</Tag>
          )}
          {meta?.wechat_app_configured ? (
            <Tag color="success">
              {t('auth.envWechatAppReady', { appId: meta.wechat_app_app_id_masked })}
            </Tag>
          ) : (
            <Tag color="default">{t('auth.envWechatAppMissing')}</Tag>
          )}
          {meta?.sms_env_configured ? (
            <Tag color="processing">{t('auth.envSmsReady')}</Tag>
          ) : (
            <Tag color="default">{t('auth.envSmsMissing')}</Tag>
          )}
        </Space>
      }
      extra={
        <Button type="primary" size="small" loading={saving} onClick={() => void handleSave()}>
          {t('auth.saveAuthPolicyBtn')}
        </Button>
      }
    >
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 12 }}>
        {t('auth.adminPolicyDesc')}
      </Typography.Paragraph>

      <Form form={form} layout="vertical">
        <Row gutter={[16, 4]}>
          <Col xs={24} sm={12} md={6}>
            <Form.Item name="register_enabled" label={t('auth.cfgRegisterEnabled')} valuePropName="checked" style={{ marginBottom: 4 }}>
              <Switch />
            </Form.Item>
          </Col>
          {isSuperAdmin && multiTenant && (
            <Col xs={24} sm={12} md={6}>
              <Form.Item name="allow_create_tenant" label={t('auth.cfgAllowCreateTenant')} valuePropName="checked" style={{ marginBottom: 4 }}>
                <Switch />
              </Form.Item>
            </Col>
          )}
          <Col xs={24} sm={12} md={6}>
            <Form.Item name="wechat_login_enabled" label={t('auth.cfgWechatEnabled')} valuePropName="checked" style={{ marginBottom: 4 }}>
              <Switch />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Form.Item name="sms_login_enabled" label={t('auth.cfgSmsEnabled')} valuePropName="checked" style={{ marginBottom: 4 }}>
              <Switch />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Card>
  );
}

export function SysConfigsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const multiTenant = useAuthStore((s) => s.multiTenant);
  const adminScope = useAuthStore((s) => s.adminScope);
  const tenantId = useAuthStore((s) => s.tenantId);
  const setAdminScope = useAuthStore((s) => s.setAdminScope);
  const refreshPublicAuthConfig = useAuthStore((s) => s.refreshPublicAuthConfig);
  const [searchParams, setSearchParams] = useSearchParams();

  // In standalone (!multiTenant), super_admin directly manages the instance baseline without a two-tier split
  const effectiveScope = isSuperAdmin && (!multiTenant || adminScope === 'platform') ? 'platform' : 'tenant';
  const activeGroup = searchParams.get('group') ?? 'all';

  const [rows, setRows] = useState<SysConfigRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<SysConfigRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SysConfigRow | null>(null);

  const loadConfigList = useCallback(async () => {
    if (!accessToken) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await hubApi.listSysConfigs(accessToken, effectiveScope, tenantId);
      setRows(
        list.map((c) => {
          const overrides: Record<string, string> = {};
          if (c.override_val) {
            overrides[tenantId] = c.override_val;
          }
          return {
            id: `cfg_${c.key}`,
            name: { zh: c.description || c.key, en: c.key },
            key: c.key,
            group: c.config_group,
            type: c.value_type,
            defaultValue: c.default_val,
            allowOverride: c.allow_override,
            tenantOverrides: overrides,
            isBuiltin: true,
            desc: { zh: c.description || c.key, en: c.description || c.key },
            updatedAt: '--',
          };
        }),
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, effectiveScope, t, tenantId]);

  useEffect(() => {
    void loadConfigList();
  }, [loadConfigList]);

  const groupLabelMap: Record<SysConfigRow['group'], string> = {
    infra: t('admin.platform.groupInfra'),
    event: t('admin.platform.groupEvent'),
    security: t('admin.platform.groupSecurity'),
    client: t('admin.platform.groupClient'),
    billing: t('admin.platform.groupBilling'),
  };

  const groupFilteredRows = useMemo(
    () => (activeGroup === 'all' ? rows : rows.filter((r) => r.group === activeGroup)),
    [activeGroup, rows],
  );

  const resetTenantOverride = (row: SysConfigRow) => {
    if (accessToken && !accessToken.startsWith('demo-jwt-')) {
      void hubApi
        .upsertSysConfigOverride(accessToken, row.key, { value: '', reset: true }, tenantId)
        .catch(() => undefined);
    }
    setRows((prev) =>
      prev.map((it) => {
        if (it.id !== row.id) return it;
        const nextMap = { ...it.tenantOverrides };
        delete nextMap[tenantId];
        return {
          ...it,
          tenantOverrides: nextMap,
          updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        };
      }),
    );
    void message.success(t('admin.platform.resetDefaultSuccess'));
  };

  return (
    <>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 14 }}
        title={
          effectiveScope === 'platform'
            ? t('admin.platform.platformConfigBanner')
            : t('admin.platform.tenantConfigBanner')
        }
        action={
          isSuperAdmin && effectiveScope === 'tenant' ? (
            <Button
              size="small"
              icon={<CrownOutlined />}
              onClick={() => setAdminScope('platform')}
            >
              {t('admin.scope.backToPlatformBtn')}
            </Button>
          ) : undefined
        }
      />

      {(activeGroup === 'all' || activeGroup === 'security') && (
        <AuthPolicyConfigCard
          accessToken={accessToken}
          scope={effectiveScope}
          tenantId={tenantId}
          isSuperAdmin={isSuperAdmin}
          multiTenant={multiTenant}
          onSaved={loadConfigList}
        />
      )}

      <div className="pm-filter-card" style={{ paddingBlock: '6px 0', marginBottom: 14 }}>
        <Tabs
          activeKey={activeGroup}
          tabBarStyle={{ marginBottom: 0, borderBottom: 'none' }}
          onChange={(nextGroup) => {
            const next = new URLSearchParams(searchParams);
            if (nextGroup === 'all') next.delete('group');
            else next.set('group', nextGroup);
            next.set('page', '1');
            setSearchParams(next);
          }}
          items={[
            { key: 'all', label: t('common.all') },
            { key: 'infra', label: groupLabelMap.infra },
            { key: 'event', label: groupLabelMap.event },
            { key: 'security', label: groupLabelMap.security },
            { key: 'client', label: groupLabelMap.client },
            { key: 'billing', label: groupLabelMap.billing },
          ]}
        />
      </div>

      <EnterpriseTable<SysConfigRow>
        rowKey="id"
        data={groupFilteredRows}
        loading={loading}
        error={loadError}
        onRefresh={loadConfigList}
        exportFileName="sys_configs"
        getCheckboxProps={(record) => ({
          disabled: effectiveScope === 'tenant' || Boolean(record.isBuiltin),
        })}
        filterFields={[
          { name: 'name', label: t('admin.platform.configName'), width: 185 },
          { name: 'key', label: t('admin.platform.configKey'), width: 210 },
          ...(effectiveScope === 'tenant'
            ? [
                {
                  name: 'source',
                  label: t('admin.platform.sourceLabel'),
                  type: 'select' as const,
                  width: 160,
                  options: [
                    { value: 'overridden', label: t('admin.platform.sourceOverridden') },
                    { value: 'inherited', label: t('admin.platform.sourceInherited') },
                    { value: 'locked', label: t('admin.platform.sourceLocked') },
                  ],
                },
              ]
            : []),
        ]}
        matchFilter={(row, filters) => {
          const n = (filters.name ?? '').toLowerCase();
          const k = (filters.key ?? '').toLowerCase();
          if (n && !L(locale, row.name).toLowerCase().includes(n)) return false;
          if (k && !row.key.toLowerCase().includes(k)) return false;
          if (effectiveScope === 'tenant' && filters.source) {
            const hasOverride = row.tenantOverrides[tenantId] !== undefined;
            if (filters.source === 'locked' && row.allowOverride) return false;
            if (filters.source === 'overridden' && (!row.allowOverride || !hasOverride)) return false;
            if (filters.source === 'inherited' && (!row.allowOverride || hasOverride)) return false;
          }
          return true;
        }}
        primaryAction={
          effectiveScope === 'platform'
            ? {
                label: t('admin.platform.addConfig'),
                icon: <PlusOutlined />,
                onClick: () => {
                  setEditingRow(null);
                  setFormOpen(true);
                },
              }
            : undefined
        }
        onBatchDelete={
          effectiveScope === 'platform'
            ? (keys) => {
                setRows((prev) => prev.filter((it) => it.isBuiltin || !keys.includes(it.id)));
                void message.success(t('common.actionSuccess'));
              }
            : undefined
        }
        columns={[
          {
            title: t('admin.platform.configName'),
            key: 'name',
            minWidth: 185,
            render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
          },
          {
            title: t('admin.platform.configKey'),
            dataIndex: 'key',
            minWidth: 220,
            render: (v: string) => <Typography.Text code copyable>{v}</Typography.Text>,
          },
          {
            title: t('admin.platform.configGroup'),
            dataIndex: 'group',
            width: 130,
            render: (g: SysConfigRow['group']) => <Tag>{groupLabelMap[g]}</Tag>,
          },
          ...(effectiveScope === 'platform'
            ? [
                {
                  title: t('admin.platform.defaultVal'),
                  dataIndex: 'defaultValue',
                  width: 150,
                  render: (v: string) => <Tag color="processing">{v}</Tag>,
                },
                {
                  title: t('admin.platform.overridePolicy'),
                  key: 'policy',
                  width: 165,
                  render: (_: unknown, r: SysConfigRow) => (
                    <Switch
                      size="small"
                      checked={r.allowOverride}
                      checkedChildren={t('admin.platform.allowOverride')}
                      unCheckedChildren={t('admin.platform.lockPlatform')}
                      onChange={(checked) => {
                        if (accessToken) {
                          void hubApi
                            .upsertPlatformSysConfig(accessToken, r.key, { allow_override: checked })
                            .catch(() => undefined);
                        }
                        setRows((prev) =>
                          prev.map((it) => (it.id === r.id ? { ...it, allowOverride: checked } : it)),
                        );
                        void message.success(t('common.savedSuccess'));
                      }}
                    />
                  ),
                },
              ]
            : [
                {
                  title: t('admin.platform.configVal'),
                  key: 'effectiveVal',
                  width: 215,
                  render: (_: unknown, r: SysConfigRow) => {
                    const ov = r.allowOverride ? r.tenantOverrides[tenantId] : undefined;
                    const effective = ov ?? r.defaultValue;
                    return (
                      <Space size={6} wrap>
                        <Tag color={ov !== undefined ? 'blue' : 'default'}>
                          <strong className="tabular-nums">{effective}</strong>
                        </Tag>
                        {ov !== undefined && (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            ({t('admin.platform.defaultVal')}: {r.defaultValue})
                          </Typography.Text>
                        )}
                      </Space>
                    );
                  },
                },
                {
                  title: t('admin.platform.sourceLabel'),
                  key: 'source',
                  width: 145,
                  render: (_: unknown, r: SysConfigRow) => {
                    if (!r.allowOverride) {
                      return <Tag icon={<LockOutlined />}>{t('admin.platform.sourceLocked')}</Tag>;
                    }
                    if (r.tenantOverrides[tenantId] !== undefined) {
                      return <Tag color="processing">{t('admin.platform.sourceOverridden')}</Tag>;
                    }
                    return <Tag color="success">{t('admin.platform.sourceInherited')}</Tag>;
                  },
                },
              ]),
          {
            title: t('common.remark'),
            key: 'desc',
            minWidth: 230,
            ellipsis: { showTitle: false },
            render: (_, r) => {
              const text = L(locale, r.desc);
              return <Tooltip title={text}>{text}</Tooltip>;
            },
          },
          { title: t('common.updatedAt'), dataIndex: 'updatedAt', width: 150 },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 195,
            render: (_, r) => {
              if (effectiveScope === 'platform') {
                return (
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
                      {t('common.edit')}
                    </Button>
                    <Tooltip title={r.isBuiltin ? t('admin.platform.builtinConfigTip') : undefined}>
                      <Button
                        size="small"
                        danger
                        type="link"
                        disabled={Boolean(r.isBuiltin)}
                        onClick={() => setDeleteTarget(r)}
                      >
                        {t('common.delete')}
                      </Button>
                    </Tooltip>
                  </Space>
                );
              }

              const hasOverride = r.allowOverride && r.tenantOverrides[tenantId] !== undefined;
              return (
                <Space size={4}>
                  <Tooltip title={!r.allowOverride ? t('admin.platform.lockedTip') : undefined}>
                    <Button
                      size="small"
                      type="link"
                      disabled={!r.allowOverride}
                      icon={<EditOutlined />}
                      onClick={() => {
                        setEditingRow(r);
                        setFormOpen(true);
                      }}
                    >
                      {t('admin.platform.overrideBtn')}
                    </Button>
                  </Tooltip>
                  {hasOverride && (
                    <Button
                      size="small"
                      type="link"
                      icon={<UndoOutlined />}
                      onClick={() => resetTenantOverride(r)}
                    >
                      {t('admin.platform.resetDefaultBtn')}
                    </Button>
                  )}
                </Space>
              );
            },
          },
        ]}
      />

      <EnterpriseFormDrawer<ConfigFormValues>
        open={formOpen}
        title={
          effectiveScope === 'tenant'
            ? `${t('admin.platform.overrideBtn')} · ${editingRow ? L(locale, editingRow.name) : ''}`
            : editingRow
              ? t('admin.platform.editConfig')
              : t('admin.platform.addConfig')
        }
        initialValues={
          editingRow
            ? {
                name: L(locale, editingRow.name),
                key: editingRow.key,
                group: editingRow.group,
                type: editingRow.type,
                value:
                  effectiveScope === 'tenant'
                    ? (editingRow.tenantOverrides[tenantId] ?? editingRow.defaultValue)
                    : editingRow.defaultValue,
                allowOverride: editingRow.allowOverride,
                desc: L(locale, editingRow.desc),
              }
            : { group: 'event', type: 'string', allowOverride: true }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={(vals) => {
          const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
          if (effectiveScope === 'tenant' && editingRow) {
            if (accessToken && !accessToken.startsWith('demo-jwt-')) {
              void hubApi
                .upsertSysConfigOverride(accessToken, editingRow.key, { value: vals.value }, tenantId)
                .catch(() => undefined);
            }
            setRows((prev) =>
              prev.map((it) =>
                it.id === editingRow.id
                  ? {
                      ...it,
                      tenantOverrides: { ...it.tenantOverrides, [tenantId]: vals.value },
                      updatedAt: nowStr,
                    }
                  : it,
              ),
            );
            void message.success(t('common.savedSuccess'));
            return;
          }

          if (editingRow) {
            if (accessToken) {
              void hubApi
                .upsertPlatformSysConfig(accessToken, editingRow.key, {
                  config_group: vals.group,
                  value: vals.value,
                  allow_override: vals.allowOverride,
                  description: vals.desc || vals.name,
                })
                .then(() => {
                  if (editingRow.key.startsWith('auth.')) {
                    void refreshPublicAuthConfig();
                  }
                })
                .catch(() => undefined);
            }
            setRows((prev) =>
              prev.map((it) =>
                it.id === editingRow.id
                  ? {
                      ...it,
                      name: { zh: vals.name, en: vals.name },
                      group: vals.group,
                      defaultValue: vals.value,
                      allowOverride: vals.allowOverride,
                      desc: { zh: vals.desc || '', en: vals.desc || '' },
                      updatedAt: nowStr,
                    }
                  : it,
              ),
            );
          } else {
            if (accessToken) {
              void hubApi
                .upsertPlatformSysConfig(accessToken, vals.key, {
                  key: vals.key,
                  config_group: vals.group,
                  value: vals.value,
                  value_type: vals.type,
                  allow_override: vals.allowOverride,
                  description: vals.desc || vals.name,
                })
                .catch(() => undefined);
            }
            setRows((prev) => [
              {
                id: `cfg_${Date.now()}`,
                name: { zh: vals.name, en: vals.name },
                key: vals.key,
                group: vals.group,
                type: vals.type,
                defaultValue: vals.value,
                allowOverride: vals.allowOverride,
                tenantOverrides: {},
                isBuiltin: false,
                desc: { zh: vals.desc || '', en: vals.desc || '' },
                updatedAt: nowStr,
              },
              ...prev,
            ]);
          }
          void message.success(t('common.savedSuccess'));
        }}
      >
        {effectiveScope === 'tenant' && editingRow ? (
          <>
            <Form.Item label={t('admin.platform.configKey')}>
              <Input disabled value={editingRow.key} />
            </Form.Item>
            <Form.Item label={t('admin.platform.defaultVal')}>
              <Input disabled value={editingRow.defaultValue} />
            </Form.Item>
            <Form.Item name="value" label={t('admin.platform.overrideVal')} rules={[{ required: true }]}>
              <Input />
            </Form.Item>
          </>
        ) : (
          <>
            <Form.Item name="name" label={t('admin.platform.configName')} rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="key"
              label={t('admin.platform.configKey')}
              rules={[
                { required: true },
                { pattern: /^[a-z][a-z0-9_.]{1,63}$/, message: 'module.param_name' },
              ]}
            >
              <Input spellCheck={false} disabled={Boolean(editingRow)} placeholder="event.max_batch_size" />
            </Form.Item>
            <Form.Item name="group" label={t('admin.platform.configGroup')} rules={[{ required: true }]}>
              <Select
                disabled={Boolean(editingRow?.isBuiltin)}
                options={[
                  { value: 'infra', label: groupLabelMap.infra },
                  { value: 'event', label: groupLabelMap.event },
                  { value: 'security', label: groupLabelMap.security },
                  { value: 'client', label: groupLabelMap.client },
                  { value: 'billing', label: groupLabelMap.billing },
                ]}
              />
            </Form.Item>
            <Form.Item name="type" label={t('common.type')} rules={[{ required: true }]}>
              <Select
                disabled={Boolean(editingRow)}
                options={[
                  { value: 'string', label: 'string' },
                  { value: 'int', label: 'int' },
                  { value: 'decimal', label: 'decimal' },
                  { value: 'bool', label: 'bool' },
                ]}
              />
            </Form.Item>
            <Form.Item name="value" label={t('admin.platform.defaultVal')} rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="allowOverride"
              label={t('admin.platform.overridePolicy')}
              valuePropName="checked"
            >
              <Switch
                checkedChildren={t('admin.platform.allowOverride')}
                unCheckedChildren={t('admin.platform.lockPlatform')}
              />
            </Form.Item>
            <Form.Item name="desc" label={t('common.remark')}>
              <Input.TextArea rows={2} />
            </Form.Item>
          </>
        )}
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          setRows((prev) => prev.filter((it) => it.id !== deleteTarget.id));
          setDeleteTarget(null);
          void message.success(t('common.actionSuccess'));
        }}
      />
    </>
  );
}

/* ==========================================================================
   3. Unified Data Dictionaries (/admin/system/dicts)
      Two-Level Drilldown + Platform Standard Inheritance & Tenant Extension
   ========================================================================== */

interface DictTypeFormValues {
  name: string;
  code: string;
  status: 'active' | 'disabled';
  remark: string;
}

interface DictItemFormValues {
  label: string;
  value: string;
  tagColor: DictDataItem['tagColor'];
  sort: number;
  status: 'active' | 'disabled';
  remark: string;
}

export function SysDictsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const multiTenant = useAuthStore((s) => s.multiTenant);
  const adminScope = useAuthStore((s) => s.adminScope);
  const tenantId = useAuthStore((s) => s.tenantId);
  const [searchParams, setSearchParams] = useSearchParams();

  const accessToken = useAuthStore((s) => s.accessToken);
  const effectiveScope = isSuperAdmin && (!multiTenant || adminScope === 'platform') ? 'platform' : 'tenant';
  const [dicts, setDicts] = useState<DictCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadDicts = useCallback(async () => {
    if (!accessToken) {
      setDicts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const types = await hubApi.listDictTypes(accessToken, tenantId);
      const categories = await Promise.all(
        types.map(async (tp) => {
          const items = await hubApi.listDictItems(accessToken, tp.code, tenantId).catch(() => []);
          return {
            id: `dict_${tp.code}`,
            code: tp.code,
            name: { zh: tp.name, en: tp.name },
            status: tp.status === 'disabled' ? ('disabled' as const) : ('active' as const),
            isBuiltin: true,
            scopeOwner: 'platform' as const,
            remark: { zh: '', en: '' },
            createdAt: '--',
            items: items.map((it) => ({
              id: it.id,
              label: { zh: it.label, en: it.label },
              value: it.value,
              tagColor: (['default', 'processing', 'success', 'warning', 'error'].includes(it.tag_color)
                ? it.tag_color
                : 'processing') as DictDataItem['tagColor'],
              sort: it.sort_order,
              status: 'active' as const,
              scopeOwner: it.is_tenant ? ('tenant' as const) : ('platform' as const),
              tenantId: it.is_tenant ? tenantId : undefined,
              remark: { zh: '', en: '' },
              updatedAt: '--',
            })),
          };
        }),
      );
      setDicts(categories);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadDicts();
  }, [loadDicts]);

  const visibleDicts = useMemo(
    () =>
      dicts.filter((d) =>
        effectiveScope === 'platform'
          ? d.scopeOwner !== 'tenant'
          : d.scopeOwner !== 'tenant' || d.tenantId === tenantId,
      ),
    [dicts, effectiveScope, tenantId],
  );

  const activeDictCode = searchParams.get('dictCode') ?? '';
  const activeDict = useMemo(
    () => visibleDicts.find((d) => d.code === activeDictCode) ?? null,
    [activeDictCode, visibleDicts],
  );

  const visibleItems = useMemo(() => {
    if (!activeDict) return [];
    return activeDict.items.filter((it) =>
      effectiveScope === 'platform'
        ? it.scopeOwner !== 'tenant'
        : it.scopeOwner !== 'tenant' || it.tenantId === tenantId,
    );
  }, [activeDict, effectiveScope, tenantId]);

  // Level 1 modals/drawers
  const [typeDrawerOpen, setTypeDrawerOpen] = useState(false);
  const [editingType, setEditingType] = useState<DictCategory | null>(null);
  const [deletingType, setDeletingType] = useState<DictCategory | null>(null);

  // Level 2 modals/drawers
  const [itemDrawerOpen, setItemDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<DictDataItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<DictDataItem | null>(null);

  const enterDictData = (code: string) => setSearchParams({ dictCode: code });
  const backToDictList = () => setSearchParams({});

  /* ---------------- Level 2: Dictionary Items Configuration ---------------- */
  if (activeDict) {
    return (
      <>
        {effectiveScope === 'tenant' && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 14 }}
            title={t('admin.platform.tenantDictBanner')}
          />
        )}

        <div className="pm-filter-card" style={{ marginBottom: 14 }}>
          <Flex align="center" justify="space-between" wrap gap={12}>
            <Flex align="center" gap={10}>
              <Button icon={<ArrowLeftOutlined />} onClick={backToDictList}>
                {t('admin.platform.backToDictList')}
              </Button>
              <Divider type="vertical" />
              <Typography.Text strong style={{ fontSize: 15 }}>
                {L(locale, activeDict.name)}
              </Typography.Text>
              <Tag color="blue">{activeDict.code}</Tag>
            </Flex>

            <Flex align="center" gap={8}>
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                {t('admin.platform.dictType')}:
              </Typography.Text>
              <Select
                value={activeDict.code}
                style={{ width: 250 }}
                onChange={enterDictData}
                options={visibleDicts.map((d) => ({
                  value: d.code,
                  label: `${L(locale, d.name)} (${d.code})`,
                }))}
              />
            </Flex>
          </Flex>
        </div>

        <EnterpriseTable<DictDataItem>
          rowKey="id"
          urlPrefix="di"
          data={visibleItems}
          loading={loading}
          error={loadError}
          onRefresh={loadDicts}
          exportFileName={`dict_${activeDict.code}_items`}
          footerNote={t('admin.platform.dictCacheTip')}
          getCheckboxProps={(it) => ({
            disabled: effectiveScope === 'tenant' && it.scopeOwner !== 'tenant',
          })}
          filterFields={[
            { name: 'label', label: t('admin.platform.dictLabel'), width: 180 },
            { name: 'value', label: t('admin.platform.dictValue'), width: 180 },
            {
              name: 'status',
              label: t('common.status'),
              type: 'select',
              options: [
                { value: 'active', label: t('common.enabled') },
                { value: 'disabled', label: t('common.disabled') },
              ],
            },
          ]}
          matchFilter={(item, filters) => {
            const lb = (filters.label ?? '').toLowerCase();
            const vl = (filters.value ?? '').toLowerCase();
            if (lb && !L(locale, item.label).toLowerCase().includes(lb)) return false;
            if (vl && !item.value.toLowerCase().includes(vl)) return false;
            if (filters.status && item.status !== filters.status) return false;
            return true;
          }}
          primaryAction={{
            label: t('admin.platform.addDictItem'),
            icon: <PlusOutlined />,
            onClick: () => {
              setEditingItem(null);
              setItemDrawerOpen(true);
            },
          }}
          onBatchDelete={(keys) => {
            setDicts((prev) =>
              prev.map((d) =>
                d.id !== activeDict.id
                  ? d
                  : {
                      ...d,
                      items: d.items.filter(
                        (it) =>
                          (effectiveScope === 'tenant' && it.scopeOwner !== 'tenant') ||
                          !keys.includes(it.id),
                      ),
                    },
              ),
            );
            void message.success(t('common.actionSuccess'));
          }}
          columns={[
            {
              title: t('admin.platform.dictLabel'),
              key: 'label',
              minWidth: 185,
              render: (_, it) => <Tag color={it.tagColor}>{L(locale, it.label)}</Tag>,
            },
            {
              title: t('admin.platform.dictValue'),
              dataIndex: 'value',
              minWidth: 160,
              render: (v: string) => <Typography.Text code copyable>{v}</Typography.Text>,
            },
            {
              title: t('admin.platform.sourceLabel'),
              key: 'scope',
              width: 125,
              render: (_, it) =>
                it.scopeOwner === 'tenant' ? (
                  <Tag color="blue">{t('admin.platform.dictScopeTenant')}</Tag>
                ) : (
                  <Tag color="cyan">{t('admin.platform.dictScopePlatform')}</Tag>
                ),
            },
            {
              title: t('common.sort'),
              dataIndex: 'sort',
              width: 85,
              align: 'right',
              render: (v: number) => <span className="tabular-nums">{v}</span>,
            },
            {
              title: t('common.status'),
              key: 'status',
              width: 100,
              render: (_, it) => {
                const readOnly = effectiveScope === 'tenant' && it.scopeOwner !== 'tenant';
                return (
                  <Switch
                    size="small"
                    disabled={readOnly}
                    checked={it.status === 'active'}
                    onChange={(checked) =>
                      setDicts((prev) =>
                        prev.map((d) =>
                          d.id !== activeDict.id
                            ? d
                            : {
                                ...d,
                                items: d.items.map((row) =>
                                  row.id === it.id
                                    ? { ...row, status: checked ? 'active' : 'disabled' }
                                    : row,
                                ),
                              },
                        ),
                      )
                    }
                  />
                );
              },
            },
            {
              title: t('common.remark'),
              key: 'remark',
              minWidth: 210,
              ellipsis: { showTitle: false },
              render: (_, it) => {
                const txt = L(locale, it.remark);
                return txt ? <Tooltip title={txt}>{txt}</Tooltip> : '--';
              },
            },
            { title: t('common.updatedAt'), dataIndex: 'updatedAt', width: 150 },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 150,
              render: (_, it) => {
                const readOnly = effectiveScope === 'tenant' && it.scopeOwner !== 'tenant';
                return (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="link"
                      disabled={readOnly}
                      icon={<EditOutlined />}
                      onClick={() => {
                        setEditingItem(it);
                        setItemDrawerOpen(true);
                      }}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="small"
                      danger
                      type="link"
                      disabled={readOnly}
                      icon={<DeleteOutlined />}
                      onClick={() => setDeletingItem(it)}
                    >
                      {t('common.delete')}
                    </Button>
                  </Space>
                );
              },
            },
          ]}
        />

        <EnterpriseFormDrawer<DictItemFormValues>
          open={itemDrawerOpen}
          title={editingItem ? t('admin.platform.editDictItem') : t('admin.platform.addDictItem')}
          initialValues={
            editingItem
              ? {
                  label: L(locale, editingItem.label),
                  value: editingItem.value,
                  tagColor: editingItem.tagColor,
                  sort: editingItem.sort,
                  status: editingItem.status,
                  remark: L(locale, editingItem.remark),
                }
              : {
                  tagColor: 'processing',
                  sort: visibleItems.length + 1,
                  status: 'active',
                }
          }
          onClose={() => setItemDrawerOpen(false)}
          onSubmit={(vals) => {
            const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
            setDicts((prev) =>
              prev.map((d) => {
                if (d.id !== activeDict.id) return d;
                if (editingItem) {
                  return {
                    ...d,
                    items: d.items
                      .map((it) =>
                        it.id === editingItem.id
                          ? {
                              ...it,
                              label: { zh: vals.label, en: vals.label },
                              value: vals.value,
                              tagColor: vals.tagColor,
                              sort: vals.sort,
                              status: vals.status,
                              remark: { zh: vals.remark || '', en: vals.remark || '' },
                              updatedAt: nowStr,
                            }
                          : it,
                      )
                      .sort((a, b) => a.sort - b.sort),
                  };
                }
                const nextItem: DictDataItem = {
                  id: `dd_${Date.now()}`,
                  label: { zh: vals.label, en: vals.label },
                  value: vals.value,
                  tagColor: vals.tagColor,
                  sort: vals.sort,
                  status: vals.status,
                  scopeOwner: effectiveScope,
                  tenantId: effectiveScope === 'tenant' ? tenantId : undefined,
                  remark: { zh: vals.remark || '', en: vals.remark || '' },
                  updatedAt: nowStr,
                };
                return {
                  ...d,
                  items: [...d.items, nextItem].sort((a, b) => a.sort - b.sort),
                };
              }),
            );
            void message.success(t('common.savedSuccess'));
          }}
        >
          <Form.Item label={t('admin.platform.dictType')}>
            <Input disabled value={`${L(locale, activeDict.name)} (${activeDict.code})`} />
          </Form.Item>
          <Form.Item name="label" label={t('admin.platform.dictLabel')} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="value" label={t('admin.platform.dictValue')} rules={[{ required: true }]}>
            <Input spellCheck={false} placeholder="municipal_hospital" />
          </Form.Item>
          <Form.Item name="tagColor" label={t('admin.platform.tagStyle')} rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'processing', label: t('admin.platform.tagBlue') },
                { value: 'success', label: t('admin.platform.tagGreen') },
                { value: 'warning', label: t('admin.platform.tagAmber') },
                { value: 'error', label: t('admin.platform.tagRed') },
                { value: 'default', label: t('admin.platform.tagNeutral') },
              ]}
            />
          </Form.Item>
          <Form.Item name="sort" label={t('common.sort')} rules={[{ required: true }]}>
            <InputNumber min={0} max={999} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="status" label={t('common.status')}>
            <Radio.Group
              options={[
                { value: 'active', label: t('common.enabled') },
                { value: 'disabled', label: t('common.disabled') },
              ]}
            />
          </Form.Item>
          <Form.Item name="remark" label={t('common.remark')}>
            <Input.TextArea rows={2} />
          </Form.Item>
        </EnterpriseFormDrawer>

        <ConfirmModal
          open={Boolean(deletingItem)}
          title={t('common.deleteConfirmTitle')}
          description={t('common.deleteConfirmDesc')}
          confirmText={t('common.delete')}
          onCancel={() => setDeletingItem(null)}
          onConfirm={() => {
            if (!deletingItem) return;
            setDicts((prev) =>
              prev.map((d) =>
                d.id !== activeDict.id
                  ? d
                  : { ...d, items: d.items.filter((it) => it.id !== deletingItem.id) },
              ),
            );
            setDeletingItem(null);
            void message.success(t('common.actionSuccess'));
          }}
        />
      </>
    );
  }

  /* ---------------- Level 1: Dictionary Types Master List ---------------- */
  return (
    <>
      {effectiveScope === 'tenant' && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 14 }}
          title={t('admin.platform.tenantDictBanner')}
        />
      )}

      <EnterpriseTable<DictCategory>
        rowKey="id"
        data={visibleDicts}
        loading={loading}
        error={loadError}
        onRefresh={loadDicts}
        exportFileName="dict_types"
        getCheckboxProps={(record) => ({
          disabled:
            Boolean(record.isBuiltin) ||
            (effectiveScope === 'tenant' && record.scopeOwner !== 'tenant'),
        })}
        filterFields={[
          { name: 'name', label: t('admin.platform.dictName'), width: 185 },
          { name: 'code', label: t('admin.platform.dictCode'), width: 195 },
          {
            name: 'status',
            label: t('common.status'),
            type: 'select',
            options: [
              { value: 'active', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabled') },
            ],
          },
        ]}
        matchFilter={(row, filters) => {
          const nm = (filters.name ?? '').toLowerCase();
          const cd = (filters.code ?? '').toLowerCase();
          if (nm && !L(locale, row.name).toLowerCase().includes(nm)) return false;
          if (cd && !row.code.toLowerCase().includes(cd)) return false;
          if (filters.status && row.status !== filters.status) return false;
          return true;
        }}
        primaryAction={{
          label: t('admin.platform.addDictType'),
          icon: <PlusOutlined />,
          onClick: () => {
            setEditingType(null);
            setTypeDrawerOpen(true);
          },
        }}
        onBatchDelete={(keys) => {
          setDicts((prev) =>
            prev.filter(
              (d) =>
                d.isBuiltin ||
                (effectiveScope === 'tenant' && d.scopeOwner !== 'tenant') ||
                !keys.includes(d.id),
            ),
          );
          void message.success(t('common.actionSuccess'));
        }}
        columns={[
          {
            title: t('admin.platform.dictName'),
            key: 'name',
            minWidth: 190,
            render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
          },
          {
            title: t('admin.platform.dictCode'),
            dataIndex: 'code',
            minWidth: 195,
            render: (_, r) => (
              <Button
                type="link"
                style={{ padding: 0, fontFamily: 'var(--ant-font-family-code)' }}
                onClick={() => enterDictData(r.code)}
              >
                {r.code}
              </Button>
            ),
          },
          {
            title: t('admin.platform.sourceLabel'),
            key: 'scope',
            width: 125,
            render: (_, r) =>
              r.scopeOwner === 'tenant' ? (
                <Tag color="blue">{t('admin.platform.dictScopeTenant')}</Tag>
              ) : (
                <Tag color="cyan">{t('admin.platform.dictScopePlatform')}</Tag>
              ),
          },
          {
            title: t('admin.platform.dictItemCount'),
            key: 'count',
            width: 105,
            align: 'right',
            render: (_, r) => {
              const cnt = r.items.filter((it) =>
                effectiveScope === 'platform'
                  ? it.scopeOwner !== 'tenant'
                  : it.scopeOwner !== 'tenant' || it.tenantId === tenantId,
              ).length;
              return (
                <Tag color="processing" className="tabular-nums">
                  {cnt}
                </Tag>
              );
            },
          },
          {
            title: t('common.status'),
            key: 'status',
            width: 100,
            render: (_, r) => {
              const readOnly = effectiveScope === 'tenant' && r.scopeOwner !== 'tenant';
              return (
                <Switch
                  size="small"
                  disabled={readOnly}
                  checked={r.status === 'active'}
                  onChange={(checked) =>
                    setDicts((prev) =>
                      prev.map((d) =>
                        d.id === r.id ? { ...d, status: checked ? 'active' : 'disabled' } : d,
                      ),
                    )
                  }
                />
              );
            },
          },
          {
            title: t('common.remark'),
            key: 'remark',
            minWidth: 220,
            ellipsis: { showTitle: false },
            render: (_, r) => {
              const txt = L(locale, r.remark);
              return txt ? <Tooltip title={txt}>{txt}</Tooltip> : '--';
            },
          },
          { title: t('common.createdAt'), dataIndex: 'createdAt', width: 150 },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 230,
            render: (_, r) => {
              const readOnly = effectiveScope === 'tenant' && r.scopeOwner !== 'tenant';
              return (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    icon={<UnorderedListOutlined />}
                    onClick={() => enterDictData(r.code)}
                  >
                    {t('admin.platform.dictDataBtn')}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    disabled={readOnly}
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingType(r);
                      setTypeDrawerOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    danger
                    type="link"
                    disabled={Boolean(r.isBuiltin) || readOnly}
                    onClick={() => setDeletingType(r)}
                  >
                    {t('common.delete')}
                  </Button>
                </Space>
              );
            },
          },
        ]}
      />

      <EnterpriseFormDrawer<DictTypeFormValues>
        open={typeDrawerOpen}
        title={editingType ? t('admin.platform.editDictType') : t('admin.platform.addDictType')}
        initialValues={
          editingType
            ? {
                name: L(locale, editingType.name),
                code: editingType.code,
                status: editingType.status,
                remark: L(locale, editingType.remark),
              }
            : { status: 'active' }
        }
        onClose={() => setTypeDrawerOpen(false)}
        onSubmit={(vals) => {
          if (editingType) {
            setDicts((prev) =>
              prev.map((d) =>
                d.id === editingType.id
                  ? {
                      ...d,
                      name: { zh: vals.name, en: vals.name },
                      status: vals.status,
                      remark: { zh: vals.remark || '', en: vals.remark || '' },
                    }
                  : d,
              ),
            );
          } else {
            setDicts((prev) => [
              {
                id: `dict_${Date.now()}`,
                code: vals.code,
                name: { zh: vals.name, en: vals.name },
                status: vals.status,
                isBuiltin: false,
                scopeOwner: effectiveScope,
                tenantId: effectiveScope === 'tenant' ? tenantId : undefined,
                remark: { zh: vals.remark || '', en: vals.remark || '' },
                createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                items: [],
              },
              ...prev,
            ]);
          }
          void message.success(t('common.savedSuccess'));
        }}
      >
        <Form.Item name="name" label={t('admin.platform.dictName')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item
          name="code"
          label={t('admin.platform.dictCode')}
          rules={[
            { required: true },
            { pattern: /^[a-z][a-z0-9_]{1,63}$/, message: 'snake_case (e.g. dossier_category)' },
          ]}
        >
          <Input spellCheck={false} disabled={Boolean(editingType)} placeholder="dossier_category" />
        </Form.Item>
        <Form.Item name="status" label={t('common.status')}>
          <Radio.Group
            options={[
              { value: 'active', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabled') },
            ]}
          />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input.TextArea rows={2} />
        </Form.Item>
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(deletingType)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeletingType(null)}
        onConfirm={() => {
          if (!deletingType) return;
          setDicts((prev) => prev.filter((d) => d.id !== deletingType.id));
          setDeletingType(null);
          void message.success(t('common.actionSuccess'));
        }}
      />
    </>
  );
}
