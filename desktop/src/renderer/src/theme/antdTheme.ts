import { theme, type ThemeConfig } from 'antd';

export type ColorScheme = 'light' | 'dark';

// Clean Light Surface + Crisp Cobalt Blue Accents (aligned 1:1 with Web Workspace)
export function buildAntdTheme(scheme: ColorScheme): ThemeConfig {
  const isDark = scheme === 'dark';
  return {
    algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: isDark ? '#5B86FF' : '#2B5AED',
      colorInfo: isDark ? '#5B86FF' : '#2B5AED',
      colorSuccess: isDark ? '#22C55E' : '#16A34A',
      colorWarning: isDark ? '#F59E0B' : '#D97706',
      colorError: isDark ? '#F87171' : '#DC2626',
      colorBgLayout: isDark ? '#12161F' : '#F7F8FA',
      colorBgContainer: isDark ? '#191F2B' : '#FFFFFF',
      colorBgElevated: isDark ? '#202736' : '#FFFFFF',
      colorFillSecondary: isDark ? '#263042' : '#EEF1F6',
      colorFillTertiary: isDark ? '#202838' : '#F3F5F9',
      colorFillQuaternary: isDark ? '#1B2230' : '#F8F9FC',
      colorText: isDark ? '#EDF2F7' : '#1D2129',
      colorTextSecondary: isDark ? '#9BA8BA' : '#4E5969',
      colorTextTertiary: isDark ? '#6E7C91' : '#86909C',
      colorBorder: isDark ? '#2B3548' : '#E5E8EF',
      colorBorderSecondary: isDark ? '#232C3D' : '#ECEEF4',
      borderRadius: 8,
      borderRadiusLG: 12,
      borderRadiusSM: 6,
      fontSize: 14,
      controlHeight: 34,
      fontFamily:
        "-apple-system, BlinkMacSystemFont, 'Inter', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
      fontFamilyCode:
        "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
    },
    components: {
      Menu: {
        itemBg: 'transparent',
        subMenuItemBg: 'transparent',
        itemHeight: 34,
        itemBorderRadius: 8,
        itemMarginInline: 0,
        itemMarginBlock: 2,
        itemColor: isDark ? '#9BA8BA' : '#4E5969',
        itemHoverColor: isDark ? '#EDF2F7' : '#1D2129',
        itemHoverBg: isDark ? '#202838' : '#EEF1F6',
        itemSelectedColor: isDark ? '#7CA1FF' : '#2B5AED',
        itemSelectedBg: isDark ? '#1E2B48' : '#EAF0FF',
        activeBarBorderWidth: 0,
      },
      Select: {
        optionSelectedBg: isDark ? '#1E2B48' : '#EAF0FF',
        optionSelectedColor: isDark ? '#7CA1FF' : '#2B5AED',
        optionActiveBg: isDark ? '#232C3D' : '#F3F5F9',
      },
      Button: {
        fontWeight: 500,
        borderRadius: 8,
        defaultShadow: 'none',
        primaryShadow: 'none',
      },
      Card: { borderRadiusLG: 10, paddingLG: 18 },
      Modal: { borderRadiusLG: 10 },
    },
  };
}

export interface ChartCssPalette {
  primary: string;
  success: string;
  warning: string;
  text: string;
  textSecondary: string;
  border: string;
  bgElevated: string;
}

export function readChartCssPalette(target?: Element | null): ChartCssPalette {
  const style = getComputedStyle(target ?? document.documentElement);
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    primary: pick('--ant-color-primary', '#2B5AED'),
    success: pick('--ant-color-success', '#16A34A'),
    warning: pick('--ant-color-warning', '#D97706'),
    text: pick('--ant-color-text', '#1D2129'),
    textSecondary: pick('--ant-color-text-secondary', '#4E5969'),
    border: pick('--ant-color-border', '#E5E8EF'),
    bgElevated: pick('--ant-color-bg-elevated', '#FFFFFF'),
  };
}
