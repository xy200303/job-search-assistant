import en from './locales/en.json';
import zh from './locales/zh.json';

export type MpLocale = 'zh-CN' | 'en-US';

const DICTS: Record<MpLocale, Record<string, unknown>> = {
  'zh-CN': zh,
  'en-US': en,
};

let currentLocale: MpLocale = (wx.getStorageSync('aether.mp.locale') as MpLocale) || 'zh-CN';

export function getMpLocale(): MpLocale {
  return currentLocale;
}

export function setMpLocale(next: MpLocale): void {
  currentLocale = next;
  wx.setStorageSync('aether.mp.locale', next);
}

export function t(key: string, params?: Record<string, string | number>): string {
  const segments = key.split('.');
  let cur: unknown = DICTS[currentLocale];
  for (const seg of segments) {
    if (cur && typeof cur === 'object' && seg in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return key;
    }
  }
  if (typeof cur !== 'string') return key;
  if (!params) return cur;
  return cur.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(params[k] ?? ''));
}
