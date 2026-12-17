import { mpRequest } from '../api/client';

export interface MpSessionUser {
  token: string;
  userName: string;
  tenantId: string;
  tenantName: string;
  walletBalance: string;
  theme: 'light' | 'dark';
}

const STORAGE_KEY = 'aether.mp.auth';

export function getMpAuth(): MpSessionUser | null {
  const cached = wx.getStorageSync(STORAGE_KEY) as MpSessionUser | undefined;
  return cached && cached.token ? cached : null;
}

export async function loginMpWithPassword(phone: string, password: string): Promise<MpSessionUser> {
  const data = await mpRequest<{
    access_token: string;
    user: { name: string };
    tenant: { id: string; name: string };
    wallet_balance: string;
  }>('/api/v1/auth/login', {
    method: 'POST',
    data: { phone, password, channel: 'miniprogram' },
  });

  const session: MpSessionUser = {
    token: data.access_token,
    userName: data.user.name,
    tenantId: data.tenant.id,
    tenantName: data.tenant.name,
    walletBalance: `¥${Number(data.wallet_balance).toFixed(2)}`,
    theme: getMpAuth()?.theme ?? 'light',
  };
  wx.setStorageSync(STORAGE_KEY, session);
  return session;
}

export function setMpTheme(theme: 'light' | 'dark'): void {
  const cur = getMpAuth();
  if (cur) {
    cur.theme = theme;
    wx.setStorageSync(STORAGE_KEY, cur);
  }
  wx.setStorageSync('aether.mp.theme', theme);
}

export function getMpTheme(): 'light' | 'dark' {
  return (wx.getStorageSync('aether.mp.theme') as 'light' | 'dark') || 'light';
}

export async function logoutMp(): Promise<void> {
  const cur = getMpAuth();
  wx.removeStorageSync(STORAGE_KEY);
  if (cur?.token) {
    try {
      await mpRequest('/api/v1/auth/logout', { method: 'POST', token: cur.token });
    } catch {
      // ignore network error on sign-out
    }
  }
}
