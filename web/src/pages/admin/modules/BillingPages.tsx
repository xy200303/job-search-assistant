import {
  BarChartOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  LockOutlined,
  PlusOutlined,
  StopOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Col,
  Descriptions,
  Drawer,
  Flex,
  Form,
  Input,
  Progress,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { hubApi } from '@/api/hubApi';
import { EnterpriseFormDrawer } from '@/components/admin/EnterpriseFormDrawer';
import { EnterpriseTable } from '@/components/admin/EnterpriseTable';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { useUrlTableState } from '@/hooks/useUrlTableState';
import { useAuthStore } from '@/stores/useAuthStore';
import {
  type BiText,
  L,
  type QuotaPolicyRow,
  type QuotaScopeType,
  type UsageLogRow,
  type WalletLedgerRow,
} from '@/types/domain';

/* ==========================================================================
   1. Enterprise CNY Wallet & 3-Dimension Monthly Quotas (/admin/billing/usage)
      Supports Department (org_unit) / Role (role) / User (user) dimensions
   ========================================================================== */

interface QuotaFormValues {
  scopeType: QuotaScopeType;
  targetKey: string;
  monthlyLimitYuan: string;
}

export function BillingUsagePage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [quotas, setQuotas] = useState<QuotaPolicyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [orgOpts, setOrgOpts] = useState<Array<{ key: string; name: BiText; label: string }>>([]);
  const [roleOpts, setRoleOpts] = useState<Array<{ key: string; name: BiText; label: string }>>([]);
  const [userOpts, setUserOpts] = useState<Array<{ key: string; name: BiText; label: string }>>([]);
  const [walletLive, setWalletLive] = useState<{
    balance: string;
    frozen: string;
    today: string;
    month: string;
  }>({
    balance: '¥0.00',
    frozen: '¥0.00',
    today: '¥0.00',
    month: '¥0.00',
  });
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<QuotaPolicyRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuotaPolicyRow | null>(null);

  const loadBillingUsage = useCallback(async () => {
    if (!accessToken) {
      setQuotas([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [walletRes, quotaRes, orgRes, roleRes, userRes] = await Promise.allSettled([
        hubApi.getWalletSummary(accessToken, tenantId),
        hubApi.listQuotas(accessToken, tenantId),
        hubApi.listOrgUnits(accessToken, tenantId),
        hubApi.listRoles(accessToken, tenantId),
        hubApi.listUsers(accessToken, tenantId),
      ]);

      if (walletRes.status === 'fulfilled') {
        const w = walletRes.value;
        setWalletLive({
          balance: `¥${Number(w.balance).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}`,
          frozen: `¥${w.frozen}`,
          today: `¥${w.today_spend}`,
          month: `¥${w.month_spend}`,
        });
      }

      if (quotaRes.status === 'fulfilled') {
        setQuotas(
          (quotaRes.value.list ?? []).map((q) => ({
            id: q.id,
            scopeType: q.scope_type === 'org' ? 'org_unit' : q.scope_type,
            targetKey: q.scope_id,
            targetName: { zh: q.scope_name, en: q.scope_name },
            monthlyLimitYuan: q.monthly_limit,
            usedYuan: q.used_this_month ?? '0.00',
            enabled: q.enabled,
          })),
        );
      } else {
        setLoadError(quotaRes.reason instanceof Error ? quotaRes.reason.message : t('err.network'));
      }

      if (orgRes.status === 'fulfilled') {
        setOrgOpts(
          orgRes.value.map((o) => ({
            key: o.id,
            name: { zh: o.name, en: o.name },
            label: `${o.name} (${o.code})`,
          })),
        );
      }
      if (roleRes.status === 'fulfilled') {
        setRoleOpts(
          roleRes.value.map((r) => ({
            key: r.id,
            name: { zh: r.name, en: r.name },
            label: `${r.name} (${r.code})`,
          })),
        );
      }
      if (userRes.status === 'fulfilled') {
        setUserOpts(
          (userRes.value.list ?? []).map((u) => ({
            key: u.id,
            name: { zh: `${u.name} (${u.phone})`, en: `${u.name} (${u.phone})` },
            label: `${u.name} (${u.phone})`,
          })),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadBillingUsage();
  }, [loadBillingUsage]);

  const targetCatalog = useMemo(
    (): Record<QuotaScopeType, Array<{ key: string; name: BiText; label: string }>> => ({
      org_unit: orgOpts,
      role: roleOpts,
      user: userOpts,
    }),
    [orgOpts, roleOpts, userOpts],
  );

  const scopeMeta: Record<QuotaScopeType, { label: string; color: string }> = {
    org_unit: { label: t('admin.billing.scopeOrg'), color: 'blue' },
    role: { label: t('admin.billing.scopeRole'), color: 'cyan' },
    user: { label: t('admin.billing.scopeUser'), color: 'purple' },
  };

  const walletStats = [
    {
      key: 'balance',
      label: t('admin.billing.balance'),
      value: walletLive.balance,
      sub: t('admin.billing.balanceSub'),
      icon: <WalletOutlined />,
      color: 'var(--ant-color-primary)',
    },
    {
      key: 'frozen',
      label: t('admin.billing.frozen'),
      value: walletLive.frozen,
      sub: t('admin.billing.frozenSub'),
      icon: <LockOutlined />,
      color: 'var(--ant-color-warning)',
    },
    {
      key: 'month',
      label: t('admin.billing.monthSpend'),
      value: walletLive.month,
      sub: t('admin.billing.monthSub'),
      icon: <BarChartOutlined />,
      color: 'var(--ant-color-info)',
    },
    {
      key: 'today',
      label: t('admin.billing.todaySpend'),
      value: walletLive.today,
      sub: t('admin.billing.todaySub'),
      icon: <ThunderboltOutlined />,
      color: 'var(--ant-color-success)',
    },
  ];

  return (
    <div>
      <Alert type="info" showIcon title={t('admin.billing.twoPhaseNote')} style={{ marginBottom: 14 }} />

      <Row gutter={[16, 16]} style={{ marginBottom: 14 }}>
        {walletStats.map((card) => (
          <Col xs={24} sm={12} lg={6} key={card.key}>
            <div className="pm-stat-card">
              <Flex align="center" gap={12}>
                <div
                  className="pm-stat-icon"
                  aria-hidden="true"
                  style={{
                    color: card.color,
                    background: `color-mix(in srgb, ${card.color} 11%, transparent)`,
                  }}
                >
                  {card.icon}
                </div>
                <Typography.Text type="secondary" style={{ fontSize: 13.5 }}>
                  {card.label}
                </Typography.Text>
              </Flex>
              <div className="pm-stat-value" style={{ margin: '12px 0 4px' }}>
                {card.value}
              </div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {card.sub}
              </Typography.Text>
            </div>
          </Col>
        ))}
      </Row>

      <EnterpriseTable<QuotaPolicyRow>
        rowKey="id"
        data={quotas}
        loading={loading}
        error={loadError}
        onRefresh={loadBillingUsage}
        headerTitle={t('admin.billing.quotaTitle')}
        exportFileName="monthly_budget_policies_cny"
        filterFields={[
          {
            name: 'scopeType',
            label: t('admin.billing.scopeType'),
            type: 'select',
            width: 145,
            options: [
              { value: 'org_unit', label: scopeMeta.org_unit.label },
              { value: 'role', label: scopeMeta.role.label },
              { value: 'user', label: scopeMeta.user.label },
            ],
          },
          { name: 'target', label: t('admin.billing.scopeTarget'), width: 205 },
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
          const tg = (filters.target ?? '').toLowerCase();
          if (tg && !L(locale, row.targetName).toLowerCase().includes(tg)) return false;
          if (filters.scopeType && row.scopeType !== filters.scopeType) return false;
          if (filters.status === 'enabled' && !row.enabled) return false;
          if (filters.status === 'disabled' && row.enabled) return false;
          return true;
        }}
        primaryAction={{
          label: t('admin.billing.addQuota'),
          icon: <PlusOutlined />,
          onClick: () => {
            setEditingRow(null);
            setQuotaOpen(true);
          },
        }}
        batchActions={[
          {
            key: 'enable',
            label: t('common.batchEnable'),
            icon: <CheckCircleOutlined />,
            onClick: (keys, _, clear) => {
              if (!accessToken) return;
              void Promise.all(keys.map((id) => hubApi.toggleQuota(accessToken, id, true, tenantId)))
                .then(async () => {
                  clear();
                  await loadBillingUsage();
                  void message.success(t('common.actionSuccess'));
                })
                .catch((err: unknown) =>
                  message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                );
            },
          },
          {
            key: 'disable',
            label: t('common.batchDisable'),
            icon: <StopOutlined />,
            onClick: (keys, _, clear) => {
              if (!accessToken) return;
              void Promise.all(keys.map((id) => hubApi.toggleQuota(accessToken, id, false, tenantId)))
                .then(async () => {
                  clear();
                  await loadBillingUsage();
                  void message.success(t('common.actionSuccess'));
                })
                .catch((err: unknown) =>
                  message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                );
            },
          },
        ]}
        onBatchDelete={(keys) => {
          if (!accessToken) return;
          void Promise.all(keys.map((id) => hubApi.deleteQuota(accessToken, id, tenantId)))
            .then(async () => {
              await loadBillingUsage();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
        columns={[
          {
            title: t('admin.billing.scopeType'),
            dataIndex: 'scopeType',
            width: 125,
            render: (v: QuotaScopeType) => (
              <Tag color={scopeMeta[v].color}>{scopeMeta[v].label}</Tag>
            ),
          },
          {
            title: t('admin.billing.scopeTarget'),
            key: 'target',
            minWidth: 210,
            render: (_, r) => <Typography.Text strong>{L(locale, r.targetName)}</Typography.Text>,
          },
          {
            title: t('admin.billing.usedThisMonth'),
            dataIndex: 'usedYuan',
            width: 155,
            align: 'right',
            render: (v: string) => <span className="tabular-nums">¥{v}</span>,
          },
          {
            title: t('admin.billing.monthlyLimit'),
            dataIndex: 'monthlyLimitYuan',
            width: 155,
            align: 'right',
            render: (v: string) => <strong className="tabular-nums">¥{v}</strong>,
          },
          {
            title: t('admin.billing.usageProgress'),
            key: 'progress',
            width: 175,
            render: (_, r) => {
              const used = Number(r.usedYuan.replace(/,/g, '')) || 0;
              const cap = Number(r.monthlyLimitYuan.replace(/,/g, '')) || 1;
              const pct = Math.min(100, Math.round((used / cap) * 100));
              return (
                <Progress
                  percent={pct}
                  size="small"
                  status={pct >= 90 ? 'exception' : 'normal'}
                />
              );
            },
          },
          {
            title: t('common.status'),
            key: 'enabled',
            width: 95,
            render: (_, r) => (
              <Switch
                size="small"
                checked={r.enabled}
                onChange={(checked) => {
                  if (!accessToken) return;
                  setQuotas((prev) => prev.map((q) => (q.id === r.id ? { ...q, enabled: checked } : q)));
                  void hubApi
                    .toggleQuota(accessToken, r.id, checked, tenantId)
                    .then(() => message.success(t('common.savedSuccess')))
                    .catch((err: unknown) => {
                      setQuotas((prev) => prev.map((q) => (q.id === r.id ? { ...q, enabled: !checked } : q)));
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
            render: (_, r) => (
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  icon={<EditOutlined />}
                  onClick={() => {
                    setEditingRow(r);
                    setQuotaOpen(true);
                  }}
                >
                  {t('common.edit')}
                </Button>
                <Button
                  size="small"
                  danger
                  type="link"
                  icon={<DeleteOutlined />}
                  onClick={() => setDeleteTarget(r)}
                >
                  {t('common.delete')}
                </Button>
              </Space>
            ),
          },
        ]}
      />

      <EnterpriseFormDrawer<QuotaFormValues>
        open={quotaOpen}
        title={editingRow ? t('admin.billing.editQuota') : t('admin.billing.addQuota')}
        initialValues={
          editingRow
            ? {
                scopeType: editingRow.scopeType,
                targetKey: editingRow.targetKey,
                monthlyLimitYuan: editingRow.monthlyLimitYuan,
              }
            : {
                scopeType: 'org_unit',
                targetKey: orgOpts[0]?.key ?? '',
                monthlyLimitYuan: '1000.00',
              }
        }
        onClose={() => setQuotaOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          const cleanLimit = vals.monthlyLimitYuan.replace(/,/g, '').trim();
          try {
            if (
              editingRow &&
              (editingRow.scopeType !== vals.scopeType || editingRow.targetKey !== vals.targetKey)
            ) {
              await hubApi.deleteQuota(accessToken, editingRow.id, tenantId);
            }
            await hubApi.upsertQuota(
              accessToken,
              {
                scope_type: vals.scopeType === 'org_unit' ? 'org' : vals.scopeType,
                scope_id: vals.targetKey,
                monthly_limit: cleanLimit,
              },
              tenantId,
            );
            await loadBillingUsage();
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
            <Form.Item name="scopeType" label={t('admin.billing.scopeType')} rules={[{ required: true }]}>
              <Radio.Group
                optionType="button"
                buttonStyle="solid"
                onChange={(e) => {
                  const nextScope = e.target.value as QuotaScopeType;
                  const first = targetCatalog[nextScope][0]?.key ?? '';
                  form.setFieldValue('targetKey', first);
                }}
                options={[
                  { value: 'org_unit', label: scopeMeta.org_unit.label },
                  { value: 'role', label: scopeMeta.role.label },
                  { value: 'user', label: scopeMeta.user.label },
                ]}
              />
            </Form.Item>

            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.scopeType !== cur.scopeType}>
              {() => {
                const curScope = (form.getFieldValue('scopeType') as QuotaScopeType | undefined) ?? 'org_unit';
                const opts = targetCatalog[curScope].map((item) => ({
                  value: item.key,
                  label: item.label,
                }));
                return (
                  <Form.Item
                    name="targetKey"
                    label={t('admin.billing.scopeTarget')}
                    rules={[{ required: true }]}
                  >
                    <Select showSearch optionFilterProp="label" options={opts} />
                  </Form.Item>
                );
              }}
            </Form.Item>

            <Form.Item
              name="monthlyLimitYuan"
              label={t('admin.billing.monthlyLimit')}
              rules={[{ required: true }]}
            >
              <Input prefix="¥" placeholder="1,000.00" />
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
          if (!deleteTarget || !accessToken) return;
          const targetId = deleteTarget.id;
          setDeleteTarget(null);
          void hubApi
            .deleteQuota(accessToken, targetId, tenantId)
            .then(async () => {
              await loadBillingUsage();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />
    </div>
  );
}

/* ==========================================================================
   2. CNY Wallet Cash Ledger & Real Model Cost Logs (/admin/billing/ledger)
   ========================================================================== */

function formatSignedYuan(val: string): string {
  if (val.startsWith('-')) return `-¥${val.slice(1)}`;
  if (val.startsWith('+')) return `+¥${val.slice(1)}`;
  return `¥${val}`;
}

export function BillingLedgerPage() {
  const { t } = useTranslation();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const [, setSearchParams] = useSearchParams();
  const { tab, setTab } = useUrlTableState('usage');

  const [ledgerData, setLedgerData] = useState<WalletLedgerRow[]>([]);
  const [usageData, setUsageData] = useState<UsageLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inspectLedger, setInspectLedger] = useState<WalletLedgerRow | null>(null);
  const [inspectUsage, setInspectUsage] = useState<UsageLogRow | null>(null);

  const changeTypeMeta: Record<string, { label: string; color: string }> = {
    topup: { label: t('admin.billing.typeTopup'), color: 'success' },
    grant: { label: t('admin.billing.typeGrant'), color: 'processing' },
    daily_consume: { label: t('admin.billing.typeDailyConsume'), color: 'default' },
  };

  const clientKindLabels: Record<string, string> = {
    web: t('admin.billing.clientWeb'),
    desktop: t('admin.billing.clientDesktop'),
    app: t('admin.billing.clientApp'),
    event: t('admin.billing.clientEvent'),
    scheduler: t('admin.billing.clientScheduler'),
  };

  const loadBillingLedger = useCallback(async () => {
    if (!accessToken) {
      setLedgerData([]);
      setUsageData([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [ledgerRes, usageRes] = await Promise.allSettled([
        hubApi.listWalletLedger(accessToken, tenantId),
        hubApi.listUsageLogs(accessToken, tenantId),
      ]);

      if (ledgerRes.status === 'fulfilled') {
        setLedgerData(
          (ledgerRes.value.list ?? []).map((r) => ({
            id: r.id.slice(0, 12),
            changeType:
              r.change_type === 'topup' || r.change_type === 'grant' ? r.change_type : 'daily_consume',
            amountYuan: r.amount.startsWith('-') ? r.amount : `+${r.amount}`,
            balanceAfterYuan: r.balance_after,
            remark: { zh: r.remark || r.change_type, en: r.remark || r.change_type },
            billDate: r.created_at.slice(0, 10),
            createdAt: r.created_at,
          })),
        );
      } else {
        setLoadError(ledgerRes.reason instanceof Error ? ledgerRes.reason.message : t('err.network'));
      }

      if (usageRes.status === 'fulfilled') {
        const liveRows: UsageLogRow[] = (usageRes.value.list ?? []).map((u) => ({
          id: u.id.slice(0, 12),
          clientKind: u.client_kind,
          providerName: u.model_code,
          modelCode: u.model_code,
          isByok: Number(u.sale_points) === 0,
          isEstimated: false,
          tokenSummary: `${u.prompt_tokens} / ${u.completion_tokens} / ${u.cached_tokens}`,
          costYuan: u.cost_yuan,
          chargedYuan: u.sale_points,
          createdAt: u.created_at,
        }));
        setUsageData(liveRows);
      } else {
        setLoadError(usageRes.reason instanceof Error ? usageRes.reason.message : t('err.network'));
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadBillingLedger();
  }, [loadBillingLedger]);

  return (
    <>
      <Alert
        type="info"
        showIcon
        title={t('admin.billing.settlementRuleNote')}
        style={{ marginBottom: 14 }}
      />

      <div className="pm-filter-card" style={{ paddingBlock: '6px 0', marginBottom: 14 }}>
        <Tabs
          activeKey={tab}
          tabBarStyle={{ marginBottom: 0, borderBottom: 'none' }}
          onChange={setTab}
          items={[
            { key: 'usage', label: t('admin.billing.usageLogTab') },
            { key: 'ledger', label: t('admin.billing.ledgerTab') },
          ]}
        />
      </div>

      {tab === 'ledger' ? (
        <EnterpriseTable<WalletLedgerRow>
          rowKey="id"
          urlPrefix="ldg"
          data={ledgerData}
          loading={loading}
          error={loadError}
          onRefresh={loadBillingLedger}
          exportFileName="wallet_cash_ledger_cny"
          filterFields={[
            {
              name: 'changeType',
              label: t('admin.billing.changeType'),
              type: 'select',
              width: 165,
              options: [
                { value: 'topup', label: t('admin.billing.typeTopup') },
                { value: 'grant', label: t('admin.billing.typeGrant') },
                { value: 'daily_consume', label: t('admin.billing.typeDailyConsume') },
              ],
            },
            { name: 'remark', label: t('common.remark'), width: 200 },
          ]}
          matchFilter={(row, filters) => {
            if (filters.changeType && row.changeType !== filters.changeType) return false;
            const rm = (filters.remark ?? '').toLowerCase();
            if (rm && !L(locale, row.remark).toLowerCase().includes(rm)) return false;
            return true;
          }}
          columns={[
            {
              title: t('admin.billing.logId'),
              dataIndex: 'id',
              width: 140,
              render: (v: string) => <Typography.Text code style={{ whiteSpace: 'nowrap' }}>{v}</Typography.Text>,
            },
            {
              title: t('admin.billing.changeType'),
              dataIndex: 'changeType',
              width: 150,
              render: (v: string) => (
                <Tag color={changeTypeMeta[v]?.color ?? 'default'}>
                  {changeTypeMeta[v]?.label ?? v}
                </Tag>
              ),
            },
            {
              title: t('admin.billing.amountPoints'),
              dataIndex: 'amountYuan',
              width: 165,
              align: 'right',
              render: (v: string) => (
                <strong
                  className="tabular-nums"
                  style={{
                    color: v.startsWith('+') ? 'var(--ant-color-success)' : 'var(--ant-color-text)',
                  }}
                >
                  {formatSignedYuan(v)}
                </strong>
              ),
            },
            {
              title: t('admin.billing.balanceAfter'),
              dataIndex: 'balanceAfterYuan',
              width: 165,
              align: 'right',
              render: (v: string) => <span className="tabular-nums">¥{v}</span>,
            },
            {
              title: t('common.remark'),
              key: 'remark',
              minWidth: 240,
              render: (_, r) => L(locale, r.remark),
            },
            { title: t('common.createdAt'), dataIndex: 'createdAt', width: 170 },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 185,
              render: (_, r) => (
                <Space size={4}>
                  {r.changeType === 'daily_consume' && r.billDate && (
                    <Button
                      size="small"
                      type="link"
                      icon={<UnorderedListOutlined />}
                      onClick={() =>
                        setSearchParams({
                          tab: 'usage',
                          ulg_date: r.billDate ?? '',
                        })
                      }
                    >
                      {t('admin.billing.viewDayUsage')}
                    </Button>
                  )}
                  <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setInspectLedger(r)}>
                    {t('common.detail')}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      ) : (
        <EnterpriseTable<UsageLogRow>
          rowKey="id"
          urlPrefix="ulg"
          data={usageData}
          loading={loading}
          error={loadError}
          onRefresh={loadBillingLedger}
          virtual
          scrollX={1240}
          scrollY={420}
          exportFileName="llm_usage_real_cost_cny"
          filterFields={[
            { name: 'date', label: t('admin.billing.billDate'), placeholder: '2026-12-08', width: 145 },
            { name: 'modelCode', label: t('admin.models.modelCode'), width: 185 },
            {
              name: 'clientKind',
              label: t('admin.billing.clientKind'),
              type: 'select',
              width: 165,
              options: [
                { value: 'web', label: t('admin.billing.clientWeb') },
                { value: 'desktop', label: t('admin.billing.clientDesktop') },
                { value: 'app', label: t('admin.billing.clientApp') },
                { value: 'event', label: t('admin.billing.clientEvent') },
                { value: 'scheduler', label: t('admin.billing.clientScheduler') },
              ],
            },
          ]}
          matchFilter={(row, filters) => {
            const dt = (filters.date ?? '').trim();
            if (dt && !row.createdAt.startsWith(dt)) return false;
            const mc = (filters.modelCode ?? '').toLowerCase();
            if (mc && !row.modelCode.toLowerCase().includes(mc) && !row.providerName.toLowerCase().includes(mc)) {
              return false;
            }
            if (filters.clientKind && row.clientKind !== filters.clientKind) return false;
            return true;
          }}
          columns={[
            {
              title: t('admin.billing.logId'),
              dataIndex: 'id',
              width: 140,
              render: (v: string) => <Typography.Text code style={{ whiteSpace: 'nowrap' }}>{v}</Typography.Text>,
            },
            {
              title: t('admin.billing.clientKind'),
              dataIndex: 'clientKind',
              width: 118,
              render: (v: string) => <Tag>{clientKindLabels[v] ?? v}</Tag>,
            },
            {
              title: t('admin.models.provider'),
              dataIndex: 'providerName',
              width: 175,
              ellipsis: true,
            },
            {
              title: t('admin.models.modelCode'),
              key: 'model',
              minWidth: 225,
              ellipsis: true,
              render: (_, r) => (
                <>
                  <Typography.Text code>{r.modelCode}</Typography.Text>{' '}
                  {r.isEstimated && <Tag color="warning">Est</Tag>}
                </>
              ),
            },
            {
              title: t('admin.billing.tokens'),
              dataIndex: 'tokenSummary',
              width: 155,
              align: 'right',
              render: (v: string) => <span className="tabular-nums">{v}</span>,
            },
            {
              title: t('admin.billing.costYuan'),
              dataIndex: 'costYuan',
              width: 135,
              align: 'right',
              render: (v: string) => <span className="tabular-nums">¥{v}</span>,
            },
            {
              title: t('admin.billing.salePoints'),
              dataIndex: 'chargedYuan',
              width: 140,
              align: 'right',
              render: (v: string, r) =>
                r.isByok ? (
                  <span className="tabular-nums" style={{ color: 'var(--ant-color-text-tertiary)' }}>
                    ¥0.0000
                  </span>
                ) : (
                  <strong className="tabular-nums">¥{v}</strong>
                ),
            },
            { title: t('common.createdAt'), dataIndex: 'createdAt', width: 165 },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 90,
              render: (_, r) => (
                <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setInspectUsage(r)}>
                  {t('common.detail')}
                </Button>
              ),
            },
          ]}
        />
      )}

      <Drawer
        open={Boolean(inspectLedger)}
        title={t('admin.billing.detailTitle')}
        onClose={() => setInspectLedger(null)}
        resizable={{ onResize: () => {} }}
        styles={{ wrapper: { width: 480 } }}
      >
        {inspectLedger && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label={t('admin.billing.logId')}>{inspectLedger.id}</Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.changeType')}>
              <Tag color={changeTypeMeta[inspectLedger.changeType]?.color ?? 'processing'}>
                {changeTypeMeta[inspectLedger.changeType]?.label ?? inspectLedger.changeType}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.amountPoints')}>
              <strong className="tabular-nums">{formatSignedYuan(inspectLedger.amountYuan)}</strong>
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.balanceAfter')}>
              <span className="tabular-nums">¥{inspectLedger.balanceAfterYuan}</span>
            </Descriptions.Item>
            <Descriptions.Item label={t('common.remark')}>{L(locale, inspectLedger.remark)}</Descriptions.Item>
            <Descriptions.Item label={t('common.createdAt')}>{inspectLedger.createdAt}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      <Drawer
        open={Boolean(inspectUsage)}
        title={t('admin.billing.detailTitle')}
        onClose={() => setInspectUsage(null)}
        resizable={{ onResize: () => {} }}
        styles={{ wrapper: { width: 520 } }}
      >
        {inspectUsage && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label={t('admin.billing.logId')}>{inspectUsage.id}</Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.clientKind')}>
              {clientKindLabels[inspectUsage.clientKind] ?? inspectUsage.clientKind}
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.models.provider')}>{inspectUsage.providerName}</Descriptions.Item>
            <Descriptions.Item label={t('admin.models.modelCode')}>{inspectUsage.modelCode}</Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.tokens')}>{inspectUsage.tokenSummary}</Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.costYuan')}>
              <strong className="tabular-nums">¥{inspectUsage.costYuan}</strong>
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.billing.salePoints')}>
              <strong className="tabular-nums">¥{inspectUsage.chargedYuan}</strong>
            </Descriptions.Item>
            <Descriptions.Item label={t('common.createdAt')}>{inspectUsage.createdAt}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>
    </>
  );
}
