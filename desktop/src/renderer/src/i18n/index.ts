import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../../../shared/locales/en.json';
import zh from '../../../shared/locales/zh.json';
import type { SupportedLocale } from '../../../shared/types';

const saved = (localStorage.getItem('aether.desktop.locale') as SupportedLocale | null) ?? 'zh-CN';

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: zh },
    'en-US': { translation: en },
  },
  lng: saved,
  fallbackLng: 'zh-CN',
  interpolation: { escapeValue: false },
});

export default i18n;
