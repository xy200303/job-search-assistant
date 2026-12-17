import type { SupportedLocale } from '@/i18n';

export interface BiText {
  zh: string;
  en: string;
}

export function L(locale: SupportedLocale, text: BiText): string {
  return locale === 'en-US' ? text.en : text.zh;
}

export const WORKSPACE_PERMS = [
  'workspace.project.read',
  'workspace.project.write',
  'workspace.chat.invoke',
  'workspace.assistant.manage',
  'workspace.connector.read',
  'workspace.scheduler.manage',
  'workspace.dossier.read',
];

export interface DemoProject {
  id: string;
  name: BiText;
  desc: BiText;
  cloudPrefix: string;
  localMountPath?: string;
  isDefault?: boolean;
}

export interface ProducedFileItem {
  path: string;
  name: string;
  ext: FileExtKind;
  sizeBytes: number;
  sizeLabel: string;
  signedUrl?: string;
}

export interface ToolCallStep {
  key: string;
  sourceKind: 'remote_mcp' | 'desktop_local' | 'cloud_calc';
  sourceLabel: BiText;
  toolName: string;
  title: BiText;
  args?: string;
  detail: BiText;
  durationMs: number;
  status?: 'running' | 'ok' | 'error';
  producedFiles?: ProducedFileItem[];
}

export type ProcessEntry =
  | {
      key: string;
      kind: 'thinking';
      text: string;
      durationMs?: number;
      startedAt?: number;
      done: boolean;
    }
  | {
      key: string;
      kind: 'tool';
      step: ToolCallStep;
    };

export type TurnTimelineBlock =
  | {
      key: string;
      kind: 'process';
      entries: ProcessEntry[];
    }
  | {
      key: string;
      kind: 'text';
      markdown: string;
      done: boolean;
    };

export interface ConfirmTicketDemo {
  ticketId: string;
  targetName: BiText;
  toolName: string;
  riskLevel: 'high' | 'medium';
  summary: BiText;
  argsPreview: string;
  status: 'pending' | 'approved' | 'rejected';
}

export type FileExtKind =
  | 'PDF'
  | 'DOCX'
  | 'XLSX'
  | 'PPTX'
  | 'CSV'
  | 'MD'
  | 'TXT'
  | 'JSON'
  | 'PNG'
  | 'JPG'
  | 'JPEG'
  | 'WEBP'
  | 'GIF'
  | 'SVG'
  | string;

export interface DeliverableRef {
  id: string;
  fileId?: string;
  archivedDossierId?: string;
  fileName: BiText;
  ext: FileExtKind;
  sizeLabel: string;
  signedUrl?: string;
}

export interface TurnAttachmentItem {
  fileId?: string;
  path?: string;
  name: string;
  ext: FileExtKind;
  mimeType?: string;
  sizeBytes: number;
  sizeLabel: string;
  signedUrl?: string;
}

export interface PreviewFileTarget {
  id: string;
  fileId?: string;
  sandboxPath?: string;
  archivedDossierId?: string;
  canArchive?: boolean;
  fileName: string;
  ext: FileExtKind;
  sizeLabel: string;
  signedUrl?: string;
  projectName?: string;
  createdAt?: string;
  storageDriver?: 'cos' | 'local' | 'sandbox';
  sessionId?: string;
}

export interface BoundLocalDir {
  deviceId: string;
  deviceName: BiText;
  path: string;
}

export interface RemoteDirNode {
  key: string;
  title: string;
  path: string;
  children?: RemoteDirNode[];
}

export interface AskQuestionItem {
  id: string;
  question: BiText;
  multiSelect?: boolean;
  options: Array<{ value: string; label: BiText }>;
}

export type PendingActionItem =
  | {
      id: string;
      kind: 'confirm';
      ticket: ConfirmTicketDemo;
    }
  | {
      id: string;
      kind: 'ask';
      title: BiText;
      subtitle?: BiText;
      questions: AskQuestionItem[];
    };

export interface RichSession {
  id: string;
  projectId: string;
  title: BiText;
  updatedAt: string;
  pinned?: boolean;
  sourceKind: 'chat' | 'event' | 'scheduler';
  boundLocalDir?: BoundLocalDir;
  pendingQueue?: PendingActionItem[];
  turns: Array<{
    id: string;
    role: 'user' | 'assistant';
    markdown: BiText;
    thinkingText?: string;
    thinkingMs?: number;
    createdAt?: string;
    tokenLabel?: string;
    thoughtSteps?: ToolCallStep[];
    blocks?: TurnTimelineBlock[];
    chartKind?: 'arrears_breakdown' | 'bid_sensitivity';
    attachments?: TurnAttachmentItem[];
    deliverables?: DeliverableRef[];
  }>;
}

export interface AssistantChannelItem {
  id: string;
  channelType: 'wecom' | 'wechat_mp' | 'wechat_bot';
  name: BiText;
  externalId: string;
  scopeLabel: BiText;
  status: 'connected' | 'paused';
  todayPushed: number;
}

export interface ModelProviderItem {
  id: string;
  code: string;
  presetId?: string;
  name: string;
  protocol: 'openai_responses' | 'openai_chat' | 'anthropic_messages' | 'gemini';
  baseUrl: string;
  maskedKey: string;
  enabled: boolean;
  modelCount?: number;
  updatedAt: string;
}

export type ConnectorSourceType = 'builtin' | 'external';
export type ConnectorUserAuthMode = 'none' | 'password' | 'sms_otp' | 'password_or_sms';

export interface UserBoundCredential {
  accountMask: string;
  authMethod: 'password' | 'sms_otp';
  status: 'valid' | 'expired';
  boundAt: string;
}

export type AiAccessMode = 'allow' | 'read_only' | 'deny';

export interface McpConnectorItem {
  id: string;
  code: string;
  name: BiText;
  sourceType: ConnectorSourceType;
  targetSystemUrl: string;
  userAuthMode: ConnectorUserAuthMode;
  authScopes: BiText[];
  myCredential?: UserBoundCredential | null;
  rolePolicies?: Record<string, AiAccessMode>;
  hasMcp: boolean;
  hasEventStream: boolean;
  endpointUrl: string;
  transport: string;
  toolsCount: number;
  eventActionMode: 'agent_triage' | 'auto_workflow' | 'notify_only';
  eventWindowSec: number;
  avgLatencyMs: number;
  enabled: boolean;
  isBuiltin?: boolean;
  allowedRoles: BiText;
}

export interface EventRuleItem {
  id: string;
  sourceCode: string;
  pattern: string;
  minSeverity: 'critical' | 'warning' | 'info';
  actionMode: 'agent_triage' | 'notify_only' | 'auto_workflow' | 'drop';
  windowSec: number;
  enabled: boolean;
}

export interface EventLogRow {
  id: string;
  sourceCode: string;
  eventType: string;
  severity: 'critical' | 'warning' | 'info';
  summary: BiText;
  status: 'triaged' | 'triaging' | 'coalesced' | 'delivered' | 'notified';
  triageSessionId?: string | null;
  occurredAt: string;
}

export interface DesktopDeviceRow {
  id: string;
  name: BiText;
  owner: BiText;
  fingerprint: string;
  status: 'online' | 'paused' | 'offline';
  authorizedDirs: string[];
  lastHeartbeat: string;
}

export interface ScheduledTaskItem {
  id: string;
  name: BiText;
  cronExpr: string;
  cronHuman: BiText;
  prompt: BiText;
  deliverWechat: boolean;
  saveDossier: boolean;
  enabled: boolean;
  nextRun: string;
  lastStatus: 'succeeded' | 'running';
}

export interface DossierItem {
  id: string;
  fileId: string;
  storageDriver: 'cos' | 'local';
  fileName: BiText;
  ext: FileExtKind;
  sizeBytes: string;
  projectName: BiText;
  sourceKind: 'chat' | 'scheduler' | 'event';
  sessionId: string;
  createdAt: string;
  signedUrl?: string;
  summary: BiText;
}

export type ModelCapabilityKey =
  | 'tool_call'
  | 'vision'
  | 'reasoning'
  | 'audio_input'
  | 'structured_output'
  | 'prompt_cache';

export interface TenantModelRow {
  id: string;
  endpointId?: string;
  providerCode: string;
  providerName: string;
  modelCode: string;
  displayName: string;
  contextWindow: string;
  capabilities: ModelCapabilityKey[];
  costInputYuan: string;
  costOutputYuan: string;
  inputPriceYuan: string;
  outputPriceYuan: string;
  rpmLimit: number;
  isDefault: boolean;
  enabled: boolean;
}

export type QuotaScopeType = 'org_unit' | 'role' | 'user';

export interface QuotaPolicyRow {
  id: string;
  scopeType: QuotaScopeType;
  targetKey: string;
  targetName: BiText;
  monthlyLimitYuan: string;
  usedYuan: string;
  enabled: boolean;
}

export interface WalletLedgerRow {
  id: string;
  changeType: 'topup' | 'grant' | 'daily_consume';
  billDate?: string;
  amountYuan: string;
  balanceAfterYuan: string;
  remark: BiText;
  createdAt: string;
}

export interface UsageLogRow {
  id: string;
  clientKind: 'web' | 'desktop' | 'app' | 'event' | 'scheduler';
  providerName: string;
  modelCode: string;
  isByok: boolean;
  isEstimated: boolean;
  tokenSummary: string;
  costYuan: string;
  chargedYuan: string;
  createdAt: string;
}

export interface OrgNodeItem {
  key: string;
  code: string;
  unitType: 'group' | 'branch' | 'project' | 'dept';
  name: BiText;
  children?: OrgNodeItem[];
}

export interface PostRow {
  id: string;
  code: string;
  name: BiText;
  defaultRoles: BiText;
  sort: number;
  status: 'active' | 'disabled';
  remark: BiText;
  updatedAt: string;
}

export interface UserRow {
  id: string;
  name: BiText;
  phone: string;
  orgKey: string;
  orgName: BiText;
  postCode: string;
  postName: BiText;
  roles: BiText[];
  status: 'active' | 'disabled';
  isBuiltin?: boolean;
  lastLoginAt?: string;
}

export interface RoleItem {
  id: string;
  code: string;
  name: BiText;
  levelRank: number;
  dataScope: string;
  isBuiltin?: boolean;
  userCount: number;
  status: 'active' | 'disabled';
  remark: BiText;
  updatedAt: string;
  checkedPerms: string[];
}

export interface PlatformTenantRow {
  id: string;
  code: string;
  name: BiText;
  plan: string;
  balanceYuan: string;
  dailyAutoCapYuan: string;
  status: 'active' | 'suspended';
  createdAt: string;
}

export interface SysConfigRow {
  id: string;
  name: BiText;
  key: string;
  group: 'client' | 'billing' | 'event' | 'security' | 'infra';
  defaultValue: string;
  allowOverride: boolean;
  tenantOverrides: Record<string, string>;
  type: 'string' | 'int' | 'decimal' | 'bool';
  isBuiltin?: boolean;
  desc: BiText;
  updatedAt: string;
}

export interface DictDataItem {
  id: string;
  label: BiText;
  value: string;
  tagColor: 'default' | 'processing' | 'success' | 'warning' | 'error';
  sort: number;
  status: 'active' | 'disabled';
  scopeOwner?: 'platform' | 'tenant';
  tenantId?: string;
  remark: BiText;
  updatedAt: string;
}

export interface DictCategory {
  id: string;
  code: string;
  name: BiText;
  status: 'active' | 'disabled';
  isBuiltin?: boolean;
  scopeOwner?: 'platform' | 'tenant';
  tenantId?: string;
  remark: BiText;
  createdAt: string;
  items: DictDataItem[];
}
