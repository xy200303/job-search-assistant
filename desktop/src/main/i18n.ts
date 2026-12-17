import en from '../shared/locales/en.json';
import zh from '../shared/locales/zh.json';
import type { SupportedLocale } from '../shared/types';

let currentLocale: SupportedLocale = 'zh-CN';

export function setMainLocale(locale: SupportedLocale): void {
  currentLocale = locale;
}

export function getMainLocale(): SupportedLocale {
  return currentLocale;
}

export function tMain(key: string): string {
  const dict: Record<string, unknown> = currentLocale === 'en-US' ? en : zh;
  const val = key.split('.').reduce<unknown>((acc, seg) => {
    if (acc && typeof acc === 'object' && seg in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[seg];
    }
    return undefined;
  }, dict);
  return typeof val === 'string' ? val : key;
}
