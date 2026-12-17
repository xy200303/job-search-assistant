import { t } from '../../i18n/index';
import { loginMpWithPassword } from '../../stores/auth';

Page({
  data: {
    title: t('auth.loginTitle'),
    phonePlaceholder: t('auth.phonePlaceholder'),
    passwordPlaceholder: t('auth.passwordPlaceholder'),
    submitLabel: t('auth.submitBtn'),
    wechatLabel: t('auth.wechatQuickBtn'),
    phone: '',
    password: '',
    loading: false,
  },
  onPhoneChange(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ phone: e.detail?.value ?? '' });
  },
  onPwdChange(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ password: e.detail?.value ?? '' });
  },
  async onSubmit() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      await loginMpWithPassword(this.data.phone.trim(), this.data.password);
      wx.reLaunch({ url: '/pages/chat/index' });
    } catch (err) {
      wx.showToast({ title: err instanceof Error ? err.message : 'Error', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },
});
