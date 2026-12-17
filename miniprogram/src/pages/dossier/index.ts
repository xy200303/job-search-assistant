import { mpRequest, previewOrForwardDossier } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth } from '../../stores/auth';

interface MpDossierRow {
  id: string;
  file_name: string;
  ext: string;
  size_label: string;
  signed_url: string;
}

Page({
  data: {
    previewLabel: t('dossier.previewBtn'),
    forwardLabel: t('dossier.forwardWechat'),
    files: [] as MpDossierRow[],
  },

  async onLoad() {
    wx.setNavigationBarTitle({ title: t('dossier.title') });
    const auth = getMpAuth();
    if (!auth) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    try {
      const list = await mpRequest<MpDossierRow[]>('/api/v1/dossier/files', {
        token: auth.token,
        tenantId: auth.tenantId,
      });
      this.setData({ files: Array.isArray(list) ? list : [] });
    } catch {
      this.setData({ files: [] });
    }
  },

  onPreview(e: WechatMiniprogram.TouchEvent) {
    const url = String(e.currentTarget.dataset.url ?? '');
    const name = String(e.currentTarget.dataset.name ?? 'file.pdf');
    previewOrForwardDossier(url, name, 'preview');
  },

  onForward(e: WechatMiniprogram.TouchEvent) {
    const url = String(e.currentTarget.dataset.url ?? '');
    const name = String(e.currentTarget.dataset.name ?? 'file.pdf');
    previewOrForwardDossier(url, name, 'forward');
  },
});
