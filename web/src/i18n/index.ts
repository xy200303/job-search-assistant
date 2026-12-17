import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import zh from './locales/zh.json';
import careerEn from './career.en.json';
import careerZh from './career.zh.json';

export type SupportedLocale = 'zh-CN' | 'en-US';

const savedLocale = (localStorage.getItem('aether.locale') as SupportedLocale | null) ?? 'zh-CN';

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: { ...zh, career: careerZh } },
    'en-US': { translation: { ...en, career: careerEn } },
  },
  lng: savedLocale,
  fallbackLng: 'zh-CN',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
