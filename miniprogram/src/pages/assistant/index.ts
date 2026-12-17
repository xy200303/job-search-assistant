import { mpRequest } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth } from '../../stores/auth';

interface MpChannelRow {
  id: string;
  name: string;
  scope_label: string;
  status: string;
  pushedText: string;
}

Page({
  data: {
    tabConnect: t('assistant.tabConnect'),
    tabConfig: t('assistant.tabConfig'),
    policyAlert: t('assistant.policyAlert'),
    policyReport: t('assistant.policyReport'),
    policyQuiet: t('assistant.policyQuiet'),
    channels: [] as MpChannelRow[],
  },

  async onLoad() {
    wx.setNavigationBarTitle({ title: t('assistant.title') });
    const auth = getMpAuth();
    if (!auth) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    try {
      const rows = await mpRequest<Array<{ id: string; name: string; scope_label: string; status: string; today_pushed: number }>>(
        '/api/v1/assistants/channels',
        { token: auth.token, tenantId: auth.tenantId },
      );
      this.setData({
        channels: Array.isArray(rows)
          ? rows.map((r) => ({
              id: r.id,
              name: r.name,
              scope_label: r.scope_label,
              status: r.status,
              pushedText: t('assistant.todayPushed', { count: r.today_pushed }),
            }))
          : [],
      });
    } catch {
      this.setData({ channels: [] });
    }
  },
});
