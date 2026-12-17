import { t } from '../../i18n/index';
import { getMpAuth, loginMpWithPassword } from '../../stores/auth';
import { applyCareerChrome, showMpError } from '../../utils/career';

Page({
  data: {
    brandName: t('career.brand.name'),
    brandTagline: t('career.brand.tagline'),
    title: t('career.mp.login.title'),
    subtitle: t('career.mp.login.subtitle'),
    phonePlaceholder: t('career.mp.login.phonePlaceholder'),
    passwordPlaceholder: t('career.mp.login.passwordPlaceholder'),
    submitLabel: t('career.mp.login.submit'),
    registerHint: t('career.mp.login.registerHint'),
    requiredLabel: t('career.mp.login.required'),
    phone: '',
    password: '',
    loading: false,
  },

  onLoad() {
    if (getMpAuth()) {
      wx.reLaunch({ url: '/pages/home/index' });
    }
  },

  onShow() {
    applyCareerChrome('career.mp.login.title', false);
  },

  onPhoneInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ phone: e.detail?.value ?? '' });
  },

  onPasswordInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ password: e.detail?.value ?? '' });
  },

  async onSubmit() {
    if (this.data.loading) return;
    const phone = this.data.phone.trim();
    const password = this.data.password;
    if (!phone || !password) {
      wx.showToast({ title: this.data.requiredLabel, icon: 'none' });
      return;
    }
    this.setData({ loading: true });
    try {
      await loginMpWithPassword(phone, password);
      wx.reLaunch({ url: '/pages/home/index' });
    } catch (err) {
      showMpError(err, t('err.internal'));
    } finally {
      this.setData({ loading: false });
    }
  },
});
