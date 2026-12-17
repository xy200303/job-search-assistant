import { getMpLocale, setMpLocale, t } from '../../i18n/index';
import { getMpAuth, getMpTheme, logoutMp, setMpTheme } from '../../stores/auth';

Page({
  data: {
    userName: '',
    tenantName: '',
    balance: '—',
    balanceLabel: t('settings.balanceLabel'),
    appearanceLabel: t('settings.appearanceLabel'),
    languageLabel: t('settings.languageLabel'),
    logoutLabel: t('auth.logoutBtn'),
    isDark: false,
    locale: 'zh-CN',
  },

  onLoad() {
    wx.setNavigationBarTitle({ title: t('settings.title') });
    const auth = getMpAuth();
    this.setData({
      userName: auth?.userName ?? '',
      tenantName: auth?.tenantName ?? '',
      balance: auth?.walletBalance ?? '—',
      isDark: getMpTheme() === 'dark',
      locale: getMpLocale(),
    });
  },

  onToggleDark(e: WechatMiniprogram.CustomEvent<{ value?: boolean }>) {
    const dark = Boolean(e.detail?.value);
    setMpTheme(dark ? 'dark' : 'light');
    this.setData({ isDark: dark });
  },

  onToggleLang() {
    const next = this.data.locale === 'zh-CN' ? 'en-US' : 'zh-CN';
    setMpLocale(next);
    this.setData({ locale: next });
  },

  async onLogout() {
    await logoutMp();
    wx.reLaunch({ url: '/pages/login/index' });
  },
});
