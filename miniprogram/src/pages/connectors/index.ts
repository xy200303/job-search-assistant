import { mpRequest } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth } from '../../stores/auth';

Page({
  data: {
    tabMcp: t('connectors.tabMcp'),
    tabEvents: t('connectors.tabEvents'),
    tabDevices: t('connectors.tabDevices'),
    connectors: [] as Array<{ id: string; name: string; statusText: string; latency: string }>,
    rules: [] as Array<{ id: string; source: string; pattern: string; window: string }>,
    devices: [] as Array<{ id: string; name: string; status: string }>,
  },

  async onLoad() {
    wx.setNavigationBarTitle({ title: t('connectors.title') });
    const auth = getMpAuth();
    if (!auth) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    const [connRes, ruleRes, devRes] = await Promise.allSettled([
      mpRequest<Array<{
        id: string;
        name: string;
        avg_latency_ms: number;
        user_auth_mode: string;
        my_credential?: { status: string } | null;
      }>>('/api/v1/connectors', { token: auth.token, tenantId: auth.tenantId }),
      mpRequest<Array<{ id: string; connector_code: string; event_type: string; window_sec: number }>>(
        '/api/v1/connectors/event-rules',
        { token: auth.token, tenantId: auth.tenantId },
      ),
      mpRequest<Array<{ id: string; device_name: string; online: boolean }>>(
        '/api/v1/devices',
        { token: auth.token, tenantId: auth.tenantId },
      ),
    ]);

    this.setData({
      connectors:
        connRes.status === 'fulfilled' && Array.isArray(connRes.value)
          ? connRes.value.map((it) => ({
              id: it.id,
              name: it.name,
              statusText:
                it.user_auth_mode === 'none'
                  ? t('connectors.noAuthNeeded')
                  : it.my_credential?.status === 'valid'
                    ? t('connectors.boundValid')
                    : t('connectors.boundExpired'),
              latency: `${it.avg_latency_ms}ms`,
            }))
          : [],
      rules:
        ruleRes.status === 'fulfilled' && Array.isArray(ruleRes.value)
          ? ruleRes.value.map((r) => ({
              id: r.id,
              source: r.connector_code,
              pattern: r.event_type,
              window: `${r.window_sec}s`,
            }))
          : [],
      devices:
        devRes.status === 'fulfilled' && Array.isArray(devRes.value)
          ? devRes.value.map((d) => ({
              id: d.id,
              name: d.device_name,
              status: d.online ? 'online' : 'offline',
            }))
          : [],
    });
  },
});
