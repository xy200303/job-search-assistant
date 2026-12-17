import i18n from '@/i18n';
import { BRAND } from '../../../shared/brand';
import { createTraceId } from '../../../shared/ids';
import type { ClientRealtimeFrame } from '../../../shared/protocol';

export interface ApiEnvelope<T> {
  code: number;
  err_key?: string;
  message?: string;
  data: T;
}

// Sole HTTP/SSE gateway for Desktop renderer. Direct fetch/axios elsewhere is blocked by ESLint.
export async function desktopHubRequest<T>(
  path: string,
  accessToken?: string | null,
  signal?: AbortSignal,
  method: 'GET' | 'POST' = 'GET',
  reqBody?: unknown,
): Promise<T> {
  const headers = new Headers({
    Accept: 'application/json',
    'X-Request-Id': createTraceId('req'),
  });
  if (reqBody !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  let res: Response;
  try {
    res = await fetch(`${BRAND.defaultHubUrl}${path}`, {
      method,
      headers,
      body: reqBody !== undefined ? JSON.stringify(reqBody) : undefined,
      signal,
    });
  } catch {
    throw new Error(String(i18n.t('err.network')));
  }
  const body = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || body.code !== 0) {
    const key = body.err_key ?? 'err.internal';
    throw new Error(i18n.exists(key) ? String(i18n.t(key)) : (body.message ?? 'Error'));
  }
  return body.data;
}

export async function desktopLogin(phone: string, password: string): Promise<string> {
  const res = await desktopHubRequest<{ access_token: string }>(
    '/api/v1/auth/login',
    null,
    undefined,
    'POST',
    { phone, password, channel: 'desktop' },
  );
  return res.access_token;
}

export async function desktopRegister(payload: {
  phone: string;
  name: string;
  password: string;
  company_name?: string;
}): Promise<string> {
  const res = await desktopHubRequest<{ access_token: string }>(
    '/api/v1/auth/register',
    null,
    undefined,
    'POST',
    { ...payload, channel: 'desktop' },
  );
  return res.access_token;
}

export async function desktopStreamResponses(
  accessToken: string,
  payload: Record<string, unknown>,
  onFrame: (frame: ClientRealtimeFrame) => void,
): Promise<void> {
  const res = await fetch(`${BRAND.defaultHubUrl}/api/v1/responses`, {
    method: 'POST',
    headers: {
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'X-Request-Id': createTraceId('req'),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n\n');
    while (idx !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      for (const line of chunk.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          const jsonStr = trimmed.slice(5).trim();
          if (jsonStr && jsonStr !== '[DONE]') {
            try {
              onFrame(JSON.parse(jsonStr) as ClientRealtimeFrame);
            } catch {
              // ignore
            }
          }
        }
      }
      idx = buffer.indexOf('\n\n');
    }
  }
}
