import {
  hubFetchSignedJson,
  hubRequest,
  hubStreamResponses,
  hubUploadFile,
  type RealtimeStreamFrame,
} from '@/api/client';

export interface UploadedFileDTO {
  file_id: string;
  dossier_id?: string;
  path?: string;
  name: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  size_label: string;
  storage_driver: string;
  signed_url: string;
}

export interface SandboxUploadedFileDTO {
  path: string;
  name: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  size_label: string;
  is_dir?: boolean;
  signed_url?: string;
}

export interface SpreadsheetPreviewDTO {
  sheets: Array<{
    name: string;
    headers: string[];
    rows: string[][];
    total_rows: number;
  }>;
}

export interface TextPreviewDTO {
  name: string;
  ext: string;
  text: string;
  truncated: boolean;
}

export interface AuthUserDTO {
  id: string;
  phone: string;
  name: string;
  locale: string;
  org_name: string;
  post_name: string;
  is_super_admin: boolean;
  role_codes: string[];
  permissions: string[];
}

export interface AuthTenantDTO {
  id: string;
  code: string;
  name: string;
  plan_code: string;
  status: string;
}

export interface LoginResponseDTO {
  access_token: string;
  expires_in: number;
  user: AuthUserDTO;
  tenant: AuthTenantDTO;
  wallet_balance: string;
  multi_tenant: boolean;
}

export interface MeResponseDTO {
  user: AuthUserDTO;
  tenant: AuthTenantDTO;
  tenants?: AuthTenantDTO[];
  wallet_balance: string;
  multi_tenant: boolean;
}

export interface ProjectDTO {
  id: string;
  name: string;
  description: string;
  local_mount_path?: string | null;
  updated_at: string;
}

export interface SessionDTO {
  id: string;
  project_id?: string | null;
  title: string;
  pinned: boolean;
  source_kind: 'chat' | 'event' | 'scheduler';
  bound_local_dir?: {
    deviceId: string;
    deviceName: { zh: string; en: string };
    path: string;
  } | null;
  pending_queue?: unknown[];
  updated_at: string;
  messages: Array<{
    id: string;
    role: 'user' | 'assistant';
    items: Array<Record<string, unknown>>;
    usage?: { total_tokens?: number };
    created_at: string;
  }>;
}

export interface ConnectorDiscoveredToolDTO {
  name: string;
  title?: string;
  description: string;
  read_only: boolean;
}

export interface ConnectorDTO {
  id: string;
  code: string;
  name: string;
  source_type: 'builtin' | 'external';
  target_system_url: string;
  user_auth_mode: 'none' | 'password' | 'sms_otp' | 'password_or_sms';
  auth_scopes: Array<{ zh: string; en: string }>;
  discovered_tools?: ConnectorDiscoveredToolDTO[];
  my_credential?: {
    method: 'password' | 'sms_otp';
    account_mask: string;
    status: 'valid' | 'expired';
    bound_at: string;
  } | null;
  role_policies?: Record<string, 'allow' | 'read_only' | 'deny'>;
  endpoint_url: string;
  transport: string;
  has_mcp: boolean;
  has_event_stream: boolean;
  event_action_mode: 'agent_triage' | 'notify_only' | 'auto_workflow';
  event_window_sec: number;
  tools_count: number;
  avg_latency_ms: number;
  is_builtin: boolean;
  enabled: boolean;
}

export interface ConnectorProbeResultDTO {
  ok: boolean;
  latency_ms: number;
  tools_count: number;
  server_info?: string;
  tools: ConnectorDiscoveredToolDTO[];
  error?: string;
}

export interface DossierDTO {
  id: string;
  file_id: string;
  session_id?: string | null;
  project_name: string;
  source_kind: 'chat' | 'scheduler' | 'event';
  file_name: string;
  ext: 'PDF' | 'DOCX' | 'XLSX' | 'PPTX' | string;
  size_label: string;
  storage_driver: 'cos' | 'local';
  signed_url: string;
  created_at: string;
}

export interface AssistantChannelDTO {
  id: string;
  channel_type: 'wecom' | 'wechat_mp' | 'wechat_bot';
  name: string;
  external_id: string;
  scope_label: string;
  status: 'connected' | 'paused';
  today_pushed: number;
  has_webhook?: boolean;
}

export interface AssistantPushPolicyDTO {
  alert_push: boolean;
  report_push: boolean;
  quiet_hours: boolean;
}

export interface ScheduledTaskDTO {
  id: string;
  name: string;
  cron_expr: string;
  prompt: string;
  deliver_wechat: boolean;
  save_dossier: boolean;
  enabled: boolean;
  last_run?: string;
  next_run: string;
}

export interface ScheduledTaskRunDTO {
  id: string;
  task_id: string;
  session_id?: string | null;
  status: 'running' | 'succeeded' | 'failed';
  summary_text: string;
  delivered_wechat: boolean;
  dossier_file_ids: string[];
  error_message?: string;
  started_at: string;
  finished_at?: string;
  duration_sec: number;
}

export interface EventInboxItemDTO {
  id: string;
  source_code: string;
  event_type: string;
  severity: 'critical' | 'warning' | 'info' | string;
  entity_name?: string;
  summary: string;
  status: string;
  triage_session_id?: string | null;
  occurred_at: string;
}

export interface PublicAuthConfigDTO {
  multi_tenant: boolean;
  register_enabled: boolean;
  allow_create_tenant: boolean;
  sms_login_enabled: boolean;
  wechat_login_enabled: boolean;
  wechat_configured: boolean;
  wechat_app_id: string;
  wechat_redirect_uri: string;
}

export interface AdminAuthSettingsDTO {
  register_enabled: boolean;
  allow_create_tenant: boolean;
  sms_login_enabled: boolean;
  sms_env_configured: boolean;
  wechat_login_enabled: boolean;
  wechat_configured: boolean;
  wechat_app_id_masked: string;
  wechat_app_configured: boolean;
  wechat_app_app_id_masked: string;
  wechat_redirect_uri: string;
}

export interface WeChatQRCodeDTO {
  enabled: boolean;
  configured: boolean;
  state: string;
  app_id: string;
  redirect_uri: string;
  authorize_url: string;
}

export interface WeChatCallbackResultDTO {
  bound: boolean;
  bind_ticket?: string;
  nickname?: string;
  login?: LoginResponseDTO;
}

export const hubApi = {
  fetchPublicAuthConfig: () =>
    hubRequest<PublicAuthConfigDTO>('/api/v1/auth/public-config'),

  loginPassword: (phone: string, password: string) =>
    hubRequest<LoginResponseDTO>('/api/v1/auth/login', {
      method: 'POST',
      body: { phone, password, channel: 'web' },
    }),

  sendSmsCode: (phone: string) =>
    hubRequest<{ cooldown_seconds: number }>('/api/v1/auth/sms/send', {
      method: 'POST',
      body: { phone },
    }),

  loginBySms: (phone: string, code: string) =>
    hubRequest<LoginResponseDTO>('/api/v1/auth/login/sms', {
      method: 'POST',
      body: { phone, code, channel: 'web' },
    }),

  registerAccount: (payload: {
    phone: string;
    name: string;
    password: string;
    company_name?: string;
    wechat_bind_ticket?: string;
  }) =>
    hubRequest<LoginResponseDTO>('/api/v1/auth/register', {
      method: 'POST',
      body: { ...payload, channel: 'web' },
    }),

  fetchWeChatQRCode: (redirectUri: string) =>
    hubRequest<WeChatQRCodeDTO>(`/api/v1/auth/wechat/qrcode?redirect_uri=${encodeURIComponent(redirectUri)}`),

  exchangeWeChatCallback: (code: string, state: string) =>
    hubRequest<WeChatCallbackResultDTO>('/api/v1/auth/wechat/callback', {
      method: 'POST',
      body: { code, state, channel: 'web' },
    }),

  bindWeChatAccount: (payload: { bind_ticket: string; phone: string; password: string }) =>
    hubRequest<LoginResponseDTO>('/api/v1/auth/wechat/bind', {
      method: 'POST',
      body: { ...payload, channel: 'web' },
    }),

  getAdminAuthSettings: (accessToken: string, scope: 'platform' | 'tenant', tenantId?: string) =>
    hubRequest<AdminAuthSettingsDTO>(`/api/v1/admin/auth-settings?scope=${scope}`, {
      accessToken,
      tenantId,
    }),

  updateAdminAuthSettings: (
    accessToken: string,
    payload: {
      register_enabled?: boolean;
      allow_create_tenant?: boolean;
      sms_login_enabled?: boolean;
      wechat_login_enabled?: boolean;
    },
    tenantId?: string,
  ) =>
    hubRequest<AdminAuthSettingsDTO>('/api/v1/admin/auth-settings', {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  fetchMe: (accessToken: string, tenantId?: string) =>
    hubRequest<MeResponseDTO>('/api/v1/auth/me', { accessToken, tenantId }),

  updateLocale: (accessToken: string, locale: string) =>
    hubRequest<{ locale: string }>('/api/v1/auth/locale', {
      method: 'PATCH',
      accessToken,
      body: { locale },
    }),

  logout: (accessToken: string) =>
    hubRequest<{ logged_out: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
      accessToken,
    }),

  listProjects: (accessToken: string, tenantId?: string) =>
    hubRequest<ProjectDTO[]>('/api/v1/projects', { accessToken, tenantId }),

  createProject: (accessToken: string, name: string, localMountPath?: string, tenantId?: string) =>
    hubRequest<{ id: string; name: string; local_mount_path: string }>('/api/v1/projects', {
      method: 'POST',
      accessToken,
      tenantId,
      body: { name, local_mount_path: localMountPath ?? '' },
    }),

  updateProject: (accessToken: string, id: string, name: string, localMountPath?: string, tenantId?: string) =>
    hubRequest<{ updated: boolean }>(`/api/v1/projects/${id}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: { name, local_mount_path: localMountPath ?? '' },
    }),

  listSessions: (accessToken: string, tenantId?: string) =>
    hubRequest<SessionDTO[]>('/api/v1/sessions', { accessToken, tenantId }),

  patchSession: (accessToken: string, id: string, body: Record<string, unknown>, tenantId?: string) =>
    hubRequest<{ updated: boolean }>(`/api/v1/sessions/${id}`, {
      method: 'PATCH',
      accessToken,
      tenantId,
      body,
    }),

  deleteSession: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  resolveSessionAction: (
    accessToken: string,
    sessionId: string,
    actionId: string,
    body: {
      kind: 'confirm' | 'ask';
      decision?: 'approved' | 'rejected';
      remember?: boolean;
      note?: string;
      cancelled?: boolean;
      answers?: Record<string, string>;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ resolved: boolean }>(
      `/api/v1/sessions/${encodeURIComponent(sessionId)}/actions/${encodeURIComponent(actionId)}/resolve`,
      {
        method: 'POST',
        accessToken,
        tenantId,
        body,
      },
    ),

  streamChat: (
    accessToken: string,
    body: Record<string, unknown>,
    onFrame: (frame: RealtimeStreamFrame) => void,
    tenantId?: string,
    signal?: AbortSignal,
  ) =>
    hubStreamResponses({
      accessToken,
      tenantId,
      body,
      signal,
      onFrame,
    }),

  listConnectors: (accessToken: string, tenantId?: string) =>
    hubRequest<ConnectorDTO[]>('/api/v1/connectors', { accessToken, tenantId }),

  toggleConnector: (accessToken: string, id: string, enabled: boolean, tenantId?: string) =>
    hubRequest<{ id: string; enabled: boolean }>(`/api/v1/connectors/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      accessToken,
      tenantId,
      body: { enabled },
    }),

  probeConnector: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<ConnectorProbeResultDTO>(`/api/v1/connectors/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
      accessToken,
      tenantId,
    }),

  deleteConnector: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/connectors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listEventInbox: (accessToken: string, tenantId?: string) =>
    hubRequest<EventInboxItemDTO[]>('/api/v1/events/inbox', { accessToken, tenantId }),

  simulateEvent: (
    accessToken: string,
    payload?: {
      source_code?: string;
      event_type?: string;
      severity?: string;
      entity_name?: string;
      summary?: string;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ event_id: string; status: string; action_mode: string }>('/api/v1/events/simulate', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload ?? {},
    }),

  bindConnectorCred: (
    accessToken: string,
    code: string,
    method: 'password' | 'sms_otp',
    account: string,
    secret: string,
    tenantId?: string,
  ) =>
    hubRequest<{ method: 'password' | 'sms_otp'; account_mask: string; status: 'valid'; bound_at: string }>(
      `/api/v1/connectors/${encodeURIComponent(code)}/credentials`,
      {
        method: 'POST',
        accessToken,
        tenantId,
        body: { method, account, secret },
      },
    ),

  unbindConnectorCred: (accessToken: string, code: string, tenantId?: string) =>
    hubRequest<{ unbound: boolean }>(`/api/v1/connectors/${encodeURIComponent(code)}/credentials`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listDossiers: (accessToken: string, tenantId?: string) =>
    hubRequest<DossierDTO[]>('/api/v1/dossier/files', { accessToken, tenantId }),

  deleteDossier: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/dossier/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  uploadSandboxFile: (accessToken: string, file: File, tenantId?: string) => {
    const form = new FormData();
    form.append('file', file);
    return hubUploadFile<SandboxUploadedFileDTO>('/api/v1/sandbox/files', form, {
      accessToken,
      tenantId,
    });
  },

  archiveToDossier: (
    accessToken: string,
    payload: {
      file_id?: string;
      sandbox_path?: string;
      project_id?: string;
      session_id?: string;
      file_name?: string;
    },
    tenantId?: string,
  ) =>
    hubRequest<DossierDTO>('/api/v1/dossier/archive', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  uploadWorkspaceFile: (
    accessToken: string,
    file: File,
    opts?: {
      scene?: 'agent_input' | 'dossier';
      projectId?: string;
      sessionId?: string | null;
      promoteDossier?: boolean;
    },
    tenantId?: string,
  ) => {
    const form = new FormData();
    form.append('file', file);
    if (opts?.scene) form.append('scene', opts.scene);
    if (opts?.projectId && opts.projectId !== '__default__') {
      form.append('project_id', opts.projectId);
    }
    if (opts?.sessionId && !opts.sessionId.startsWith('sess_')) {
      form.append('session_id', opts.sessionId);
    }
    if (opts?.promoteDossier) {
      form.append('promote_dossier', 'true');
    }
    return hubUploadFile<UploadedFileDTO>('/api/v1/files/upload', form, { accessToken, tenantId });
  },

  fetchSpreadsheetPreview: (signedUrl: string, signal?: AbortSignal) => {
    const sep = signedUrl.includes('?') ? '&' : '?';
    return hubFetchSignedJson<SpreadsheetPreviewDTO>(`${signedUrl}${sep}format=sheet_json`, signal);
  },

  fetchTextPreview: (signedUrl: string, signal?: AbortSignal) => {
    const sep = signedUrl.includes('?') ? '&' : '?';
    return hubFetchSignedJson<TextPreviewDTO>(`${signedUrl}${sep}format=text`, signal);
  },

  listAssistantChannels: (accessToken: string, tenantId?: string) =>
    hubRequest<AssistantChannelDTO[]>('/api/v1/assistants/channels', { accessToken, tenantId }),

  createAssistantChannel: (
    accessToken: string,
    payload: {
      channel_type?: string;
      name: string;
      webhook_url: string;
      scope_label?: string;
      verify_now?: boolean;
    },
    tenantId?: string,
  ) =>
    hubRequest<AssistantChannelDTO>('/api/v1/assistants/channels', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  toggleAssistantChannel: (accessToken: string, id: string, status: 'connected' | 'paused', tenantId?: string) =>
    hubRequest<{ status: string }>(`/api/v1/assistants/channels/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      accessToken,
      tenantId,
      body: { status },
    }),

  testAssistantChannel: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ ok: boolean; simulated: boolean; today_pushed: number }>(
      `/api/v1/assistants/channels/${encodeURIComponent(id)}/test`,
      {
        method: 'POST',
        accessToken,
        tenantId,
      },
    ),

  deleteAssistantChannel: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/assistants/channels/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  getAssistantPolicies: (accessToken: string, tenantId?: string) =>
    hubRequest<AssistantPushPolicyDTO>('/api/v1/assistants/policies', {
      accessToken,
      tenantId,
    }),

  updateAssistantPolicies: (
    accessToken: string,
    payload: AssistantPushPolicyDTO,
    tenantId?: string,
  ) =>
    hubRequest<AssistantPushPolicyDTO>('/api/v1/assistants/policies', {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  listScheduledTasks: (accessToken: string, tenantId?: string) =>
    hubRequest<ScheduledTaskDTO[]>('/api/v1/scheduled-tasks', { accessToken, tenantId }),

  createScheduledTask: (
    accessToken: string,
    payload: { name: string; cron_expr: string; prompt: string; deliver_wechat: boolean; save_dossier: boolean },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string; next_run: string }>('/api/v1/scheduled-tasks', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  toggleScheduledTask: (accessToken: string, id: string, enabled: boolean, tenantId?: string) =>
    hubRequest<{ enabled: boolean; next_run?: string }>(`/api/v1/scheduled-tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      accessToken,
      tenantId,
      body: { enabled },
    }),

  deleteScheduledTask: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/scheduled-tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  runScheduledTaskNow: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<ScheduledTaskRunDTO>(`/api/v1/scheduled-tasks/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      accessToken,
      tenantId,
    }),

  listScheduledTaskRuns: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<ScheduledTaskRunDTO[]>(`/api/v1/scheduled-tasks/${encodeURIComponent(id)}/runs`, {
      accessToken,
      tenantId,
    }),

  // ---- Admin & Platform Console APIs ----

  getDashboardSummary: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      today_spend: string;
      month_spend: string;
      wallet_balance: string;
      active_connectors: number;
      online_devices: number;
      coalesce_rate_pct: string;
    }>('/api/v1/admin/dashboard/summary', { accessToken, tenantId }),

  getWalletSummary: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      balance: string;
      frozen: string;
      today_spend: string;
      month_spend: string;
    }>('/api/v1/admin/billing/wallet', { accessToken, tenantId }),

  listWalletLedger: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        change_type: string;
        amount: string;
        balance_after: string;
        remark: string;
        created_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/billing/ledger?page=1&page_size=100', { accessToken, tenantId }),

  listUsageLogs: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        client_kind: 'web' | 'desktop' | 'app' | 'event' | 'scheduler';
        model_code: string;
        prompt_tokens: number;
        completion_tokens: number;
        cached_tokens: number;
        cost_yuan: string;
        sale_points: string;
        latency_ms: number;
        status: string;
        created_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/billing/usage-logs?page=1&page_size=100', { accessToken, tenantId }),

  listQuotas: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        scope_type: 'org' | 'role' | 'user';
        scope_id: string;
        scope_name: string;
        monthly_limit: string;
        used_this_month?: string;
        enabled: boolean;
      }>;
    }>('/api/v1/admin/billing/quotas', { accessToken, tenantId }),

  upsertQuota: (
    accessToken: string,
    payload: { scope_type: string; scope_id: string; monthly_limit: string },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/billing/quotas', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  toggleQuota: (accessToken: string, id: string, enabled: boolean, tenantId?: string) =>
    hubRequest<{ id: string; enabled: boolean }>(`/api/v1/admin/billing/quotas/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      accessToken,
      tenantId,
      body: { enabled },
    }),

  deleteQuota: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/billing/quotas/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listTenants: (accessToken: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        code: string;
        name: string;
        status: 'active' | 'suspended';
        plan_code: string;
        daily_auto_cap: string;
        balance: string;
        created_at: string;
      }>;
    }>('/api/v1/platform/tenants?page=1&page_size=100', { accessToken }),

  createTenant: (
    accessToken: string,
    payload: { code: string; name: string; plan_code: string; daily_auto_cap: string },
  ) =>
    hubRequest<{ id: string }>('/api/v1/platform/tenants', {
      method: 'POST',
      accessToken,
      body: payload,
    }),

  updateTenantStatus: (accessToken: string, id: string, status: 'active' | 'suspended') =>
    hubRequest<{ status: string }>(`/api/v1/platform/tenants/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      accessToken,
      body: { status },
    }),

  updateTenant: (
    accessToken: string,
    id: string,
    payload: { name: string; plan_code: string; daily_auto_cap: string },
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/platform/tenants/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      body: payload,
    }),

  deleteTenant: (accessToken: string, id: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/platform/tenants/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
    }),

  grantTenantWallet: (
    accessToken: string,
    payload: { tenant_id: string; change_type: 'topup' | 'grant'; amount: string; remark?: string },
  ) =>
    hubRequest<{ credited: string }>('/api/v1/platform/wallets/grants', {
      method: 'POST',
      accessToken,
      body: payload,
    }),

  listSysConfigs: (accessToken: string, scope: 'platform' | 'tenant', tenantId?: string) =>
    hubRequest<
      Array<{
        key: string;
        config_group: 'infra' | 'event' | 'security' | 'client' | 'billing';
        default_val: string;
        override_val: string;
        effective_val: string;
        value_type: 'string' | 'int' | 'decimal' | 'bool';
        allow_override: boolean;
        description: string;
      }>
    >(
      scope === 'platform'
        ? '/api/v1/platform/sys-configs?scope=platform'
        : `/api/v1/admin/sys-configs?scope=tenant`,
      { accessToken, tenantId },
    ),

  upsertSysConfigOverride: (
    accessToken: string,
    key: string,
    payload: { value: string; reset?: boolean },
    tenantId?: string,
  ) =>
    hubRequest<{ saved: boolean }>(`/api/v1/admin/sys-configs/${encodeURIComponent(key)}/override`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  upsertPlatformSysConfig: (
    accessToken: string,
    key: string,
    payload: {
      key?: string;
      config_group?: string;
      value?: string;
      value_type?: string;
      allow_override?: boolean;
      description?: string;
    },
  ) =>
    hubRequest<{ saved: boolean }>(`/api/v1/admin/sys-configs/${encodeURIComponent(key)}/baseline`, {
      method: 'PUT',
      accessToken,
      body: payload,
    }),

  deletePlatformSysConfig: (accessToken: string, key: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/sys-configs/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      accessToken,
    }),

  listDictTypes: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        code: string;
        name: string;
        status: string;
        item_count: number;
      }>
    >('/api/v1/admin/dicts/types', { accessToken, tenantId }),

  createDictType: (
    accessToken: string,
    payload: { code: string; name: string; status?: string },
    tenantId?: string,
  ) =>
    hubRequest<{ code: string }>('/api/v1/admin/dicts/types', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateDictType: (
    accessToken: string,
    code: string,
    payload: { name: string; status?: string },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/dicts/types/${encodeURIComponent(code)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteDictType: (accessToken: string, code: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/dicts/types/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listDictItems: (accessToken: string, code: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        label: string;
        value: string;
        sort_order: number;
        tag_color: string;
        is_tenant: boolean;
      }>
    >(`/api/v1/admin/dicts/${encodeURIComponent(code)}/items`, { accessToken, tenantId }),

  createDictItem: (
    accessToken: string,
    code: string,
    payload: { label: string; value: string; sort_order: number; tag_color: string },
    scope: 'platform' | 'tenant' = 'tenant',
    tenantId?: string,
  ) =>
    hubRequest<{ id: string; is_tenant: boolean }>(
      `/api/v1/admin/dicts/${encodeURIComponent(code)}/items?scope=${scope}`,
      {
        method: 'POST',
        accessToken,
        tenantId,
        body: payload,
      },
    ),

  updateDictItem: (
    accessToken: string,
    code: string,
    id: string,
    payload: { label: string; value: string; sort_order: number; tag_color: string },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(
      `/api/v1/admin/dicts/${encodeURIComponent(code)}/items/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        accessToken,
        tenantId,
        body: payload,
      },
    ),

  deleteDictItem: (accessToken: string, code: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(
      `/api/v1/admin/dicts/${encodeURIComponent(code)}/items/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        accessToken,
        tenantId,
      },
    ),

  listOrgUnits: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        parent_id: string | null;
        code: string;
        name: string;
        unit_type: 'group' | 'branch' | 'dept' | 'project';
        sort_order: number;
      }>
    >('/api/v1/admin/org-units', { accessToken, tenantId }),

  createOrgUnit: (
    accessToken: string,
    payload: { parent_id?: string | null; code: string; name: string; unit_type: string; sort_order?: number },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/org-units', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateOrgUnit: (
    accessToken: string,
    id: string,
    payload: { parent_id?: string | null; code: string; name: string; unit_type: string; sort_order?: number },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/org-units/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteOrgUnit: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/org-units/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listPosts: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        code: string;
        name: string;
        sort_order: number;
        status: string;
      }>;
      total: number;
    }>('/api/v1/admin/posts?page=1&page_size=100', { accessToken, tenantId }),

  createPost: (
    accessToken: string,
    payload: { code: string; name: string; sort_order: number },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/posts', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updatePost: (
    accessToken: string,
    id: string,
    payload: { code: string; name: string; sort_order: number; status?: string },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/posts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deletePost: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listUsers: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        phone: string;
        name: string;
        primary_org_id?: string;
        org_name: string;
        role_ids?: string[];
        roles: string[];
        status: 'active' | 'disabled';
        created_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/users?page=1&page_size=100', { accessToken, tenantId }),

  createUser: (
    accessToken: string,
    payload: { phone: string; name: string; password?: string; primary_org_id?: string; role_ids?: string[] },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/users', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateUser: (
    accessToken: string,
    id: string,
    payload: {
      phone?: string;
      name?: string;
      primary_org_id?: string;
      status?: 'active' | 'disabled';
      role_ids?: string[];
    },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteUser: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  resetUserPassword: (accessToken: string, userId: string, newPassword?: string, tenantId?: string) =>
    hubRequest<{ revoked: boolean }>(`/api/v1/admin/users/${encodeURIComponent(userId)}/reset-password`, {
      method: 'POST',
      accessToken,
      tenantId,
      body: { new_password: newPassword ?? '' },
    }),

  listRoles: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        code: string;
        name: string;
        data_scope: string;
        level_rank: number;
        is_builtin: boolean;
        user_count: number;
        permissions: string[];
      }>
    >('/api/v1/admin/roles', { accessToken, tenantId }),

  createRole: (
    accessToken: string,
    payload: { code: string; name: string; data_scope: string; level_rank: number },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/roles', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateRole: (
    accessToken: string,
    id: string,
    payload: { name: string; data_scope: string; level_rank: number },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/roles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteRole: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/roles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  updateRolePermissions: (accessToken: string, roleId: string, permissions: string[], tenantId?: string) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/roles/${encodeURIComponent(roleId)}/permissions`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: { permissions },
    }),

  listAuditOperations: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        operator: string;
        module: string;
        action: string;
        request_ip: string;
        status_code: number;
        created_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/audit/operations?page=1&page_size=100', { accessToken, tenantId }),

  listToolAudits: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        operator: string;
        target_kind: string;
        target_name: string;
        tool_name: string;
        is_write: boolean;
        confirm_ticket_id: string;
        args_summary: string;
        result_summary: string;
        duration_ms: number;
        ok: boolean;
        created_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/audit/tools?page=1&page_size=100', { accessToken, tenantId }),

  listConfirmTickets: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        operator: string;
        target_kind: string;
        target_name: string;
        tool_name: string;
        risk_level: string;
        summary: string;
        status: string;
        created_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/audit/tickets?page=1&page_size=100', { accessToken, tenantId }),

  listWorkspaceModels: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        endpoint_id?: string;
        provider_code: string;
        provider_name: string;
        model_code: string;
        display_name: string;
        context_window: string;
        is_default: boolean;
        enabled: boolean;
        rpm_limit: number;
        cost_input_yuan: string;
        cost_output_yuan: string;
        input_price: string;
        output_price: string;
        capabilities: string[];
      }>
    >('/api/v1/models', { accessToken, tenantId }),

  listAdminEndpoints: (accessToken: string, scope: 'platform' | 'tenant' = 'tenant', tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        code: string;
        preset_id?: string;
        name: string;
        owner_scope: 'platform' | 'tenant';
        protocol: 'openai_responses' | 'openai_chat' | 'anthropic_messages' | 'gemini';
        base_url: string;
        masked_key: string;
        enabled: boolean;
        model_count: number;
        updated_at: string;
      }>;
      total: number;
    }>(`/api/v1/admin/ai-endpoints?scope=${scope}&page=1&page_size=100`, { accessToken, tenantId }),

  fetchUpstreamModels: (
    accessToken: string,
    payload: {
      endpoint_id?: string;
      protocol: string;
      base_url: string;
      api_key?: string;
    },
    tenantId?: string,
  ) =>
    hubRequest<{
      status_code: number;
      latency_ms: number;
      models: Array<{
        id: string;
        display_name: string;
        capabilities: string[];
      }>;
    }>('/api/v1/admin/ai-endpoints/fetch-models', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  probeEndpointIntegration: (
    accessToken: string,
    payload: {
      endpoint_id?: string;
      protocol: string;
      base_url: string;
      api_key?: string;
      model_codes?: string[];
    },
    tenantId?: string,
  ) =>
    hubRequest<{
      ok: boolean;
      status_code: number;
      latency_ms: number;
      discovered_count: number;
      checks: Array<{ model_code: string; verified: boolean }>;
    }>('/api/v1/admin/ai-endpoints/probe', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  createAdminEndpoint: (
    accessToken: string,
    payload: {
      code?: string;
      preset_id?: string;
      name: string;
      protocol: string;
      base_url: string;
      api_key: string;
      models?: Array<{
        model_code: string;
        display_name: string;
        capabilities?: string[];
        cost_input_yuan?: string;
        cost_output_yuan?: string;
        input_price?: string;
        output_price?: string;
        rpm_limit?: number;
      }>;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string; code: string }>('/api/v1/admin/ai-endpoints', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateAdminEndpoint: (
    accessToken: string,
    id: string,
    payload: {
      preset_id?: string;
      name?: string;
      protocol?: string;
      base_url?: string;
      api_key?: string;
      enabled?: boolean;
      models?: Array<{
        model_code: string;
        display_name: string;
        capabilities?: string[];
        cost_input_yuan?: string;
        cost_output_yuan?: string;
        input_price?: string;
        output_price?: string;
        rpm_limit?: number;
      }>;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/ai-endpoints/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteAdminEndpoint: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/ai-endpoints/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  testAdminEndpoint: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ ok: boolean; status_code: number; latency_ms: number; discovered_count?: number }>(
      `/api/v1/admin/ai-endpoints/${encodeURIComponent(id)}/test`,
      {
        method: 'POST',
        accessToken,
        tenantId,
      },
    ),

  listAdminModels: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        endpoint_id?: string;
        provider_code: string;
        provider_name: string;
        model_code: string;
        display_name: string;
        context_window: string;
        is_default: boolean;
        enabled: boolean;
        rpm_limit: number;
        cost_input_yuan: string;
        cost_output_yuan: string;
        input_price: string;
        output_price: string;
        capabilities: string[];
      }>
    >('/api/v1/admin/ai-models?all=1', { accessToken, tenantId }),

  createAdminModel: (
    accessToken: string,
    payload: {
      provider_code: string;
      model_code: string;
      display_name: string;
      capabilities: string[];
      cost_input_yuan: string;
      cost_output_yuan: string;
      input_price: string;
      output_price: string;
      rpm_limit: number;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string; is_default: boolean }>('/api/v1/admin/ai-models', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateAdminModel: (
    accessToken: string,
    id: string,
    payload: {
      display_name?: string;
      capabilities?: string[];
      cost_input_yuan?: string;
      cost_output_yuan?: string;
      input_price?: string;
      output_price?: string;
      rpm_limit?: number;
      enabled?: boolean;
      is_default?: boolean;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/ai-models/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteAdminModel: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/ai-models/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listDesktopDevices: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        name: string;
        owner: string;
        fingerprint: string;
        status: 'online' | 'paused' | 'offline';
        authorized_dirs: string[];
        last_heartbeat: string;
      }>
    >('/api/v1/admin/connectors/devices', { accessToken, tenantId }),

  listWorkspaceDevices: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        name: string;
        owner: string;
        fingerprint: string;
        status: 'online' | 'paused' | 'offline';
        authorized_dirs: string[];
        last_heartbeat: string;
      }>
    >('/api/v1/connectors/devices', { accessToken, tenantId }),

  updateDeviceDirs: (accessToken: string, deviceId: string, authorizedDirs: string[], tenantId?: string) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/connectors/devices/${encodeURIComponent(deviceId)}/dirs`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: { authorized_dirs: authorizedDirs },
    }),

  registerDesktopDevice: (
    accessToken: string,
    payload: { name: string; owner: string; fingerprint: string; authorized_dirs: string[] },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/connectors/devices', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  toggleDesktopDeviceStatus: (
    accessToken: string,
    deviceId: string,
    status: 'online' | 'paused' | 'offline',
    tenantId?: string,
  ) =>
    hubRequest<{ id: string; status: string }>(
      `/api/v1/admin/connectors/devices/${encodeURIComponent(deviceId)}/status`,
      {
        method: 'PATCH',
        accessToken,
        tenantId,
        body: { status },
      },
    ),

  deleteDesktopDevice: (accessToken: string, deviceId: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/connectors/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  registerAdminConnector: (
    accessToken: string,
    payload: {
      code: string;
      name: string;
      target_system_url: string;
      user_auth_mode: string;
      endpoint_url: string;
      transport: string;
      has_mcp: boolean;
      has_event_stream: boolean;
      event_window_sec: number;
      auth_secret?: string;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string; tools_count?: number; avg_latency_ms?: number; probe_warning?: string }>(
      '/api/v1/admin/connectors/mcp',
      {
        method: 'POST',
        accessToken,
        tenantId,
        body: payload,
      },
    ),

  updateAdminConnector: (
    accessToken: string,
    id: string,
    payload: {
      name: string;
      target_system_url: string;
      user_auth_mode: string;
      endpoint_url: string;
      transport: string;
      has_mcp: boolean;
      has_event_stream: boolean;
      event_window_sec: number;
      auth_secret?: string;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean; probe_warning?: string }>(
      `/api/v1/admin/connectors/mcp/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        accessToken,
        tenantId,
        body: payload,
      },
    ),

  updateConnectorRolePolicies: (
    accessToken: string,
    id: string,
    rolePolicies: Record<string, 'allow' | 'read_only' | 'deny'>,
    tenantId?: string,
  ) =>
    hubRequest<{ saved: boolean }>(`/api/v1/admin/connectors/mcp/${encodeURIComponent(id)}/policies`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: { role_policies: rolePolicies },
    }),

  listAdminConnectors: (accessToken: string, tenantId?: string) =>
    hubRequest<ConnectorDTO[]>('/api/v1/admin/connectors/mcp', { accessToken, tenantId }),

  toggleAdminConnector: (accessToken: string, id: string, enabled: boolean, tenantId?: string) =>
    hubRequest<{ id: string; enabled: boolean }>(`/api/v1/admin/connectors/mcp/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      accessToken,
      tenantId,
      body: { enabled },
    }),

  probeAdminConnector: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<ConnectorProbeResultDTO>(`/api/v1/admin/connectors/mcp/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
      accessToken,
      tenantId,
    }),

  deleteAdminConnector: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/connectors/mcp/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listEventRules: (accessToken: string, tenantId?: string) =>
    hubRequest<
      Array<{
        id: string;
        source_code: string;
        pattern: string;
        min_severity: 'critical' | 'warning' | 'info';
        action_mode: 'agent_triage' | 'auto_workflow' | 'notify_only';
        window_sec: number;
        enabled: boolean;
      }>
    >('/api/v1/connectors/event-rules', { accessToken, tenantId }),

  createEventRule: (
    accessToken: string,
    payload: {
      source_code: string;
      pattern: string;
      min_severity: string;
      action_mode: string;
      window_sec: number;
      enabled?: boolean;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ id: string }>('/api/v1/admin/events/rules', {
      method: 'POST',
      accessToken,
      tenantId,
      body: payload,
    }),

  updateEventRule: (
    accessToken: string,
    id: string,
    payload: {
      source_code?: string;
      pattern?: string;
      min_severity?: string;
      action_mode?: string;
      window_sec?: number;
      enabled?: boolean;
    },
    tenantId?: string,
  ) =>
    hubRequest<{ updated: boolean }>(`/api/v1/admin/events/rules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      accessToken,
      tenantId,
      body: payload,
    }),

  deleteEventRule: (accessToken: string, id: string, tenantId?: string) =>
    hubRequest<{ deleted: boolean }>(`/api/v1/admin/events/rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
      tenantId,
    }),

  listEventLogs: (accessToken: string, tenantId?: string) =>
    hubRequest<{
      list: Array<{
        id: string;
        source_code: string;
        event_type: string;
        severity: 'critical' | 'warning' | 'info';
        summary: string;
        status: string;
        triage_session_id?: string | null;
        occurred_at: string;
      }>;
      total: number;
    }>('/api/v1/admin/events/logs?page=1&page_size=100', { accessToken, tenantId }),
};
