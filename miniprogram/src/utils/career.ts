import { t } from '../i18n/index';
import { getMpAuth, type MpSessionUser } from '../stores/auth';

export function requireMpAuth(): MpSessionUser | null {
  const auth = getMpAuth();
  if (!auth) {
    wx.reLaunch({ url: '/pages/login/index' });
    return null;
  }
  return auth;
}

// switchTab cannot carry URL parameters. Consume the picker request once on the resume tab.
let pickFor = '';
export function openResumePicker(): void {
  pickFor = getMpAuth()?.token ?? '';
  wx.switchTab({ url: '/pages/resume/index', fail: () => { pickFor = ''; } });
}

export function consumeResumePicker(): boolean {
  const requested = !!pickFor && pickFor === getMpAuth()?.token;
  pickFor = '';
  return requested;
}

function applyTabLabels(): void {
  const labels = [
    t('career.mp.tabs.home'),
    t('career.mp.tabs.resume'),
    t('career.mp.tabs.me'),
  ];
  labels.forEach((text, index) => {
    wx.setTabBarItem({ index, text, fail: () => undefined });
  });
}

export function applyCareerChrome(titleKey = 'career.brand.name', tabPage = true): void {
  wx.setNavigationBarTitle({ title: t(titleKey) });
  if (tabPage) {
    applyTabLabels();
  }
}

export function formatMpCount(value: number): string {
  const rounded = Math.max(0, Math.round(value));
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function showMpError(err: unknown, fallback: string): void {
  wx.showToast({
    title: err instanceof Error ? err.message : fallback,
    icon: 'none',
    duration: 2400,
  });
}

export function showMpSuccess(title: string): void {
  wx.showToast({ title, icon: 'success', duration: 1500 });
}
