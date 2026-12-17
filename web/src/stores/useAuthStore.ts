import { create } from 'zustand';
import { hubApi, type LoginResponseDTO, type PublicAuthConfigDTO } from '@/api/hubApi';
import i18n, { type SupportedLocale } from '@/i18n';
import type { ColorScheme } from '@/theme/antdTheme';

export type AdminManageScope = 'platform' | 'tenant';

const BOOT_MULTI_TENANT: boolean = import.meta.env.VITE_DEPLOYMENT_MODE !== 'standalone';
const TOKEN_STORAGE_KEY = 'aether.access_token';

const DEFAULT_PUBLIC_AUTH_CONFIG: PublicAuthConfigDTO = {
  multi_tenant: BOOT_MULTI_TENANT,
  register_enabled: true,
  allow_create_tenant: BOOT_MULTI_TENANT,
  sms_login_enabled: false,
  wechat_login_enabled: true,
  wechat_configured: false,
  wechat_app_id: '',
  wechat_redirect_uri: '',
};

interface AuthState {
  ready: boolean;
  accessToken: string | null;
  loginModalOpen: boolean;
  publicConfig: PublicAuthConfigDTO;
  multiTenant: boolean;
  adminScope: AdminManageScope;
  tenantId: string;
  tenantPlanCode: string;
  isSuperAdmin: boolean;
  permissions: string[];
  liveBalance: string;
  liveUserName: string;
  liveOrgName: string;
  liveTenantName: string;
  locale: SupportedLocale;
  colorScheme: ColorScheme;
  bootstrapAuth: () => Promise<void>;
  refreshPublicAuthConfig: () => Promise<PublicAuthConfigDTO>;
  loginWithCredentials: (phone: string, password: string) => Promise<void>;
  registerAndLogin: (payload: {
    phone: string;
    name: string;
    password: string;
    company_name?: string;
    wechat_bind_ticket?: string;
  }) => Promise<void>;
  acceptLoginPayload: (res: LoginResponseDTO) => void;
  setLiveBalance: (balance: string) => void;
  setLocale: (locale: SupportedLocale) => void;
  setColorScheme: (colorScheme: ColorScheme) => void;
  toggleColorScheme: () => void;
  setAdminScope: (scope: AdminManageScope, nextTenantId?: string) => void;
  logoutToGuest: () => void;
  openLoginModal: () => void;
  closeLoginModal: () => void;
}

const initialStoredToken = (() => {
  const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (!raw || raw.startsWith('demo-jwt-')) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    return null;
  }
  return raw;
})();

export const useAuthStore = create<AuthState>((set, get) => ({
  ready: false,
  accessToken: initialStoredToken,
  loginModalOpen: false,
  publicConfig: DEFAULT_PUBLIC_AUTH_CONFIG,
  multiTenant: BOOT_MULTI_TENANT,
  adminScope: 'tenant',
  tenantId: '',
  tenantPlanCode: 'enterprise',
  isSuperAdmin: false,
  permissions: [],
  liveBalance: '¥0.00',
  liveUserName: '',
  liveOrgName: '',
  liveTenantName: '',
  locale: (localStorage.getItem('aether.locale') as SupportedLocale | null) ?? 'zh-CN',
  colorScheme: (localStorage.getItem('aether.theme') as ColorScheme | null) ?? 'light',

  refreshPublicAuthConfig: async () => {
    try {
      const cfg = await hubApi.fetchPublicAuthConfig();
      set({ publicConfig: cfg, multiTenant: cfg.multi_tenant });
      return cfg;
    } catch {
      return get().publicConfig;
    }
  },

  bootstrapAuth: async () => {
    const pubPromise = hubApi.fetchPublicAuthConfig().catch(() => DEFAULT_PUBLIC_AUTH_CONFIG);
    const existingToken = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (existingToken && !existingToken.startsWith('demo-jwt-')) {
      try {
        const [pubCfg, me] = await Promise.all([pubPromise, hubApi.fetchMe(existingToken)]);
        set({
          ready: true,
          accessToken: existingToken,
          loginModalOpen: false,
          publicConfig: pubCfg,
          multiTenant: me.multi_tenant,
          adminScope: me.user.is_super_admin && me.multi_tenant ? 'platform' : 'tenant',
          tenantId: me.tenant.id,
          tenantPlanCode: me.tenant.plan_code,
          isSuperAdmin: me.user.is_super_admin,
          permissions: me.user.permissions,
          liveBalance: `¥${Number(me.wallet_balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          liveUserName: me.user.post_name ? `${me.user.name} · ${me.user.post_name}` : me.user.name,
          liveOrgName: me.user.org_name || '',
          liveTenantName: me.tenant.name,
        });
        return;
      } catch {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    }

    const pubCfg = await pubPromise;
    set({
      ready: true,
      accessToken: null,
      loginModalOpen: false,
      publicConfig: pubCfg,
      multiTenant: pubCfg.multi_tenant,
      permissions: [],
      isSuperAdmin: false,
      liveBalance: '¥0.00',
      liveUserName: '',
      liveOrgName: '',
      liveTenantName: '',
    });
  },

  loginWithCredentials: async (phone, password) => {
    const res = await hubApi.loginPassword(phone, password);
    applyLoginPayload(set, res);
  },

  registerAndLogin: async (payload) => {
    const res = await hubApi.registerAccount(payload);
    applyLoginPayload(set, res);
  },

  acceptLoginPayload: (res) => {
    applyLoginPayload(set, res);
  },

  setLiveBalance: (balance) => {
    const formatted = balance.startsWith('¥')
      ? balance
      : `¥${Number(balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    set({ liveBalance: formatted });
  },

  setLocale: (locale) => {
    localStorage.setItem('aether.locale', locale);
    void i18n.changeLanguage(locale);
    set({ locale });
    const token = get().accessToken;
    if (token) {
      void hubApi.updateLocale(token, locale).catch(() => undefined);
    }
  },

  setColorScheme: (colorScheme) => {
    localStorage.setItem('aether.theme', colorScheme);
    set({ colorScheme });
  },

  toggleColorScheme: () =>
    set((s) => {
      const next: ColorScheme = s.colorScheme === 'light' ? 'dark' : 'light';
      localStorage.setItem('aether.theme', next);
      return { colorScheme: next };
    }),

  setAdminScope: (adminScope, nextTenantId) =>
    set((s) => ({
      adminScope: s.multiTenant ? adminScope : 'tenant',
      tenantId: nextTenantId ?? s.tenantId,
    })),

  logoutToGuest: () => {
    const token = get().accessToken;
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    if (token) {
      void hubApi.logout(token).catch(() => undefined);
    }
    set({
      accessToken: null,
      loginModalOpen: false,
      adminScope: 'tenant',
      tenantId: '',
      isSuperAdmin: false,
      permissions: [],
      liveBalance: '¥0.00',
      liveUserName: '',
      liveOrgName: '',
      liveTenantName: '',
    });
  },

  openLoginModal: () => {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
  },
  closeLoginModal: () => set({ loginModalOpen: false }),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('aether:unauthorized', () => {
    useAuthStore.setState({
      ready: true,
      accessToken: null,
      loginModalOpen: false,
      tenantId: '',
      isSuperAdmin: false,
      permissions: [],
      liveBalance: '¥0.00',
      liveUserName: '',
      liveOrgName: '',
      liveTenantName: '',
    });
  });
}

function applyLoginPayload(
  set: (partial: Partial<AuthState> | ((s: AuthState) => Partial<AuthState>)) => void,
  res: LoginResponseDTO,
) {
  localStorage.setItem(TOKEN_STORAGE_KEY, res.access_token);
  set({
    ready: true,
    accessToken: res.access_token,
    loginModalOpen: false,
    multiTenant: res.multi_tenant,
    adminScope: res.user.is_super_admin && res.multi_tenant ? 'platform' : 'tenant',
    tenantId: res.tenant.id,
    tenantPlanCode: res.tenant.plan_code,
    isSuperAdmin: res.user.is_super_admin,
    permissions: res.user.permissions,
    liveBalance: `¥${Number(res.wallet_balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    liveUserName: res.user.post_name ? `${meUserTitle(res)}`: res.user.name,
    liveOrgName: res.user.org_name || '',
    liveTenantName: res.tenant.name,
  });
}

function meUserTitle(res: LoginResponseDTO): string {
  return `${res.user.name} · ${res.user.post_name}`;
}
