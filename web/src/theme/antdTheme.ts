import { theme, type ThemeConfig } from 'antd';

export type ColorScheme = 'light' | 'dark';

// 1) Foreground Workspace Theme: Clean Warm-Light Surface + Crisp Cobalt Blue Accents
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
      Layout: {
        siderBg: isDark ? '#12161F' : '#F7F8FA',
        bodyBg: isDark ? '#191F2B' : '#FFFFFF',
        headerBg: isDark ? '#191F2B' : '#FFFFFF',
      },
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
      Tree: {
        indentSize: 12,
        titleHeight: 30,
        nodeSelectedBg: isDark ? '#1E2B48' : '#EAF0FF',
        nodeSelectedColor: isDark ? '#7CA1FF' : '#2B5AED',
      },
      Tabs: {
        horizontalMargin: '0',
        horizontalItemPadding: '8px 0 10px',
        horizontalItemGutter: 24,
        titleFontSizeSM: 13,
      },
      Card: {
        borderRadiusLG: 10,
        paddingLG: 18,
      },
      Button: {
        fontWeight: 500,
        borderRadius: 8,
        defaultShadow: 'none',
        primaryShadow: 'none',
      },
      Table: {
        headerBg: isDark ? '#202736' : '#F8F9FC',
        headerSplitColor: 'transparent',
      },
    },
  };
}

// 2) Enterprise Admin Console Theme: 1:1 物业管理平台 Deep Navy & Cobalt Blue
export function buildAdminAntdTheme(scheme: ColorScheme): ThemeConfig {
  const isDark = scheme === 'dark';
  return {
    algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: isDark ? '#5B86FF' : '#2B5AED',
      colorInfo: isDark ? '#5B86FF' : '#2B5AED',
      colorSuccess: isDark ? '#22C55E' : '#16A34A',
      colorWarning: isDark ? '#F59E0B' : '#D97706',
      colorError: isDark ? '#F87171' : '#DC2626',
      colorBgLayout: isDark ? '#12161E' : '#F5F6F8',
      colorBgContainer: isDark ? '#191F2B' : '#FFFFFF',
      colorBgElevated: isDark ? '#202736' : '#FFFFFF',
      colorText: isDark ? '#EDF2F7' : '#262626',
      colorTextSecondary: isDark ? '#9BA8BA' : '#595959',
      colorTextTertiary: isDark ? '#6E7C91' : '#8C8C8C',
      colorBorder: isDark ? '#2A3345' : '#E8EBEF',
      colorBorderSecondary: isDark ? '#232B3B' : '#EFEFEF',
      borderRadius: 6,
      borderRadiusLG: 6,
      borderRadiusSM: 4,
      fontSize: 14,
      controlHeight: 34,
      fontFamily:
        "'PingFang SC', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontFamilyCode:
        "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
    },
    components: {
      Menu: {
        darkItemBg: '#1F2D3D',
        darkSubMenuItemBg: '#1A2634',
        darkPopupBg: '#1F2D3D',
        darkItemColor: '#BFCBD9',
        darkItemHoverBg: '#26374B',
        darkItemHoverColor: '#FFFFFF',
        darkItemSelectedBg: '#26374B',
        darkItemSelectedColor: '#FFFFFF',
        itemHeight: 50,
        itemBorderRadius: 0,
        subMenuItemBorderRadius: 0,
        itemMarginInline: 0,
        itemMarginBlock: 0,
        iconSize: 16,
        iconMarginInlineEnd: 10,
        activeBarBorderWidth: 0,
      },
      Select: {
        optionSelectedBg: isDark ? '#1E2B48' : '#EAF0FF',
        optionSelectedColor: isDark ? '#7CA1FF' : '#2B5AED',
        optionActiveBg: isDark ? '#232C3D' : '#F3F5F9',
      },
      Tree: {
        indentSize: 12,
        titleHeight: 30,
        nodeSelectedBg: isDark ? '#1E2B48' : '#EAF0FF',
        nodeSelectedColor: isDark ? '#7CA1FF' : '#2B5AED',
      },
      Card: { borderRadiusLG: 6, paddingLG: 18 },
      Button: { fontWeight: 500, borderRadius: 4, defaultShadow: 'none', primaryShadow: 'none' },
      Table: {
        headerBg: isDark ? '#202736' : '#FAFBFC',
        rowHoverBg: isDark ? '#222C3F' : '#EAEFFF',
      },
      Modal: { borderRadiusLG: 8 },
    },
  };
}

export const ADMIN_SIDEBAR_VARS: Record<string, string> = {
  '--pm-sidebar-bg': '#1F2D3D',
  '--pm-sidebar-hover': '#26374B',
  '--pm-sidebar-submenu': '#1A2634',
  '--pm-sidebar-text': '#BFCBD9',
  '--pm-sidebar-text-active': '#FFFFFF',
  '--pm-sidebar-logo-text': '#F7F3EB',
};

export interface ChartCssPalette {
  primary: string;
  success: string;
  warning: string;
  error: string;
  purple: string;
  cyan: string;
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
    error: pick('--ant-color-error', '#DC2626'),
    purple: pick('--ant-purple-6', '#722ED1'),
    cyan: pick('--ant-cyan-6', '#13C2C2'),
    text: pick('--ant-color-text', '#262626'),
    textSecondary: pick('--ant-color-text-secondary', '#595959'),
    border: pick('--ant-color-border', '#E8EBEF'),
    bgElevated: pick('--ant-color-bg-elevated', '#FFFFFF'),
  };
}
