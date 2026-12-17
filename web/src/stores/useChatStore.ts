import { create } from 'zustand';
import { type ConnectorProbeResultDTO, hubApi } from '@/api/hubApi';
import { useAuthStore } from '@/stores/useAuthStore';
import type {
  AskQuestionItem,
  BoundLocalDir,
  DeliverableRef,
  DemoProject,
  DossierItem,
  McpConnectorItem,
  PendingActionItem,
  PreviewFileTarget,
  ProcessEntry,
  ProducedFileItem,
  RichSession,
  TenantModelRow,
  ToolCallStep,
  TurnAttachmentItem,
  TurnTimelineBlock,
  UserBoundCredential,
} from '@/types/domain';

export type WorkspaceModule = 'projects' | 'assistant' | 'connectors' | 'scheduler' | 'dossier';
export type PermMode = 'workspace_edit' | 'confirm' | 'readonly';
export const DEFAULT_PROJECT_ID = '__default__';
const ACTIVE_SESSION_STORAGE_KEY = 'aether.active_session_id';

function readSavedSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeSavedSessionId(id: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (id && !id.startsWith('sess_')) {
      sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, id);
    } else {
      sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

const DEFAULT_PROJECT: DemoProject = {
  id: DEFAULT_PROJECT_ID,
  name: { zh: '默认分组', en: 'Default Group' },
  desc: { zh: '未归类会话自动归入默认分组', en: 'Ungrouped conversations' },
  cloudPrefix: 'sandbox:/workspaces/default/',
  isDefault: true,
};

interface ChatState {
  activeModule: WorkspaceModule;
  selectedProjectId: string;
  selectedModel: string;
  availableModels: Array<{ modelCode: string; displayName: string; isDefault: boolean }>;
  permMode: PermMode;
  pcBridgeOnline: boolean;
  draftLocalDir: BoundLocalDir | null;
  projects: DemoProject[];
  sessions: RichSession[];
  activeSessionId: string | null;

  // Isolated live streaming slice (consumed ONLY by LiveStreamingTurn for 60~120fps zero-jank rendering)
  isStreaming: boolean;
  streamingBlocks: TurnTimelineBlock[];
  streamingDeliverables: DeliverableRef[];

  dossiers: DossierItem[];
  connectors: McpConnectorItem[];
  previewDossierId: string | null;
  previewTarget: PreviewFileTarget | null;
  groupModalOpen: boolean;
  editingGroupId: string | null;

  hydrateFromBackend: (accessToken: string, tenantId?: string) => Promise<void>;
  refreshAvailableModels: () => Promise<void>;
  resetWorkspaceData: () => void;
  setActiveModule: (mod: WorkspaceModule) => void;
  setSelectedProjectId: (id: string) => void;
  setSelectedModel: (model: string) => void;
  setPermMode: (mode: PermMode) => void;
  togglePcBridge: () => void;
  setDraftLocalDir: (dir: BoundLocalDir | null) => void;
  bindSessionLocalDir: (sessionId: string, dir: BoundLocalDir | null) => void;
  selectSession: (id: string | null) => void;
  togglePinSession: (id: string) => void;
  deleteSession: (id: string) => void;
  openNewGroupModal: () => void;
  openEditGroupModal: (groupId: string) => void;
  closeGroupModal: () => void;
  createProject: (name: string, localMountPath?: string) => void;
  updateProject: (id: string, name: string, localMountPath?: string) => void;
  resolveConfirmAction: (
    sessionId: string,
    actionId: string,
    decision: 'approved' | 'rejected',
    note?: string,
    remember?: boolean,
  ) => void;
  resolveAskAction: (
    sessionId: string,
    actionId: string,
    answers: Record<string, string> | null,
  ) => void;
  setConnectorEnabled: (id: string, enabled: boolean) => void;
  probeConnectorById: (id: string) => Promise<ConnectorProbeResultDTO>;
  deleteConnectorById: (id: string) => Promise<void>;
  bindConnectorCredential: (
    id: string,
    credential: UserBoundCredential,
    rawAccount?: string,
    rawSecret?: string,
  ) => void;
  unbindConnectorCredential: (id: string) => void;
  registerConnector: (item: McpConnectorItem, authSecret?: string) => Promise<string | undefined>;
  prependDossier: (item: DossierItem) => void;
  deleteDossierById: (id: string) => Promise<void>;
  refreshSessionsAndDossiers: () => Promise<void>;
  archiveFileToDossier: (params: {
    fileId?: string;
    sandboxPath?: string;
    fileName: string;
    sessionId?: string;
  }) => Promise<DossierItem | null>;
  openFilePreview: (target: PreviewFileTarget) => void;
  openDossierPreview: (dossierId: string) => void;
  closeDossierPreview: () => void;
  sendInteractivePrompt: (promptText: string, attachments?: TurnAttachmentItem[]) => void;
  stopStreaming: () => void;
}

// Smooth requestAnimationFrame adaptive typewriter buffer on chronological timeline blocks
let pendingThinkingBuf = '';
let activeThinkingKey = '';
let pendingTextBuf = '';
let activeTextKey = '';
let rafHandle: number | null = null;
let activeAbortCtrl: AbortController | null = null;

function cancelRaf() {
  if (rafHandle !== null && typeof window !== 'undefined') {
    window.cancelAnimationFrame(rafHandle);
    rafHandle = null;
  }
}

function sourceLabelFor(kind: ToolCallStep['sourceKind']) {
  if (kind === 'desktop_local') return { zh: '桌面本地工具', en: 'Desktop Local' };
  if (kind === 'cloud_calc') return { zh: '云端物业测算', en: 'Cloud PropCalc' };
  return { zh: '远程老系统 MCP', en: 'Remote MCP' };
}

function completeThinkingInBlocks(
  blocks: TurnTimelineBlock[],
  itemKey?: string,
  durationMs?: number,
): TurnTimelineBlock[] {
  let changed = false;
  const next = blocks.map((b) => {
    if (b.kind !== 'process') return b;
    let entryChanged = false;
    const entries = b.entries.map((e) => {
      if (e.kind !== 'thinking') return e;
      if (itemKey ? e.key !== itemKey : e.done) return e;
      entryChanged = true;
      changed = true;
      return {
        ...e,
        done: true,
        durationMs:
          durationMs ??
          e.durationMs ??
          (e.startedAt ? Math.max(100, Date.now() - e.startedAt) : undefined),
      };
    });
    return entryChanged ? { ...b, entries } : b;
  });
  return changed ? next : blocks;
}

function completeTextInBlocks(blocks: TurnTimelineBlock[], itemKey?: string): TurnTimelineBlock[] {
  let changed = false;
  const next = blocks.map((b) => {
    if (b.kind !== 'text') return b;
    if (itemKey ? b.key !== itemKey : b.done) return b;
    changed = true;
    return { ...b, done: true };
  });
  return changed ? next : blocks;
}

function appendThinkingToBlocks(
  blocks: TurnTimelineBlock[],
  itemKey: string,
  delta: string,
): TurnTimelineBlock[] {
  if (!delta) return blocks;
  const key = itemKey || 'rs_default';
  const base = completeTextInBlocks(blocks);
  const last = base[base.length - 1];
  if (last && last.kind === 'process') {
    const lastEntry = last.entries[last.entries.length - 1];
    if (lastEntry && lastEntry.kind === 'thinking' && lastEntry.key === key) {
      const updatedEntries: ProcessEntry[] = [
        ...last.entries.slice(0, -1),
        { ...lastEntry, text: lastEntry.text + delta },
      ];
      return [...base.slice(0, -1), { ...last, entries: updatedEntries }];
    }
    const newEntry: ProcessEntry = {
      key,
      kind: 'thinking',
      text: delta,
      startedAt: Date.now(),
      done: false,
    };
    return [
      ...base.slice(0, -1),
      { ...last, entries: [...completeThinkingInBlocks([last])[0].kind === 'process' ? (completeThinkingInBlocks([last])[0] as Extract<TurnTimelineBlock, { kind: 'process' }>).entries : last.entries, newEntry] },
    ];
  }
  return [
    ...base,
    {
      key: `proc_${key}`,
      kind: 'process',
      entries: [{ key, kind: 'thinking', text: delta, startedAt: Date.now(), done: false }],
    },
  ];
}

function appendTextToBlocks(
  blocks: TurnTimelineBlock[],
  itemKey: string,
  delta: string,
): TurnTimelineBlock[] {
  if (!delta) return blocks;
  const key = itemKey || 'msg_default';
  const base = completeThinkingInBlocks(blocks);
  const last = base[base.length - 1];
  if (last && last.kind === 'text' && last.key === key) {
    return [...base.slice(0, -1), { ...last, markdown: last.markdown + delta }];
  }
  const closed = completeTextInBlocks(base);
  return [...closed, { key, kind: 'text', markdown: delta, done: false }];
}

function upsertToolStepInBlocks(
  blocks: TurnTimelineBlock[],
  step: ToolCallStep,
): TurnTimelineBlock[] {
  for (let i = 0; i < blocks.length; i += 1) {
    const blk = blocks[i];
    if (blk.kind !== 'process') continue;
    const idx = blk.entries.findIndex((e) => e.kind === 'tool' && e.key === step.key);
    if (idx !== -1) {
      const nextEntries = [...blk.entries];
      nextEntries[idx] = { key: step.key, kind: 'tool', step };
      const nextBlocks = [...blocks];
      nextBlocks[i] = { ...blk, entries: nextEntries };
      return nextBlocks;
    }
  }
  const base = completeTextInBlocks(completeThinkingInBlocks(blocks));
  const last = base[base.length - 1];
  const entry: ProcessEntry = { key: step.key, kind: 'tool', step };
  if (last && last.kind === 'process') {
    return [...base.slice(0, -1), { ...last, entries: [...last.entries, entry] }];
  }
  return [...base, { key: `proc_${step.key}`, kind: 'process', entries: [entry] }];
}

function finalizeAllBlocks(blocks: TurnTimelineBlock[]): TurnTimelineBlock[] {
  return completeTextInBlocks(completeThinkingInBlocks(blocks)).filter(
    (b) => b.kind !== 'text' || b.markdown.trim().length > 0,
  );
}

function parsePersistedToolStep(
  rawStep: Record<string, unknown>,
  fallbackKey: string,
): ToolCallStep {
  const src = (rawStep.source as ToolCallStep['sourceKind']) ?? 'remote_mcp';
  const failed = Boolean(rawStep.failed);
  const produced: ProducedFileItem[] = Array.isArray(rawStep.producedFiles)
    ? (rawStep.producedFiles as Array<Record<string, unknown>>).map((pf) => ({
        path: String(pf.path ?? ''),
        name: String(pf.name ?? ''),
        ext: String(pf.ext ?? 'TXT'),
        sizeBytes: Number(pf.size_bytes ?? 0),
        sizeLabel: String(pf.size_label ?? ''),
        signedUrl: typeof pf.signed_url === 'string' ? pf.signed_url : undefined,
      }))
    : [];
  return {
    key: String(rawStep.id ?? fallbackKey),
    sourceKind: src,
    sourceLabel: sourceLabelFor(src),
    toolName: String(rawStep.toolName ?? 'tool_call'),
    title: { zh: String(rawStep.title ?? ''), en: String(rawStep.title ?? '') },
    args: typeof rawStep.args === 'string' ? rawStep.args : undefined,
    detail: { zh: String(rawStep.detail ?? ''), en: String(rawStep.detail ?? '') },
    durationMs: Number(rawStep.durationMs ?? 120),
    status: failed ? 'error' : 'ok',
    producedFiles: produced.length > 0 ? produced : undefined,
  };
}

// Cleanly migrates any legacy inline `> **深度思考**` blockquote persisted before structured reasoning items
function splitLegacyInlineThinking(rawText: string): { thinking: string; body: string } {
  const trimmed = rawText.trimStart();
  if (!trimmed.startsWith('> **深度思考**')) {
    return { thinking: '', body: rawText };
  }
  const lines = trimmed.split('\n');
  const thinkLines: string[] = [];
  let idx = 0;
  for (; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (idx === 0 && line.startsWith('> **深度思考**')) {
      const rest = line.replace(/^>\s*\*\*深度思考\*\*\s*/, '');
      if (rest) thinkLines.push(rest);
      continue;
    }
    if (line.startsWith('>')) {
      thinkLines.push(line.replace(/^>\s?/, ''));
      continue;
    }
    break;
  }
  const body = lines.slice(idx).join('\n').trimStart();
  return { thinking: thinkLines.join('\n').trim(), body };
}

export const useChatStore = create<ChatState>((set, get) => {
  const stepTypewriter = () => {
    rafHandle = null;
    if (!pendingThinkingBuf && !pendingTextBuf) return;

    let addThink = '';
    let addText = '';
    const thinkKey = activeThinkingKey;
    const textKey = activeTextKey;
    if (pendingThinkingBuf) {
      const take = Math.max(1, Math.ceil(pendingThinkingBuf.length / 12));
      addThink = pendingThinkingBuf.slice(0, take);
      pendingThinkingBuf = pendingThinkingBuf.slice(take);
    }
    if (pendingTextBuf) {
      const take = Math.max(1, Math.ceil(pendingTextBuf.length / 12));
      addText = pendingTextBuf.slice(0, take);
      pendingTextBuf = pendingTextBuf.slice(take);
    }

    set((st) => {
      let next = st.streamingBlocks;
      if (addThink) {
        next = appendThinkingToBlocks(next, thinkKey, addThink);
      }
      if (addText) {
        next = appendTextToBlocks(next, textKey, addText);
      }
      return { streamingBlocks: next };
    });

    if ((pendingThinkingBuf || pendingTextBuf) && typeof window !== 'undefined') {
      rafHandle = window.requestAnimationFrame(stepTypewriter);
    }
  };

  const enqueueDelta = (kind: 'thinking' | 'text', itemKey: string, delta: string) => {
    if (!delta) return;
    if (kind === 'thinking') {
      if (activeThinkingKey && activeThinkingKey !== itemKey && pendingThinkingBuf) {
        const prevKey = activeThinkingKey;
        const prevRem = pendingThinkingBuf;
        pendingThinkingBuf = '';
        set((st) => ({ streamingBlocks: appendThinkingToBlocks(st.streamingBlocks, prevKey, prevRem) }));
      }
      activeThinkingKey = itemKey;
      pendingThinkingBuf += delta;
    } else {
      if (activeTextKey && activeTextKey !== itemKey && pendingTextBuf) {
        const prevKey = activeTextKey;
        const prevRem = pendingTextBuf;
        pendingTextBuf = '';
        set((st) => ({ streamingBlocks: appendTextToBlocks(st.streamingBlocks, prevKey, prevRem) }));
      }
      activeTextKey = itemKey;
      pendingTextBuf += delta;
    }
    if (rafHandle === null && typeof window !== 'undefined') {
      rafHandle = window.requestAnimationFrame(stepTypewriter);
    }
  };

  const flushTypewriterNow = () => {
    cancelRaf();
    if (!pendingThinkingBuf && !pendingTextBuf) return;
    const remThink = pendingThinkingBuf;
    const remText = pendingTextBuf;
    const thinkKey = activeThinkingKey;
    const textKey = activeTextKey;
    pendingThinkingBuf = '';
    pendingTextBuf = '';
    set((st) => {
      let next = st.streamingBlocks;
      if (remThink) {
        next = appendThinkingToBlocks(next, thinkKey, remThink);
      }
      if (remText) {
        next = appendTextToBlocks(next, textKey, remText);
      }
      return { streamingBlocks: next };
    });
  };

  return {
    activeModule: 'projects',
    selectedProjectId: DEFAULT_PROJECT_ID,
    selectedModel: '',
    availableModels: [],
    permMode: 'workspace_edit',
    pcBridgeOnline: false,
    draftLocalDir: null,
    projects: [DEFAULT_PROJECT],
    sessions: [],
    activeSessionId: null,

    isStreaming: false,
    streamingBlocks: [],
    streamingDeliverables: [],

    dossiers: [],
    connectors: [],
    previewDossierId: null,
    previewTarget: null,
    groupModalOpen: false,
    editingGroupId: null,

    resetWorkspaceData: () => {
      cancelRaf();
      pendingThinkingBuf = '';
      activeThinkingKey = '';
      pendingTextBuf = '';
      activeTextKey = '';
      if (activeAbortCtrl) {
        activeAbortCtrl.abort();
        activeAbortCtrl = null;
      }
      writeSavedSessionId(null);
      set({
        projects: [DEFAULT_PROJECT],
        sessions: [],
        activeSessionId: null,
        selectedProjectId: DEFAULT_PROJECT_ID,
        availableModels: [],
        selectedModel: '',
        dossiers: [],
        connectors: [],
        previewDossierId: null,
        previewTarget: null,
        pcBridgeOnline: false,
        isStreaming: false,
        streamingBlocks: [],
        streamingDeliverables: [],
      });
    },

    refreshAvailableModels: async () => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) return;
      try {
        const modelRows = await hubApi.listWorkspaceModels(accessToken, tenantId);
        const mapped = modelRows.map((m) => ({
          modelCode: m.model_code,
          displayName: m.display_name || m.model_code,
          isDefault: m.is_default,
        }));
        const cur = get().selectedModel;
        const defaultModel =
          mapped.find((m) => m.modelCode === cur)?.modelCode ??
          mapped.find((m) => m.isDefault)?.modelCode ??
          mapped[0]?.modelCode ??
          '';
        set({ availableModels: mapped, selectedModel: defaultModel });
      } catch {
        // ignore
      }
    },

    hydrateFromBackend: async (accessToken, tenantId) => {
      if (!accessToken) return;
      try {
        const [rawProjRows, rawSessRows, rawConnRows, rawDosRows, rawModelRows, rawDevRows] =
          await Promise.all([
            hubApi.listProjects(accessToken, tenantId).catch(() => []),
            hubApi.listSessions(accessToken, tenantId),
            hubApi.listConnectors(accessToken, tenantId).catch(() => []),
            hubApi.listDossiers(accessToken, tenantId).catch(() => []),
            hubApi.listWorkspaceModels(accessToken, tenantId).catch(() => []),
            hubApi.listWorkspaceDevices(accessToken, tenantId).catch(() => []),
          ]);

        const projRows = Array.isArray(rawProjRows) ? rawProjRows : [];
        const sessRows = Array.isArray(rawSessRows) ? rawSessRows : [];
        const connRows = Array.isArray(rawConnRows) ? rawConnRows : [];
        const dosRows = Array.isArray(rawDosRows) ? rawDosRows : [];
        const modelRows = Array.isArray(rawModelRows) ? rawModelRows : [];
        const devRows = Array.isArray(rawDevRows) ? rawDevRows : [];

        const mappedProjects: DemoProject[] = projRows.map((p) => ({
          id: p.id,
          name: { zh: p.name, en: p.name },
          desc: { zh: p.description, en: p.description },
          cloudPrefix: `sandbox:/workspaces/${p.id}/`,
          localMountPath: p.local_mount_path || undefined,
        }));

        const mappedConnectors: McpConnectorItem[] = connRows.map((c) => ({
          id: c.id,
          code: c.code,
          name: { zh: c.name, en: c.name },
          sourceType: c.source_type,
          targetSystemUrl: c.target_system_url,
          userAuthMode: c.user_auth_mode,
          authScopes: c.auth_scopes ?? [],
          myCredential: c.my_credential
            ? {
                authMethod: c.my_credential.method,
                accountMask: c.my_credential.account_mask,
                status: c.my_credential.status,
                boundAt: c.my_credential.bound_at,
              }
            : null,
          hasMcp: c.has_mcp,
          hasEventStream: c.has_event_stream,
          endpointUrl: c.endpoint_url,
          transport: c.transport,
          toolsCount: c.tools_count,
          eventActionMode: c.event_action_mode,
          eventWindowSec: c.event_window_sec,
          avgLatencyMs: c.avg_latency_ms,
          enabled: c.enabled,
          isBuiltin: c.is_builtin,
          allowedRoles: { zh: '按企业角色授权策略生效', en: 'Governed by Role Policy' },
        }));

        const mappedDossiers: DossierItem[] = dosRows.map((d) => ({
          id: d.id,
          fileId: d.file_id,
          fileName: { zh: d.file_name, en: d.file_name },
          ext: d.ext,
          sizeBytes: d.size_label,
          sourceKind: d.source_kind,
          projectName: { zh: d.project_name, en: d.project_name },
          storageDriver: d.storage_driver,
          createdAt: d.created_at,
          signedUrl: d.signed_url,
          sessionId: d.session_id ?? '',
          summary: { zh: d.file_name, en: d.file_name },
        }));

        const mappedModels: Array<{ modelCode: string; displayName: string; isDefault: boolean }> =
          modelRows.map(
            (m: { model_code: string; display_name: string; is_default: boolean } | TenantModelRow) => {
              if ('model_code' in m) {
                return {
                  modelCode: m.model_code,
                  displayName: m.display_name || m.model_code,
                  isDefault: m.is_default,
                };
              }
              return {
                modelCode: m.modelCode,
                displayName: m.displayName,
                isDefault: m.isDefault,
              };
            },
          );

        const defaultModel =
          mappedModels.find((m) => m.isDefault)?.modelCode ?? mappedModels[0]?.modelCode ?? '';

        const customProjIds = new Set(mappedProjects.map((p) => p.id));
        const allProjects: DemoProject[] = [DEFAULT_PROJECT, ...mappedProjects];

        const mappedSessions: RichSession[] = sessRows.map((sr) => ({
          id: sr.id,
          projectId:
            sr.project_id && customProjIds.has(sr.project_id) ? sr.project_id : DEFAULT_PROJECT_ID,
          title: { zh: sr.title, en: sr.title },
          updatedAt: sr.updated_at,
          pinned: sr.pinned,
          sourceKind: sr.source_kind,
          boundLocalDir: sr.bound_local_dir ?? undefined,
          pendingQueue: Array.isArray(sr.pending_queue)
            ? (sr.pending_queue as RichSession['pendingQueue'])
            : undefined,
          turns: sr.messages.map((m, mIdx) => {
            const textParts: string[] = [];
            let thinkingText = '';
            let thinkingMs = 0;
            let chartKind: 'arrears_breakdown' | 'bid_sensitivity' | undefined;
            const steps: ToolCallStep[] = [];
            const turnAttachments: TurnAttachmentItem[] = [];
            const explicitDeliverables: DeliverableRef[] = [];
            let turnBlocks: TurnTimelineBlock[] = [];

            const pushProcessEntry = (entry: ProcessEntry) => {
              const last = turnBlocks[turnBlocks.length - 1];
              if (last && last.kind === 'process') {
                last.entries.push(entry);
              } else {
                turnBlocks.push({
                  key: `proc_${mIdx}_${turnBlocks.length}`,
                  kind: 'process',
                  entries: [entry],
                });
              }
            };

            for (let itIdx = 0; itIdx < (m.items ?? []).length; itIdx += 1) {
              const rec = (m.items ?? [])[itIdx] as Record<string, unknown>;
              if (rec.type === 'reasoning') {
                const rText = typeof rec.text === 'string' ? rec.text : '';
                const rMs = typeof rec.duration_ms === 'number' ? rec.duration_ms : undefined;
                if (rText.trim()) {
                  thinkingText = thinkingText ? `${thinkingText}\n\n${rText}` : rText;
                  if (rMs) thinkingMs += rMs;
                  pushProcessEntry({
                    key: String(rec.id ?? `rs_${mIdx}_${itIdx}`),
                    kind: 'thinking',
                    text: rText,
                    durationMs: rMs,
                    done: true,
                  });
                }
                continue;
              }
              if (rec.type === 'attachments' && Array.isArray(rec.files)) {
                for (const rf of rec.files as Array<Record<string, unknown>>) {
                  const fid = typeof rf.file_id === 'string' && rf.file_id ? rf.file_id : undefined;
                  turnAttachments.push({
                    fileId: fid,
                    path: typeof rf.path === 'string' ? rf.path : undefined,
                    name: String(rf.name ?? ''),
                    ext: String(rf.ext ?? 'TXT'),
                    mimeType: typeof rf.mime_type === 'string' ? rf.mime_type : undefined,
                    sizeBytes: Number(rf.size_bytes ?? 0),
                    sizeLabel: String(rf.size_label ?? ''),
                    signedUrl: typeof rf.signed_url === 'string' ? rf.signed_url : undefined,
                  });
                }
                continue;
              }
              if (rec.type === 'deliverables' && Array.isArray(rec.files)) {
                for (const rf of rec.files as Array<Record<string, unknown>>) {
                  const fid = typeof rf.file_id === 'string' && rf.file_id ? rf.file_id : '';
                  const archivedDid =
                    typeof rf.dossier_id === 'string' && rf.dossier_id ? rf.dossier_id : undefined;
                  const fname = String(rf.name ?? 'file');
                  explicitDeliverables.push({
                    id: fid || archivedDid || `deliv_${mIdx}_${explicitDeliverables.length}`,
                    fileId: fid || undefined,
                    archivedDossierId: archivedDid,
                    fileName: { zh: fname, en: fname },
                    ext: String(rf.ext ?? 'TXT'),
                    sizeLabel: String(rf.size_label ?? ''),
                    signedUrl: typeof rf.signed_url === 'string' ? rf.signed_url : undefined,
                  });
                }
                continue;
              }
              if (rec.type === 'tool_step' && rec.step && typeof rec.step === 'object') {
                const parsedStep = parsePersistedToolStep(
                  rec.step as Record<string, unknown>,
                  `st_${mIdx}_${steps.length}`,
                );
                steps.push(parsedStep);
                pushProcessEntry({ key: parsedStep.key, kind: 'tool', step: parsedStep });
                continue;
              }
              if (rec.type === 'thought_steps' && Array.isArray(rec.steps)) {
                for (const rawStep of rec.steps as Array<Record<string, unknown>>) {
                  const parsedStep = parsePersistedToolStep(rawStep, `st_${mIdx}_${steps.length}`);
                  steps.push(parsedStep);
                  pushProcessEntry({ key: parsedStep.key, kind: 'tool', step: parsedStep });
                }
                continue;
              }
              if (
                rec.type === 'chart' &&
                (rec.chartKind === 'arrears_breakdown' || rec.chartKind === 'bid_sensitivity')
              ) {
                chartKind = rec.chartKind;
                continue;
              }
              if (typeof rec.text === 'string' && rec.text.length > 0) {
                textParts.push(rec.text);
                if (m.role === 'assistant' && rec.text.trim().length > 0) {
                  turnBlocks.push({
                    key: String(rec.id ?? `txt_${mIdx}_${itIdx}`),
                    kind: 'text',
                    markdown: rec.text,
                    done: true,
                  });
                }
              }
            }

            let text = textParts.join('\n\n');
            if (!thinkingText && m.role === 'assistant' && text) {
              const extracted = splitLegacyInlineThinking(text);
              if (extracted.thinking) {
                thinkingText = extracted.thinking;
                text = extracted.body;
                turnBlocks = [
                  {
                    key: `proc_legacy_${mIdx}`,
                    kind: 'process',
                    entries: [
                      {
                        key: `rs_legacy_${mIdx}`,
                        kind: 'thinking',
                        text: extracted.thinking,
                        done: true,
                      },
                    ],
                  },
                  ...(text.trim()
                    ? [{ key: `txt_legacy_${mIdx}`, kind: 'text' as const, markdown: text, done: true }]
                    : []),
                ];
              }
            }

            const totalTok = m.usage?.total_tokens;

            return {
              id: m.id,
              role: m.role,
              markdown: { zh: text, en: text },
              thinkingText: thinkingText || undefined,
              thinkingMs: thinkingMs || undefined,
              createdAt: m.created_at,
              tokenLabel: totalTok ? `${(totalTok / 1000).toFixed(1)}k` : undefined,
              thoughtSteps: steps.length > 0 ? steps : undefined,
              blocks: m.role === 'assistant' && turnBlocks.length > 0 ? turnBlocks : undefined,
              chartKind,
              attachments: turnAttachments.length > 0 ? turnAttachments : undefined,
              deliverables: explicitDeliverables.length > 0 ? explicitDeliverables : undefined,
            };
          }),
        }));

        const curActive = get().activeSessionId ?? readSavedSessionId();
        const preservedActive =
          curActive && mappedSessions.some((s) => s.id === curActive) ? curActive : null;
        writeSavedSessionId(preservedActive);
        const curProj = get().selectedProjectId;
        const resolvedProj = preservedActive
          ? mappedSessions.find((s) => s.id === preservedActive)?.projectId ?? DEFAULT_PROJECT_ID
          : curProj && allProjects.some((p) => p.id === curProj)
            ? curProj
            : DEFAULT_PROJECT_ID;

        set({
          projects: allProjects,
          sessions: mappedSessions,
          selectedProjectId: resolvedProj,
          activeSessionId: preservedActive,
          availableModels: mappedModels,
          selectedModel: defaultModel,
          connectors: mappedConnectors,
          dossiers: mappedDossiers,
          pcBridgeOnline: devRows.some((d) => d.status === 'online'),
        });
      } catch (err) {
        console.error('[useChatStore.hydrateFromBackend]', err);
      }
    },

    setActiveModule: (activeModule) => set({ activeModule }),
    setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
    setSelectedModel: (selectedModel) => set({ selectedModel }),
    setPermMode: (permMode) => set({ permMode }),
    togglePcBridge: () => set((s) => ({ pcBridgeOnline: !s.pcBridgeOnline })),
    setDraftLocalDir: (draftLocalDir) => set({ draftLocalDir }),

    bindSessionLocalDir: (sessionId, dir) => {
      set((s) => ({
        sessions: s.sessions.map((sess) =>
          sess.id === sessionId ? { ...sess, boundLocalDir: dir ?? undefined } : sess,
        ),
      }));
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken) {
        void hubApi
          .patchSession(accessToken, sessionId, { update_bound: true, bound_local_dir: dir }, tenantId)
          .catch(() => undefined);
      }
    },

    openNewGroupModal: () => set({ groupModalOpen: true, editingGroupId: null }),
    openEditGroupModal: (editingGroupId) => set({ groupModalOpen: true, editingGroupId }),
    closeGroupModal: () => set({ groupModalOpen: false, editingGroupId: null }),

    selectSession: (activeSessionId) => {
      if (get().isStreaming && activeSessionId !== get().activeSessionId) {
        get().stopStreaming();
      }
      writeSavedSessionId(activeSessionId);
      set((s) => {
        const matched = activeSessionId ? s.sessions.find((it) => it.id === activeSessionId) : null;
        const fallbackProj =
          s.selectedProjectId && s.projects.some((p) => p.id === s.selectedProjectId)
            ? s.selectedProjectId
            : DEFAULT_PROJECT_ID;
        return {
          activeSessionId,
          activeModule: 'projects',
          draftLocalDir: activeSessionId === null ? s.draftLocalDir : null,
          selectedProjectId: matched ? matched.projectId : fallbackProj,
        };
      });
    },

    togglePinSession: (id) => {
      const target = get().sessions.find((s) => s.id === id);
      if (!target) return;
      const nextPinned = !target.pinned;
      set((s) => ({
        sessions: s.sessions
          .map((sess) => (sess.id === id ? { ...sess, pinned: nextPinned } : sess))
          .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))),
      }));
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken && !id.startsWith('sess_')) {
        void hubApi.patchSession(accessToken, id, { pinned: nextPinned }, tenantId).catch(() => undefined);
      }
    },

    deleteSession: (id) => {
      if (get().isStreaming && get().activeSessionId === id) {
        get().stopStreaming();
      }
      if (get().activeSessionId === id) {
        writeSavedSessionId(null);
      }
      set((s) => ({
        sessions: s.sessions.filter((sess) => sess.id !== id),
        activeSessionId: s.activeSessionId === id ? null : s.activeSessionId,
      }));
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken && !id.startsWith('sess_')) {
        void hubApi.deleteSession(accessToken, id, tenantId).catch(() => undefined);
      }
    },

    createProject: (name, localMountPath) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) return;
      const trimmedMount = localMountPath?.trim() || undefined;
      void hubApi
        .createProject(accessToken, name, trimmedMount, tenantId)
        .then((res) => {
          const created: DemoProject = {
            id: res.id,
            name: { zh: name, en: name },
            desc: { zh: '', en: '' },
            cloudPrefix: `sandbox:/workspaces/${res.id}/`,
            localMountPath: trimmedMount,
          };
          set((s) => ({
            projects: [DEFAULT_PROJECT, created, ...s.projects.filter((p) => !p.isDefault)],
            selectedProjectId: created.id,
            activeSessionId: null,
            activeModule: 'projects',
          }));
        })
        .catch(() => undefined);
    },

    updateProject: (id, name, localMountPath) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) return;
      const trimmedMount = localMountPath?.trim() || undefined;
      set((s) => ({
        projects: s.projects.map((p) =>
          p.id !== id
            ? p
            : {
                ...p,
                name: { zh: name, en: name },
                localMountPath: trimmedMount,
              },
        ),
      }));
      void hubApi.updateProject(accessToken, id, name, trimmedMount, tenantId).catch(() => undefined);
    },

    resolveConfirmAction: (sessionId, actionId, decision, note, remember) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      const targetSess = get().sessions.find((s) => s.id === sessionId);
      const targetItem = targetSess?.pendingQueue?.find((a) => a.id === actionId);
      const ticketId =
        targetItem && targetItem.kind === 'confirm' ? targetItem.ticket.ticketId : actionId;

      if (accessToken && !sessionId.startsWith('sess_')) {
        void hubApi
          .resolveSessionAction(
            accessToken,
            sessionId,
            ticketId,
            {
              kind: 'confirm',
              decision,
              remember: Boolean(remember),
              note,
            },
            tenantId,
          )
          .catch(() => undefined);
      }

      set((s) => ({
        sessions: s.sessions.map((sess) => {
          if (sess.id !== sessionId) return sess;
          return {
            ...sess,
            pendingQueue: (sess.pendingQueue ?? []).filter((a) => a.id !== actionId),
          };
        }),
      }));
    },

    resolveAskAction: (sessionId, actionId, answers) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken && !sessionId.startsWith('sess_')) {
        void hubApi
          .resolveSessionAction(
            accessToken,
            sessionId,
            actionId,
            {
              kind: 'ask',
              cancelled: answers === null,
              answers: answers ?? undefined,
            },
            tenantId,
          )
          .catch(() => undefined);
      }

      set((s) => ({
        sessions: s.sessions.map((sess) => {
          if (sess.id !== sessionId) return sess;
          return {
            ...sess,
            pendingQueue: (sess.pendingQueue ?? []).filter((a) => a.id !== actionId),
          };
        }),
      }));
    },

    setConnectorEnabled: (id, enabled) => {
      set((s) => ({
        connectors: s.connectors.map((c) => (c.id === id ? { ...c, enabled } : c)),
      }));
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken) {
        void hubApi.toggleConnector(accessToken, id, enabled, tenantId).catch(() => undefined);
      }
    },

    probeConnectorById: async (id) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) {
        return { ok: false, latency_ms: 0, tools_count: 0, tools: [], error: 'Not authenticated' };
      }
      const res = await hubApi.probeConnector(accessToken, id, tenantId);
      if (res.ok) {
        set((s) => ({
          connectors: s.connectors.map((c) =>
            c.id === id
              ? {
                  ...c,
                  toolsCount: res.tools_count,
                  avgLatencyMs: res.latency_ms,
                }
              : c,
          ),
        }));
      }
      return res;
    },

    deleteConnectorById: async (id) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken) {
        await hubApi.deleteConnector(accessToken, id, tenantId);
      }
      set((s) => ({
        connectors: s.connectors.filter((c) => c.id !== id),
      }));
    },

    bindConnectorCredential: (id, credential, rawAccount, rawSecret) => {
      const target = get().connectors.find((c) => c.id === id);
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken || !target) return;
      void hubApi
        .bindConnectorCred(
          accessToken,
          target.code,
          credential.authMethod,
          rawAccount || credential.accountMask,
          rawSecret || '',
          tenantId,
        )
        .then((res) => {
          set((s) => ({
            connectors: s.connectors.map((c) =>
              c.id === id
                ? {
                    ...c,
                    myCredential: {
                      authMethod: res.method,
                      accountMask: res.account_mask,
                      status: res.status,
                      boundAt: res.bound_at,
                    },
                  }
                : c,
            ),
          }));
        })
        .catch(() => undefined);
    },

    unbindConnectorCredential: (id) => {
      const target = get().connectors.find((c) => c.id === id);
      set((s) => ({
        connectors: s.connectors.map((c) => (c.id === id ? { ...c, myCredential: null } : c)),
      }));
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken && target) {
        void hubApi.unbindConnectorCred(accessToken, target.code, tenantId).catch(() => undefined);
      }
    },

    registerConnector: async (item, authSecret) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) return undefined;
      const res = await hubApi.registerAdminConnector(
        accessToken,
        {
          code: item.code,
          name: item.name.zh,
          target_system_url: item.targetSystemUrl,
          user_auth_mode: item.userAuthMode,
          endpoint_url: item.endpointUrl,
          transport: item.transport,
          has_mcp: item.hasMcp,
          has_event_stream: item.hasEventStream,
          event_window_sec: item.eventWindowSec,
          auth_secret: authSecret || undefined,
        },
        tenantId,
      );
      set((s) => ({
        connectors: [
          {
            ...item,
            id: res.id,
            toolsCount: typeof res.tools_count === 'number' ? res.tools_count : item.toolsCount,
            avgLatencyMs: typeof res.avg_latency_ms === 'number' ? res.avg_latency_ms : item.avgLatencyMs,
          },
          ...s.connectors,
        ],
      }));
      return res.probe_warning;
    },

    prependDossier: (item) =>
      set((s) => ({
        dossiers: [item, ...s.dossiers.filter((d) => d.id !== item.id)],
      })),

    deleteDossierById: async (id) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (accessToken) {
        await hubApi.deleteDossier(accessToken, id, tenantId);
      }
      set((s) => ({
        dossiers: s.dossiers.filter((d) => d.id !== id),
        previewDossierId: s.previewDossierId === id ? null : s.previewDossierId,
        previewTarget:
          s.previewTarget && (s.previewTarget.id === id || s.previewTarget.archivedDossierId === id)
            ? null
            : s.previewTarget,
        sessions: s.sessions.map((sess) => ({
          ...sess,
          turns: sess.turns.map((turn) =>
            !turn.deliverables
              ? turn
              : {
                  ...turn,
                  deliverables: turn.deliverables.map((deliv) =>
                    deliv.archivedDossierId === id ? { ...deliv, archivedDossierId: undefined } : deliv,
                  ),
                },
          ),
        })),
      }));
    },

    refreshSessionsAndDossiers: async () => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) return;
      await get().hydrateFromBackend(accessToken, tenantId);
    },

    archiveFileToDossier: async ({ fileId, sandboxPath, fileName, sessionId }) => {
      const { accessToken, tenantId } = useAuthStore.getState();
      if (!accessToken) return null;
      const curSessId = sessionId ?? get().activeSessionId ?? undefined;
      const matchedSess = curSessId ? get().sessions.find((s) => s.id === curSessId) : undefined;
      const rawProj = matchedSess?.projectId ?? get().selectedProjectId;
      const backendProjId = rawProj && rawProj !== DEFAULT_PROJECT_ID ? rawProj : undefined;
      const cleanSessId = curSessId && !curSessId.startsWith('sess_') ? curSessId : undefined;

      const dto = await hubApi.archiveToDossier(
        accessToken,
        {
          file_id: fileId,
          sandbox_path: sandboxPath,
          project_id: backendProjId,
          session_id: cleanSessId,
          file_name: fileName,
        },
        tenantId,
      );

      const created: DossierItem = {
        id: dto.id,
        fileId: dto.file_id,
        storageDriver: dto.storage_driver === 'cos' ? 'cos' : 'local',
        fileName: { zh: dto.file_name, en: dto.file_name },
        ext: dto.ext,
        sizeBytes: dto.size_label,
        projectName: { zh: dto.project_name, en: dto.project_name },
        sourceKind: dto.source_kind,
        sessionId: dto.session_id ?? '',
        createdAt: dto.created_at,
        signedUrl: dto.signed_url,
        summary: { zh: dto.file_name, en: dto.file_name },
      };

      set((s) => ({
        dossiers: [created, ...s.dossiers.filter((d) => d.id !== created.id)],
        streamingDeliverables: s.streamingDeliverables.map((deliv) =>
          (fileId && deliv.fileId === fileId) || deliv.fileId === created.fileId
            ? { ...deliv, archivedDossierId: created.id }
            : deliv,
        ),
        sessions: s.sessions.map((sess) => ({
          ...sess,
          turns: sess.turns.map((turn) =>
            !turn.deliverables
              ? turn
              : {
                  ...turn,
                  deliverables: turn.deliverables.map((deliv) =>
                    (fileId && deliv.fileId === fileId) || deliv.fileId === created.fileId
                      ? { ...deliv, archivedDossierId: created.id }
                      : deliv,
                  ),
                },
          ),
        })),
        previewTarget:
          s.previewTarget &&
          ((fileId && s.previewTarget.fileId === fileId) ||
            (sandboxPath && s.previewTarget.sandboxPath === sandboxPath))
            ? {
                ...s.previewTarget,
                fileId: created.fileId,
                archivedDossierId: created.id,
                signedUrl: created.signedUrl,
                storageDriver: created.storageDriver,
              }
            : s.previewTarget,
      }));

      return created;
    },

    openFilePreview: (target) =>
      set({
        previewDossierId: target.id,
        previewTarget: target,
      }),

    openDossierPreview: (dossierId) =>
      set((s) => {
        const matched = s.dossiers.find((d) => d.id === dossierId || d.fileId === dossierId);
        if (!matched) {
          return { previewDossierId: dossierId };
        }
        return {
          previewDossierId: matched.id,
          previewTarget: {
            id: matched.id,
            fileId: matched.fileId,
            fileName: matched.fileName.zh,
            ext: matched.ext,
            sizeLabel: matched.sizeBytes,
            signedUrl: matched.signedUrl,
            projectName: matched.projectName.zh,
            createdAt: matched.createdAt,
            storageDriver: matched.storageDriver,
            sessionId: matched.sessionId,
          },
        };
      }),

    closeDossierPreview: () => set({ previewDossierId: null, previewTarget: null }),

    stopStreaming: () => {
      if (activeAbortCtrl) {
        activeAbortCtrl.abort();
        activeAbortCtrl = null;
      }
    },

    sendInteractivePrompt: (promptText, attachments) => {
      const trimmed = promptText.trim();
      const attList = attachments ?? [];
      if ((!trimmed && attList.length === 0) || get().isStreaming) return;

      const { accessToken, tenantId, locale, setLiveBalance, openLoginModal } = useAuthStore.getState();
      if (!accessToken) {
        openLoginModal();
        return;
      }

      cancelRaf();
      pendingThinkingBuf = '';
      activeThinkingKey = '';
      pendingTextBuf = '';
      activeTextKey = '';

      const abortCtrl = new AbortController();
      activeAbortCtrl = abortCtrl;

      const currentSessId = get().activeSessionId;
      const tempSessId = currentSessId ?? `sess_${Date.now()}`;
      const userTurnId = `u_${Date.now()}`;
      const activeBoundDir = currentSessId
        ? get().sessions.find((it) => it.id === currentSessId)?.boundLocalDir
        : get().draftLocalDir ?? undefined;
      const rawProj = get().selectedProjectId;
      const targetProjectId =
        !rawProj || rawProj === 'all' || !get().projects.some((p) => p.id === rawProj)
          ? DEFAULT_PROJECT_ID
          : rawProj;
      const backendProjectId = targetProjectId === DEFAULT_PROJECT_ID ? '' : targetProjectId;
      const titleSeed = trimmed || attList[0]?.name || '新会话';

      set((s) => {
        const exists = s.sessions.some((item) => item.id === tempSessId);
        const userTurn = {
          id: userTurnId,
          role: 'user' as const,
          markdown: { zh: trimmed, en: trimmed },
          attachments: attList.length > 0 ? attList : undefined,
        };
        if (exists) {
          return {
            activeModule: 'projects',
            activeSessionId: tempSessId,
            isStreaming: true,
            streamingBlocks: [],
            streamingDeliverables: [],
            sessions: s.sessions.map((item) =>
              item.id === tempSessId ? { ...item, turns: [...item.turns, userTurn] } : item,
            ),
          };
        }
        const created: RichSession = {
          id: tempSessId,
          projectId: targetProjectId,
          title: { zh: titleSeed.slice(0, 24), en: titleSeed.slice(0, 28) },
          updatedAt: '刚刚',
          sourceKind: 'chat',
          boundLocalDir: activeBoundDir,
          turns: [userTurn],
        };
        return {
          activeModule: 'projects',
          activeSessionId: tempSessId,
          draftLocalDir: null,
          isStreaming: true,
          streamingBlocks: [],
          streamingDeliverables: [],
          sessions: [created, ...s.sessions],
        };
      });

      const thinkingParts: string[] = [];
      let currentThinkPart = '';
      let finalThinkingMs = 0;
      const replyParts: string[] = [];
      let currentReplyPart = '';
      let resolvedSessionId = tempSessId;
      let totalTokens = 0;
      const liveStepsMap = new Map<string, ToolCallStep>();
      const liveDeliverables: DeliverableRef[] = [];

      const flushCurrentParts = () => {
        if (currentThinkPart) {
          thinkingParts.push(currentThinkPart);
          currentThinkPart = '';
        }
        if (currentReplyPart) {
          replyParts.push(currentReplyPart);
          currentReplyPart = '';
        }
      };

      const ensureRealSessionId = (nextId: string) => {
        if (!nextId || nextId === resolvedSessionId) return;
        const prevId = resolvedSessionId;
        resolvedSessionId = nextId;
        writeSavedSessionId(nextId);
        set((st) => ({
          activeSessionId: st.activeSessionId === prevId ? nextId : st.activeSessionId,
          sessions: st.sessions.map((sess) => (sess.id === prevId ? { ...sess, id: nextId } : sess)),
        }));
      };

      void hubApi
        .streamChat(
          accessToken,
          {
            session_id: currentSessId && !currentSessId.startsWith('sess_') ? currentSessId : '',
            project_id: backendProjectId,
            model: get().selectedModel,
            input: trimmed,
            locale,
            perm_mode: get().permMode,
            bound_local_dir: activeBoundDir ?? null,
            attachments: attList.map((a) => ({
              file_id: a.fileId,
              path: a.path,
              name: a.name,
              ext: a.ext,
              mime_type: a.mimeType,
              size_bytes: a.sizeBytes,
              size_label: a.sizeLabel,
            })),
          },
          (frame) => {
            if (frame.session_id) {
              ensureRealSessionId(frame.session_id);
            }

            switch (frame.type) {
              case 'response.output_item.added': {
                if (!frame.item) break;
                if (frame.item.type === 'reasoning') {
                  flushTypewriterNow();
                  flushCurrentParts();
                  activeThinkingKey = frame.item.id || `rs_${Date.now()}`;
                } else if (frame.item.type === 'message') {
                  flushTypewriterNow();
                  flushCurrentParts();
                  activeTextKey = frame.item.id || `msg_${Date.now()}`;
                  set((st) => ({
                    streamingBlocks: completeThinkingInBlocks(st.streamingBlocks),
                  }));
                } else if (frame.item.type === 'function_call') {
                  flushTypewriterNow();
                  flushCurrentParts();
                  const src = (frame.item.source_kind as ToolCallStep['sourceKind']) ?? 'cloud_calc';
                  const id = frame.item.id || `call_${Date.now()}`;
                  const step: ToolCallStep = {
                    key: id,
                    sourceKind: src,
                    sourceLabel: sourceLabelFor(src),
                    toolName: frame.item.name || 'tool_call',
                    title: {
                      zh: frame.item.title || frame.item.name || '调用工具',
                      en: frame.item.title || frame.item.name || 'Tool Call',
                    },
                    args: frame.item.arguments,
                    detail: { zh: '执行中…', en: 'Running…' },
                    durationMs: 0,
                    status: 'running',
                  };
                  liveStepsMap.set(id, step);
                  set((st) => ({
                    streamingBlocks: upsertToolStepInBlocks(st.streamingBlocks, step),
                  }));
                }
                break;
              }

              case 'response.reasoning_summary_text.delta': {
                if (frame.delta) {
                  const key = frame.item_id || activeThinkingKey || 'rs_default';
                  currentThinkPart += frame.delta;
                  enqueueDelta('thinking', key, frame.delta);
                }
                break;
              }

              case 'response.reasoning_summary_text.done': {
                flushTypewriterNow();
                if (currentThinkPart) {
                  thinkingParts.push(currentThinkPart);
                  currentThinkPart = '';
                }
                if (frame.duration_ms) {
                  finalThinkingMs += frame.duration_ms;
                }
                set((st) => ({
                  streamingBlocks: completeThinkingInBlocks(
                    st.streamingBlocks,
                    frame.item_id || activeThinkingKey,
                    frame.duration_ms,
                  ),
                }));
                break;
              }

              case 'response.output_item.done': {
                if (!frame.item) break;
                if (frame.item.type === 'reasoning') {
                  flushTypewriterNow();
                  if (currentThinkPart) {
                    thinkingParts.push(currentThinkPart);
                    currentThinkPart = '';
                  }
                  set((st) => ({
                    streamingBlocks: completeThinkingInBlocks(
                      st.streamingBlocks,
                      frame.item?.id,
                      frame.item?.duration_ms,
                    ),
                  }));
                } else if (frame.item.type === 'message') {
                  flushTypewriterNow();
                  if (currentReplyPart) {
                    replyParts.push(currentReplyPart);
                    currentReplyPart = '';
                  }
                  set((st) => ({
                    streamingBlocks: completeTextInBlocks(st.streamingBlocks, frame.item?.id),
                  }));
                } else if (frame.item.type === 'function_call_output') {
                  const id = frame.item.id || '';
                  const existing = liveStepsMap.get(id);
                  const src =
                    (frame.item.source_kind as ToolCallStep['sourceKind']) ??
                    existing?.sourceKind ??
                    'cloud_calc';
                  const detailText = frame.item.error || frame.item.output || '';
                  const failed = frame.item.status === 'failed';
                  const produced: ProducedFileItem[] = Array.isArray(frame.item.produced_files)
                    ? frame.item.produced_files.map((pf) => ({
                        path: pf.path,
                        name: pf.name,
                        ext: pf.ext,
                        sizeBytes: pf.size_bytes,
                        sizeLabel: pf.size_label,
                        signedUrl: pf.signed_url,
                      }))
                    : [];
                  const updatedStep: ToolCallStep = {
                    key: id,
                    sourceKind: src,
                    sourceLabel: sourceLabelFor(src),
                    toolName: frame.item.name || existing?.toolName || 'tool_call',
                    title:
                      existing?.title ?? {
                        zh: frame.item.title || frame.item.name || '调用工具',
                        en: frame.item.title || frame.item.name || 'Tool Call',
                      },
                    args: frame.item.arguments || existing?.args,
                    detail: { zh: detailText, en: detailText },
                    durationMs: frame.item.duration_ms ?? frame.duration_ms ?? 120,
                    status: failed ? 'error' : 'ok',
                    producedFiles: produced.length > 0 ? produced : existing?.producedFiles,
                  };
                  liveStepsMap.set(id, updatedStep);
                  set((st) => ({
                    streamingBlocks: upsertToolStepInBlocks(st.streamingBlocks, updatedStep),
                  }));
                }
                break;
              }

              case 'response.tool_call': {
                // Legacy frame compatibility
                if (frame.item) {
                  flushTypewriterNow();
                  flushCurrentParts();
                  const src = (frame.item.source_kind as ToolCallStep['sourceKind']) ?? 'remote_mcp';
                  const id = frame.item.id || `st_${Date.now()}`;
                  const step: ToolCallStep = {
                    key: id,
                    sourceKind: src,
                    sourceLabel: sourceLabelFor(src),
                    toolName: frame.item.name || 'tool_call',
                    title: { zh: frame.item.title || '', en: frame.item.title || '' },
                    detail: { zh: frame.delta || '', en: frame.delta || '' },
                    durationMs: 180,
                    status: 'ok',
                  };
                  liveStepsMap.set(id, step);
                  set((st) => ({
                    streamingBlocks: upsertToolStepInBlocks(st.streamingBlocks, step),
                  }));
                }
                break;
              }

              case 'response.confirm.required': {
                if (frame.confirm) {
                  flushTypewriterNow();
                  const c = frame.confirm;
                  const pendingItem: PendingActionItem = {
                    id: c.ticket_id,
                    kind: 'confirm',
                    ticket: {
                      ticketId: c.ticket_id,
                      targetName: { zh: c.target_name, en: c.target_name },
                      toolName: c.tool_name,
                      riskLevel: c.risk_level === 'high' ? 'high' : 'medium',
                      summary: { zh: c.summary, en: c.summary },
                      argsPreview: c.args_preview,
                      status: 'pending',
                    },
                  };
                  set((st) => ({
                    sessions: st.sessions.map((sess) =>
                      sess.id !== resolvedSessionId
                        ? sess
                        : { ...sess, pendingQueue: [...(sess.pendingQueue ?? []), pendingItem] },
                    ),
                  }));
                }
                break;
              }

              case 'response.ask.required': {
                if (frame.ask) {
                  flushTypewriterNow();
                  const a = frame.ask;
                  const mappedQs: AskQuestionItem[] = a.questions.map((q) => ({
                    id: q.id,
                    question: { zh: q.question, en: q.question },
                    multiSelect: q.multi_select,
                    options: q.options.map((o) => ({
                      value: o.value,
                      label: { zh: o.label, en: o.label },
                    })),
                  }));
                  const pendingItem: PendingActionItem = {
                    id: a.ask_id,
                    kind: 'ask',
                    title: { zh: a.title, en: a.title },
                    subtitle: a.subtitle ? { zh: a.subtitle, en: a.subtitle } : undefined,
                    questions: mappedQs,
                  };
                  set((st) => ({
                    sessions: st.sessions.map((sess) =>
                      sess.id !== resolvedSessionId
                        ? sess
                        : { ...sess, pendingQueue: [...(sess.pendingQueue ?? []), pendingItem] },
                    ),
                  }));
                }
                break;
              }

              case 'response.file_delivery.added': {
                if (frame.deliverable) {
                  const d = frame.deliverable;
                  const delivId = d.file_id || d.dossier_id || `deliv_${Date.now()}`;
                  const refItem: DeliverableRef = {
                    id: delivId,
                    fileId: d.file_id,
                    archivedDossierId: d.dossier_id || undefined,
                    fileName: { zh: d.name, en: d.name },
                    ext: d.ext,
                    sizeLabel: d.size_label,
                    signedUrl: d.signed_url,
                  };
                  if (!liveDeliverables.some((x) => x.id === refItem.id)) {
                    liveDeliverables.push(refItem);
                  }
                  set({
                    streamingDeliverables: [...liveDeliverables],
                  });
                }
                break;
              }

              case 'response.output_text.delta': {
                if (frame.delta) {
                  const key = frame.item_id || activeTextKey || 'msg_default';
                  currentReplyPart += frame.delta;
                  enqueueDelta('text', key, frame.delta);
                }
                break;
              }

              case 'response.completed': {
                if (frame.delta) {
                  try {
                    const meta = JSON.parse(frame.delta) as {
                      session_id?: string;
                      total_tokens?: number;
                      thinking_ms?: number;
                      wallet_balance?: string;
                    };
                    if (meta.session_id) ensureRealSessionId(meta.session_id);
                    if (meta.total_tokens) totalTokens = meta.total_tokens;
                    if (meta.thinking_ms) finalThinkingMs = meta.thinking_ms;
                    if (meta.wallet_balance) setLiveBalance(meta.wallet_balance);
                  } catch {
                    // ignore
                  }
                }
                break;
              }

              default:
                break;
            }
          },
          tenantId,
          abortCtrl.signal,
        )
        .then(() => {
          flushTypewriterNow();
          flushCurrentParts();
          activeAbortCtrl = null;
          const nowTime = new Date().toTimeString().slice(0, 5);
          const finalSteps = Array.from(liveStepsMap.values());
          const fullThinking = thinkingParts.join('\n\n');
          const fullReply = replyParts.join('\n\n');
          set((st) => {
            const finalizedBlocks = finalizeAllBlocks(st.streamingBlocks);
            return {
              isStreaming: false,
              streamingBlocks: [],
              streamingDeliverables: [],
              activeSessionId: resolvedSessionId,
              sessions: st.sessions.map((item) =>
                item.id !== resolvedSessionId && item.id !== tempSessId
                  ? item
                  : {
                      ...item,
                      id: resolvedSessionId,
                      pendingQueue: [],
                      turns: [
                        ...item.turns,
                        {
                          id: `a_${Date.now()}`,
                          role: 'assistant',
                          createdAt: nowTime,
                          thinkingText: fullThinking || undefined,
                          thinkingMs: finalThinkingMs || undefined,
                          tokenLabel: totalTokens > 0 ? `${(totalTokens / 1000).toFixed(1)}k` : undefined,
                          thoughtSteps: finalSteps.length > 0 ? finalSteps : undefined,
                          blocks: finalizedBlocks.length > 0 ? finalizedBlocks : undefined,
                          deliverables: liveDeliverables.length > 0 ? [...liveDeliverables] : undefined,
                          markdown: { zh: fullReply, en: fullReply },
                        },
                      ],
                    },
              ),
            };
          });
        })
        .catch((err: unknown) => {
          flushTypewriterNow();
          flushCurrentParts();
          activeAbortCtrl = null;
          const isAborted = err instanceof DOMException && err.name === 'AbortError';
          const nowTime = new Date().toTimeString().slice(0, 5);
          const finalSteps = Array.from(liveStepsMap.values());
          const fullThinking = thinkingParts.join('\n\n');
          const joinedReply = replyParts.join('\n\n');
          const msg = err instanceof Error ? err.message : '请求失败';
          const fallbackText =
            joinedReply || (isAborted ? '*(已停止生成)*' : `> **提示**：${msg}`);

          set((st) => {
            let finalizedBlocks = finalizeAllBlocks(st.streamingBlocks);
            if (!joinedReply) {
              finalizedBlocks = [
                ...finalizedBlocks,
                { key: `txt_err_${Date.now()}`, kind: 'text', markdown: fallbackText, done: true },
              ];
            }
            return {
              isStreaming: false,
              streamingBlocks: [],
              streamingDeliverables: [],
              sessions: st.sessions.map((item) =>
                item.id !== resolvedSessionId && item.id !== tempSessId
                  ? item
                  : {
                      ...item,
                      pendingQueue: [],
                      turns: [
                        ...item.turns,
                        {
                          id: `a_${Date.now()}`,
                          role: 'assistant',
                          createdAt: nowTime,
                          thinkingText: fullThinking || undefined,
                          thinkingMs: finalThinkingMs || undefined,
                          thoughtSteps: finalSteps.length > 0 ? finalSteps : undefined,
                          blocks: finalizedBlocks.length > 0 ? finalizedBlocks : undefined,
                          deliverables: liveDeliverables.length > 0 ? [...liveDeliverables] : undefined,
                          markdown: { zh: fallbackText, en: fallbackText },
                        },
                      ],
                    },
              ),
            };
          });
        });
    },
  };
});
