import { t } from '../i18n/index';

export const HUB_BASE_URL = 'http://127.0.0.1:8080';

export interface MpApiEnvelope<T> {
  code: number;
  err_key?: string;
  params?: Record<string, string | number>;
  message?: string;
  data: T;
}

export interface MpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  data?: Record<string, unknown>;
  token?: string;
  tenantId?: string;
}

function makeReqId(): string {
  return `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// Sole HTTPS gateway for WeChat Mini Program (direct wx.request elsewhere is blocked by CI lint).
export class MpApiError extends Error {
  readonly errKey: string;

  constructor(errKey: string, message: string) {
    super(message);
    this.errKey = errKey;
  }
}

export function mpRequest<T>(path: string, opts: MpRequestOptions = {}): Promise<T> {
  const header: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-Request-Id': makeReqId(),
  };
  if (opts.token) {
    header.Authorization = `Bearer ${opts.token}`;
  }
  if (opts.tenantId) {
    header['X-Tenant-Id'] = opts.tenantId;
  }

  return new Promise<T>((resolve, reject) => {
    wx.request({
      url: `${HUB_BASE_URL}${path}`,
      method: opts.method ?? 'GET',
      data: opts.data,
      header,
      success(res) {
        const body = res.data as MpApiEnvelope<T>;
        if (res.statusCode >= 200 && res.statusCode < 300 && body && body.code === 0) {
          resolve(body.data);
          return;
        }
        const errKey = body?.err_key ?? 'err.internal';
        const localized = t(errKey, body?.params);
        reject(new MpApiError(errKey, localized !== errKey ? localized : (body?.message ?? t('err.internal'))));
      },
      fail() {
        reject(new Error(t('err.network')));
      },
    });
  });
}

export function mpUploadFile<T>(
  path: string,
  filePath: string,
  token: string,
  tenantId?: string,
  fieldName = 'file',
): Promise<T> {
  const header: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    'X-Request-Id': makeReqId(),
  };
  if (tenantId) {
    header['X-Tenant-Id'] = tenantId;
  }

  return new Promise<T>((resolve, reject) => {
    wx.uploadFile({
      url: `${HUB_BASE_URL}${path}`,
      filePath,
      name: fieldName,
      header,
      success(res) {
        let body: MpApiEnvelope<T> | null = null;
        try {
          body = JSON.parse(String(res.data)) as MpApiEnvelope<T>;
        } catch {
          body = null;
        }
        if (res.statusCode >= 200 && res.statusCode < 300 && body && body.code === 0) {
          resolve(body.data);
          return;
        }
        const errKey = body?.err_key ?? 'err.internal';
        const localized = t(errKey, body?.params);
        reject(new Error(localized !== errKey ? localized : (body?.message ?? t('err.internal'))));
      },
      fail() {
        reject(new Error(t('err.network')));
      },
    });
  });
}

export function mpDownloadFile(
  path: string,
  token: string,
  tenantId?: string,
  accept = 'application/octet-stream',
): Promise<string> {
  const header: Record<string, string> = {
    Accept: accept,
    Authorization: `Bearer ${token}`,
    'X-Request-Id': makeReqId(),
  };
  if (tenantId) {
    header['X-Tenant-Id'] = tenantId;
  }
  return new Promise<string>((resolve, reject) => {
    wx.downloadFile({
      url: `${HUB_BASE_URL}${path}`,
      header,
      success(res) {
        if (res.statusCode === 200 && res.tempFilePath) {
          resolve(res.tempFilePath);
          return;
        }
        reject(new Error(t('err.network')));
      },
      fail() {
        reject(new Error(t('err.network')));
      },
    });
  });
}

// Stream OpenAI Responses SSE frames over WeChat chunked transfer (`enableChunked: true`)
export function mpStreamResponses(
  token: string,
  payload: Record<string, unknown>,
  onDelta: (delta: string) => void,
  onDone: (meta?: { session_id?: string; wallet_balance?: string }) => void,
  onError: (msg: string) => void,
): WechatMiniprogram.RequestTask {
  let carry = '';
  const task = wx.request({
    url: `${HUB_BASE_URL}/api/v1/responses`,
    method: 'POST',
    enableChunked: true,
    header: {
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Request-Id': makeReqId(),
    },
    data: payload,
    success() {
      onDone();
    },
    fail() {
      onError(t('err.network'));
    },
  });

  task.onChunkReceived((res) => {
    const uint8 = new Uint8Array(res.data);
    let chunkStr = '';
    for (let i = 0; i < uint8.length; i += 1) {
      chunkStr += String.fromCharCode(uint8[i]);
    }
    try {
      chunkStr = decodeURIComponent(escape(chunkStr));
    } catch {
      // keep raw ascii
    }
    carry += chunkStr;
    let idx = carry.indexOf('\n\n');
    while (idx !== -1) {
      const block = carry.slice(0, idx);
      carry = carry.slice(idx + 2);
      for (const line of block.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          const rawJson = trimmed.slice(5).trim();
          try {
            const frame = JSON.parse(rawJson) as { type: string; delta?: string };
            if (frame.type === 'response.output_text.delta' && frame.delta) {
              onDelta(frame.delta);
            } else if (frame.type === 'response.completed' && frame.delta) {
              const meta = JSON.parse(frame.delta) as { session_id?: string; wallet_balance?: string };
              onDone(meta);
            }
          } catch {
            // ignore partial frame
          }
        }
      }
      idx = carry.indexOf('\n\n');
    }
  });

  return task;
}

// Download short-lived HMAC signed dossier URL (zero JWT in URL) & open or forward natively in WeChat
export function previewOrForwardDossier(signedPath: string, fileName: string, mode: 'preview' | 'forward'): void {
  wx.downloadFile({
    url: `${HUB_BASE_URL}${signedPath}`,
    success(res) {
      if (res.statusCode !== 200) return;
      if (mode === 'forward') {
        wx.shareFileMessage({
          filePath: res.tempFilePath,
          fileName,
        });
      } else {
        wx.openDocument({
          filePath: res.tempFilePath,
          showMenu: true,
        });
      }
    },
  });
}
