import i18n from '@/i18n';

export interface ApiEnvelope<T> {
  code: number;
  err_key?: string;
  params?: Record<string, unknown>;
  message?: string;
  data: T;
}

export interface PageResult<T> {
  list: T[];
  total: number;
  page: number;
  page_size: number;
}

export class HubApiError extends Error {
  readonly code: number;
  readonly errKey: string;
  readonly params?: Record<string, unknown>;

  constructor(code: number, errKey: string, fallbackMessage: string, params?: Record<string, unknown>) {
    const localized = i18n.exists(errKey)
      ? params
        ? String(i18n.t(errKey, params))
        : String(i18n.t(errKey))
      : fallbackMessage;
    super(localized);
    this.code = code;
    this.errKey = errKey;
    this.params = params;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  tenantId?: string;
  accessToken?: string | null;
  signal?: AbortSignal;
}

export interface RealtimeStreamItem {
  id: string;
  type: string;
  status?: string;
  source_kind?: string;
  source_label?: string;
  name?: string;
  title?: string;
  arguments?: string;
  output?: string;
  error?: string;
  duration_ms?: number;
  produced_files?: Array<{
    path: string;
    name: string;
    ext: string;
    size_bytes: number;
    size_label: string;
    signed_url?: string;
  }>;
}

export interface RealtimeConfirmPrompt {
  ticket_id: string;
  target_kind: string;
  target_name: string;
  tool_name: string;
  risk_level: 'high' | 'medium' | 'low';
  summary: string;
  args_preview: string;
  arguments?: Record<string, unknown>;
  timeout_sec: number;
}

export interface RealtimeAskPrompt {
  ask_id: string;
  title: string;
  subtitle?: string;
  questions: Array<{
    id: string;
    question: string;
    multi_select?: boolean;
    options: Array<{ value: string; label: string }>;
  }>;
  timeout_sec: number;
}

export interface RealtimeDeliverableNotice {
  file_id: string;
  dossier_id?: string;
  name: string;
  ext: string;
  size_bytes: number;
  size_label: string;
  signed_url: string;
}

export interface RealtimeStreamFrame {
  channel: string;
  trace_id: string;
  stream_id: string;
  session_id: string;
  sequence_number: number;
  type: string;
  item_id?: string;
  delta?: string;
  text?: string;
  duration_ms?: number;
  item?: RealtimeStreamItem;
  confirm?: RealtimeConfirmPrompt;
  ask?: RealtimeAskPrompt;
  deliverable?: RealtimeDeliverableNotice;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notifyUnauthorizedIfNeeded(httpStatus: number, bizCode?: number, path?: string) {
  if (path?.includes('/auth/login')) return;
  if (httpStatus === 401 || bizCode === 40100) {
    localStorage.removeItem('aether.access_token');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aether:unauthorized'));
    }
  }
}

function buildAuthHeaders(opts: { body?: unknown; accessToken?: string | null; tenantId?: string; accept?: string }) {
  const headers = new Headers({
    Accept: opts.accept ?? 'application/json',
    'X-Request-Id': `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
  });
  if (opts.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (opts.accessToken) {
    headers.set('Authorization', `Bearer ${opts.accessToken}`);
  }
  if (opts.tenantId && UUID_RE.test(opts.tenantId.trim())) {
    headers.set('X-Tenant-Id', opts.tenantId.trim());
  }
  return headers;
}

// Single HTTP/SSE transport gateway for Web. Direct `fetch`/`axios` outside this file is blocked by ESLint.
export async function hubRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers = buildAuthHeaders(opts);

  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch {
    throw new HubApiError(0, 'err.network', 'Network error');
  }

  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.code !== 0) {
    notifyUnauthorizedIfNeeded(res.status, payload.code, path);
    throw new HubApiError(
      payload.code ?? res.status,
      payload.err_key ?? 'err.internal',
      payload.message ?? 'Request failed',
      payload.params,
    );
  }
  return payload.data;
}

export interface DownloadResult {
  blob: Blob;
  filename: string;
}

function filenameFromDisposition(value: string): string {
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(value);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      // Fall back to the plain filename parameter.
    }
  }
  const quoted = /filename="([^"]+)"/i.exec(value);
  if (quoted?.[1]) return quoted[1];
  const bare = /filename=([^;]+)/i.exec(value);
  return bare?.[1]?.trim() || 'download.bin';
}

export async function hubDownload(
  path: string,
  opts: Pick<RequestOptions, 'accessToken' | 'tenantId' | 'signal'> & { accept?: string } = {},
): Promise<DownloadResult> {
  const headers = buildAuthHeaders({
    accessToken: opts.accessToken,
    tenantId: opts.tenantId,
    accept: opts.accept ?? 'application/octet-stream',
  });
  let res: Response;
  try {
    res = await fetch(path, { method: 'GET', headers, signal: opts.signal });
  } catch {
    throw new HubApiError(0, 'err.network', 'Network error');
  }
  if (!res.ok) {
    let payload: Partial<ApiEnvelope<unknown>> = {};
    try {
      payload = (await res.json()) as ApiEnvelope<unknown>;
    } catch {
      // Binary failures may not have a JSON body.
    }
    notifyUnauthorizedIfNeeded(res.status, payload.code, path);
    throw new HubApiError(
      payload.code ?? res.status,
      payload.err_key ?? 'err.internal',
      payload.message ?? 'Download failed',
      payload.params,
    );
  }
  return {
    blob: await res.blob(),
    filename: filenameFromDisposition(res.headers.get('Content-Disposition') ?? ''),
  };
}

export async function hubUploadFile<T>(
  path: string,
  formData: FormData,
  opts: { accessToken?: string | null; tenantId?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers = buildAuthHeaders({
    accessToken: opts.accessToken,
    tenantId: opts.tenantId,
  });

  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers,
      body: formData,
      signal: opts.signal,
    });
  } catch {
    throw new HubApiError(0, 'err.network', 'Network error');
  }

  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.code !== 0) {
    notifyUnauthorizedIfNeeded(res.status, payload.code, path);
    throw new HubApiError(
      payload.code ?? res.status,
      payload.err_key ?? 'err.internal',
      payload.message ?? 'Upload failed',
      payload.params,
    );
  }
  return payload.data;
}

export async function hubFetchSignedJson<T>(signedUrl: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(signedUrl, { method: 'GET', signal });
  } catch {
    throw new HubApiError(0, 'err.network', 'Network error');
  }
  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.code !== 0) {
    throw new HubApiError(
      payload.code ?? res.status,
      payload.err_key ?? 'err.internal',
      payload.message ?? 'Preview request failed',
      payload.params,
    );
  }
  return payload.data;
}

export interface StreamResponsesOptions<Frame = RealtimeStreamFrame> {
  body: Record<string, unknown>;
  accessToken: string;
  tenantId?: string;
  signal?: AbortSignal;
  onFrame: (frame: Frame) => void;
}

export async function hubStreamResponses(opts: StreamResponsesOptions): Promise<void> {
  return hubEventStream('/api/v1/responses', opts);
}

export async function hubEventStream<Frame>(path: string, opts: StreamResponsesOptions<Frame>): Promise<void> {
  const headers = buildAuthHeaders({
    body: opts.body,
    accessToken: opts.accessToken,
    tenantId: opts.tenantId,
    accept: 'text/event-stream',
  });

  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch {
    throw new HubApiError(0, 'err.network', 'Network error');
  }

  if (!res.ok || !res.body) {
    let errPayload: Partial<ApiEnvelope<unknown>> = {};
    try {
      errPayload = (await res.json()) as Partial<ApiEnvelope<unknown>>;
    } catch {
      // ignore non-json body
    }
    notifyUnauthorizedIfNeeded(res.status, errPayload.code, path);
    throw new HubApiError(
      errPayload.code ?? res.status,
      errPayload.err_key ?? 'err.internal',
      errPayload.message ?? `HTTP ${res.status}`,
      errPayload.params,
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const blocks = (buffer + decoder.decode(value, { stream: true })).split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n').trim();
        if (data && data !== '[DONE]') opts.onFrame(JSON.parse(data) as Frame);
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof HubApiError) throw error;
    throw new HubApiError(0, 'err.network', 'Network error');
  } finally {
    reader.releaseLock();
  }
}
