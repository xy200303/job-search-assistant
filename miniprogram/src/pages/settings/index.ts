import { getMpLocale, setMpLocale, t } from '../../i18n/index';
import { getMpAuth, getMpTheme, logoutMp, setMpTheme } from '../../stores/auth';

Page({
  data: {
    userName: '张建国',
    tenantName: '武汉城投物业集团',
    balance: '¥12,845.00',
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
      userName: auth?.userName ?? '张建国',
      tenantName: auth?.tenantName ?? '武汉城投物业集团',
      balance: auth?.walletBalance ?? '¥12,845.00',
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
