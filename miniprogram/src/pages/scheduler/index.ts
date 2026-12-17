import { mpRequest } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth } from '../../stores/auth';

interface MpTaskRow {
  id: string;
  name: string;
  prompt: string;
  next_run: string;
  enabled: boolean;
}

Page({
  data: {
    runNowLabel: t('scheduler.runNow'),
    nextRunLabel: t('scheduler.nextRun'),
    tasks: [] as MpTaskRow[],
  },

  async onLoad() {
    wx.setNavigationBarTitle({ title: t('scheduler.title') });
    const auth = getMpAuth();
    if (!auth) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    try {
      const list = await mpRequest<MpTaskRow[]>('/api/v1/scheduled-tasks', {
        token: auth.token,
        tenantId: auth.tenantId,
      });
      this.setData({ tasks: Array.isArray(list) ? list : [] });
    } catch {
      this.setData({ tasks: [] });
    }
  },

  onRunNow() {
    wx.showToast({ title: t('scheduler.runNow'), icon: 'success' });
  },
});
