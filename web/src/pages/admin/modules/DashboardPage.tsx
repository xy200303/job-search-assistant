import {
  ApiOutlined,
  BarChartOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { Button, Col, Flex, Row, Skeleton, Space, Tooltip, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import { EChart } from '@/components/charts/EChart';
import { useAuthStore } from '@/stores/useAuthStore';
import type { ChartCssPalette } from '@/theme/antdTheme';

export function DashboardPage() {
  const { t } = useTranslation();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const liveUserName = useAuthStore((s) => s.liveUserName);

  const [loading, setLoading] = useState(true);
  const [liveSummary, setLiveSummary] = useState<{
    todaySpend: string;
    monthSpend: string;
    walletBalance: string;
    activeConnectors: number;
    onlineDevices: number;
    coalesceRate: string;
  }>({
    todaySpend: '¥0.00',
    monthSpend: '¥0.00',
    walletBalance: '¥0.00',
    activeConnectors: 0,
    onlineDevices: 0,
    coalesceRate: '0.0%',
  });

  const [connectorBars, setConnectorBars] = useState<Array<{ code: string; ms: number }>>([]);
  const [dailySeries, setDailySeries] = useState<{ dates: string[]; values: number[] }>({
    dates: [],
    values: [],
  });
  const [eventCounts, setEventCounts] = useState<{ coalesced: number; triaged: number; delivered: number }>({
    coalesced: 0,
    triaged: 0,
    delivered: 0,
  });

  const loadDashboard = useCallback(async () => {
    if (!accessToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [summaryRes, connRes, usageRes, eventRes] = await Promise.allSettled([
        hubApi.getDashboardSummary(accessToken, tenantId),
        hubApi.listAdminConnectors(accessToken, tenantId),
        hubApi.listUsageLogs(accessToken, tenantId),
        hubApi.listEventLogs(accessToken, tenantId),
      ]);

      if (summaryRes.status === 'fulfilled') {
        const s = summaryRes.value;
        setLiveSummary({
          todaySpend: `¥${s.today_spend}`,
          monthSpend: `¥${s.month_spend}`,
          walletBalance: `¥${Number(s.wallet_balance).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}`,
          activeConnectors: s.active_connectors,
          onlineDevices: s.online_devices,
          coalesceRate: s.coalesce_rate_pct || '0.0%',
        });
      }

      if (connRes.status === 'fulfilled') {
        setConnectorBars(connRes.value.map((r) => ({ code: r.code, ms: r.avg_latency_ms })));
      }

      if (usageRes.status === 'fulfilled') {
        const byDate = new Map<string, number>();
        for (const item of usageRes.value.list) {
          const d = item.created_at.slice(5, 10);
          byDate.set(d, (byDate.get(d) ?? 0) + (Number(item.sale_points) || 0));
        }
        const entries = Array.from(byDate.entries()).reverse();
        setDailySeries({
          dates: entries.map(([d]) => d),
          values: entries.map(([, v]) => Number(v.toFixed(4))),
        });
      }

      if (eventRes.status === 'fulfilled') {
        let coalesced = 0;
        let triaged = 0;
        let delivered = 0;
        for (const ev of eventRes.value.list) {
          if (ev.status === 'coalesced') coalesced += 1;
          else if (ev.status === 'triaged' || ev.status === 'triaging') triaged += 1;
          else delivered += 1;
        }
        setEventCounts({ coalesced, triaged, delivered });
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, tenantId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const shortName = (liveUserName || t('common.notLoggedIn')).split('·')[0].trim();
  const todayIso = useMemo(() => new Date().toISOString().slice(5, 10), []);
  const { dateText, weekText } = useMemo(() => {
    const now = new Date();
    return {
      dateText:
        locale === 'en-US'
          ? now.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
          : now.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }),
      weekText: now.toLocaleDateString(locale === 'en-US' ? 'en-US' : 'zh-CN', { weekday: 'long' }),
    };
  }, [locale]);

  const buildTrendOption = useCallback(
    (p: ChartCssPalette) => ({
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text },
      },
      grid: { left: 48, right: 20, top: 20, bottom: 32 },
      xAxis: {
        type: 'category' as const,
        data: dailySeries.dates.length > 0 ? dailySeries.dates : [todayIso],
        axisLabel: { color: p.textSecondary },
        axisLine: { lineStyle: { color: p.border } },
      },
      yAxis: {
        type: 'value' as const,
        axisLabel: { color: p.textSecondary, formatter: '¥{value}' },
        splitLine: { lineStyle: { color: p.border, type: 'dashed' as const } },
      },
      series: [
        {
          name: t('admin.dashboard.realSpendSeries'),
          type: 'line' as const,
          smooth: true,
          areaStyle: { opacity: 0.1 },
          itemStyle: { color: p.primary },
          data: dailySeries.values.length > 0 ? dailySeries.values : [0],
        },
      ],
    }),
    [dailySeries, t, todayIso],
  );

  const buildMcpLatencyOption = useCallback(
    (p: ChartCssPalette) => ({
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text },
      },
      grid: { left: 12, right: 32, top: 14, bottom: 24, containLabel: true },
      xAxis: {
        type: 'value' as const,
        axisLabel: { color: p.textSecondary },
        splitLine: { lineStyle: { color: p.border, type: 'dashed' as const } },
      },
      yAxis: {
        type: 'category' as const,
        data: connectorBars.map((c) => c.code),
        axisLabel: { color: p.textSecondary },
        axisLine: { lineStyle: { color: p.border } },
      },
      series: [
        {
          type: 'bar' as const,
          barWidth: 16,
          itemStyle: { color: p.primary, borderRadius: [0, 3, 3, 0] },
          data: connectorBars.map((c) => c.ms),
        },
      ],
    }),
    [connectorBars],
  );

  const buildEventFunnelOption = useCallback(
    (p: ChartCssPalette) => ({
      tooltip: {
        trigger: 'item' as const,
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text },
      },
      legend: { bottom: 0, textStyle: { color: p.textSecondary, fontSize: 12 } },
      series: [
        {
          type: 'pie' as const,
          center: ['50%', '43%'],
          radius: ['42%', '64%'],
          label: { color: p.textSecondary, fontSize: 12 },
          labelLine: { lineStyle: { color: p.border } },
          data: [
            {
              value: eventCounts.coalesced,
              name: t('admin.dashboard.funnelCoalesced'),
              itemStyle: { color: p.primary },
            },
            {
              value: eventCounts.triaged,
              name: t('admin.dashboard.funnelTriage'),
              itemStyle: { color: p.success },
            },
            {
              value: eventCounts.delivered,
              name: t('connectorsPage.modeNotifyOnly'),
              itemStyle: { color: p.warning },
            },
          ],
        },
      ],
    }),
    [eventCounts, t],
  );

  const stats = [
    {
      title: t('admin.dashboard.todayPoints'),
      value: liveSummary.todaySpend,
      desc: t('admin.dashboard.todaySpendSub', { balance: liveSummary.walletBalance }),
      icon: <ThunderboltOutlined />,
      color: 'var(--ant-color-primary)',
    },
    {
      title: t('admin.dashboard.monthPoints'),
      value: liveSummary.monthSpend,
      desc: t('admin.dashboard.monthSpendSub'),
      icon: <BarChartOutlined />,
      color: 'var(--ant-color-info)',
    },
    {
      title: t('admin.dashboard.activeConnectors'),
      value: `${liveSummary.activeConnectors} / ${liveSummary.onlineDevices}`,
      desc: t('admin.dashboard.connectorsSub', {
        connectors: liveSummary.activeConnectors,
        devices: liveSummary.onlineDevices,
      }),
      icon: <ApiOutlined />,
      color: 'var(--ant-color-success)',
    },
    {
      title: t('admin.dashboard.stormInterceptRate'),
      value: liveSummary.coalesceRate,
      desc: t('admin.dashboard.coalesceSub'),
      icon: <SafetyCertificateOutlined />,
      color: 'var(--ant-color-warning)',
    },
  ];

  return (
    <div>
      <div className="pm-hero-card">
        <div style={{ minWidth: 0 }}>
          <Typography.Title level={4} style={{ margin: 0, fontSize: 18 }}>
            {t('admin.dashboard.welcomeUser', { name: shortName })}
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 13.5, display: 'block', marginTop: 4 }}>
            {t('admin.dashboard.walletAlertDynamic', { balance: liveSummary.walletBalance })}
          </Typography.Text>
        </div>
        <Space size={12} align="center" style={{ flexShrink: 0 }}>
          <div style={{ textAlign: 'right' }}>
            <Typography.Text strong className="tabular-nums" style={{ fontSize: 15, display: 'block' }}>
              {dateText}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {weekText}
            </Typography.Text>
          </div>
          <Tooltip title={t('common.refresh')}>
            <Button
              type="text"
              shape="circle"
              aria-label={t('common.refresh')}
              icon={<ReloadOutlined spin={loading} />}
              onClick={() => void loadDashboard()}
            />
          </Tooltip>
        </Space>
      </div>

      <Row gutter={[16, 16]}>
        {stats.map((st) => (
          <Col xs={24} sm={12} lg={6} key={st.title}>
            <div className="pm-stat-card">
              <Flex align="center" gap={12}>
                <div
                  className="pm-stat-icon"
                  aria-hidden="true"
                  style={{
                    color: st.color,
                    background: `color-mix(in srgb, ${st.color} 11%, transparent)`,
                  }}
                >
                  {st.icon}
                </div>
                <Typography.Text type="secondary" style={{ fontSize: 13.5 }}>
                  {st.title}
                </Typography.Text>
              </Flex>
              {loading && connectorBars.length === 0 ? (
                <Skeleton.Input active size="small" style={{ width: 120, margin: '12px 0 6px' }} />
              ) : (
                <div className="pm-stat-value" style={{ margin: '12px 0 4px' }}>
                  {st.value}
                </div>
              )}
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {st.desc}
              </Typography.Text>
            </div>
          </Col>
        ))}
      </Row>

      <div className="pm-block-card">
        <h3 className="pm-block-title">{t('admin.dashboard.trendTitle')}</h3>
        <div style={{ marginTop: 12 }}>
          <EChart buildOption={buildTrendOption} height={280} />
        </div>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <div className="pm-block-card">
            <h3 className="pm-block-title">{t('admin.dashboard.mcpLatencyTitle')}</h3>
            <div style={{ marginTop: 12 }}>
              <EChart buildOption={buildMcpLatencyOption} height={250} />
            </div>
          </div>
        </Col>
        <Col xs={24} lg={12}>
          <div className="pm-block-card">
            <h3 className="pm-block-title">{t('admin.dashboard.eventFunnelTitle')}</h3>
            <div style={{ marginTop: 12 }}>
              <EChart buildOption={buildEventFunnelOption} height={250} />
            </div>
          </div>
        </Col>
      </Row>
    </div>
  );
}
