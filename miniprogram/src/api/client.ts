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
  let meta: { session_id?: string; wallet_balance?: string } | undefined;
  return mpEventStream<{ type: string; delta?: string }>('/api/v1/responses', token, '', payload, frame => {
    if (frame.type === 'response.output_text.delta' && frame.delta) onDelta(frame.delta);
    if (frame.type === 'response.completed' && frame.delta) meta = JSON.parse(frame.delta);
  }, () => onDone(meta), error => onError(error.message));
}

export function mpEventStream<Frame>(path: string, token: string, tenant: string, payload: Record<string, unknown>,
  onFrame: (event: Frame) => void, onDone: () => void, onError: (error: Error) => void): WechatMiniprogram.RequestTask {
  let carry = '';
  let received = false;
  let failed = false;
  function fail(error: unknown) {
    if (!failed) onError(error instanceof MpApiError ? error : new Error(t('err.network')));
    failed = true;
  }
  function consume(data: ArrayBuffer | string) {
    if (failed) return;
    if (typeof data === 'string') carry += unescape(encodeURIComponent(data));
    else {
      const bytes = new Uint8Array(data);
      for (let index = 0; index < bytes.length; index++) carry += String.fromCharCode(bytes[index]);
    }
    const blocks = carry.split(/\r?\n\r?\n/);
    carry = blocks.pop() ?? '';
    for (const block of blocks) {
      const json = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
      if (json && json !== '[DONE]') onFrame(JSON.parse(decodeURIComponent(escape(json))) as Frame);
    }
  }
  const task = wx.request({
    url: `${HUB_BASE_URL}${path}`,
    method: 'POST',
    enableChunked: true,
    timeout: 300000,
    responseType: 'arraybuffer',
    dataType: 'text',
    header: {
      ...(tenant ? { 'X-Tenant-Id': tenant } : {}),
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Request-Id': makeReqId(),
    },
    data: payload,
    success(res) {
      if (failed) return;
      try {
        if (!received && res.data) consume(res.data as ArrayBuffer | string);
        if (res.statusCode !== 200 || carry.trim().startsWith('{')) {
          const body = JSON.parse(decodeURIComponent(escape(carry))) as MpApiEnvelope<unknown>;
          const key = body.err_key ?? 'err.internal';
          const message = t(key, body.params);
          throw new MpApiError(key, message === key ? t('err.internal') : message);
        }
        onDone();
      } catch (error) { fail(error); }
    },
    fail,
  });

  task.onChunkReceived((res) => {
    received = true;
    try {
      consume(res.data);
    } catch (error) {
      fail(error);
      task.abort();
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
