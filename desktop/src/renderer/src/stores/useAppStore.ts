import { create } from 'zustand';
import { desktopHubRequest, desktopLogin, desktopRegister, desktopStreamResponses } from '@/api/client';
import i18n from '@/i18n';
import type { ColorScheme } from '@/theme/antdTheme';
import type { BridgeConnectionState, SupportedLocale, WorkspaceModuleKey } from '../../../shared/types';

export type DesktopPermMode = 'workspace_edit' | 'confirm' | 'readonly';

export interface DesktopProject {
  id: string;
  nameZh: string;
  nameEn: string;
  localMountPath?: string;
  isDefault?: boolean;
}

export interface DesktopTurn {
  id: string;
  role: 'user' | 'assistant';
  markdownZh: string;
  markdownEn: string;
}

export interface DesktopSession {
  id: string;
  projectId: string;
  titleZh: string;
  titleEn: string;
  updatedAt: string;
  turns: DesktopTurn[];
}

export interface DesktopModelItem {
  id: string;
  model_code: string;
  display_name: string;
  is_default: boolean;
}

export interface DesktopConnectorItem {
  id: string;
  code: string;
  name: string;
  avg_latency_ms: number;
  enabled: boolean;
}

export interface DesktopDossierItem {
  id: string;
  file_name: string;
  ext: string;
  size_label: string;
  created_at: string;
  signed_url: string;
  session_id?: string;
}

export interface DesktopScheduledTaskItem {
  id: string;
  name: string;
  cron_expr: string;
  enabled: boolean;
}

export interface DesktopAssistantChannelItem {
  id: string;
  name: string;
  scope_label: string;
  status: string;
}

interface DesktopAppState {
  loggedIn: boolean;
  loginModalOpen: boolean;
  registerEnabled: boolean;
  wechatEnabled: boolean;
  accessToken: string | null;
  userName: string;
  walletBalance: string;
  canEnterAdmin: boolean;
  activeModule: WorkspaceModuleKey;
  locale: SupportedLocale;
  colorScheme: ColorScheme;
  bridgeState: BridgeConnectionState;
  permMode: DesktopPermMode;
  settingsOpen: boolean;
  allowedDirs: string[];
  projects: DesktopProject[];
  selectedProjectId: string;
  sessions: DesktopSession[];
  activeSessionId: string | null;
  availableModels: DesktopModelItem[];
  selectedModel: string;
  connectors: DesktopConnectorItem[];
  dossiers: DesktopDossierItem[];
  scheduledTasks: DesktopScheduledTaskItem[];
  assistantChannels: DesktopAssistantChannelItem[];
  streamingText: string;
  isStreaming: boolean;
  previewDossierId: string | null;
  groupModalOpen: boolean;
  editingGroupId: string | null;
  setActiveModule: (m: WorkspaceModuleKey) => void;
  setLocale: (locale: SupportedLocale) => void;
  toggleColorScheme: () => void;
  setBridgeState: (state: BridgeConnectionState) => void;
  toggleBridgePause: () => void;
  setPermMode: (mode: DesktopPermMode) => void;
  setSettingsOpen: (open: boolean) => void;
  setSelectedModel: (model: string) => void;
  loginWithPassword: (phone: string, password: string) => Promise<void>;
  registerWithPassword: (payload: {
    phone: string;
    name: string;
    password: string;
    company_name?: string;
  }) => Promise<void>;
  hydrateSession: () => Promise<void>;
  reloadWorkspaceData: () => Promise<void>;
  logout: () => void;
  openLoginModal: () => void;
  closeLoginModal: () => void;
  openNewGroupModal: () => void;
  openEditGroupModal: (id: string) => void;
  closeGroupModal: () => void;
  addAllowedDir: (dir: string) => void;
  removeAllowedDir: (dir: string) => void;
  createProject: (name: string, localMountPath?: string) => Promise<void>;
  updateProject: (id: string, name: string, localMountPath?: string) => void;
  setSelectedProjectId: (projectId: string) => void;
  selectSession: (id: string | null) => Promise<void>;
  setPreviewDossierId: (id: string | null) => void;
  createScheduledTask: (name: string, cronExpr: string) => Promise<void>;
  toggleScheduledTask: (id: string, enabled: boolean) => Promise<void>;
  sendMessage: (content: string) => void;
}

const initialToken = localStorage.getItem('aether.desktop.token');

export const useAppStore = create<DesktopAppState>((set, get) => ({
  loggedIn: Boolean(initialToken),
  loginModalOpen: !initialToken,
  registerEnabled: true,
  wechatEnabled: true,
  accessToken: initialToken,
  userName: '',
  walletBalance: '0.00',
  canEnterAdmin: false,
  activeModule: 'projects',
  locale: (localStorage.getItem('aether.desktop.locale') as SupportedLocale | null) ?? 'zh-CN',
  colorScheme: (localStorage.getItem('aether.desktop.theme') as ColorScheme | null) ?? 'light',
  bridgeState: 'offline',
  permMode: 'workspace_edit',
  settingsOpen: false,
  allowedDirs: [],
  projects: [],
  selectedProjectId: '',
  sessions: [],
  activeSessionId: null,
  availableModels: [],
  selectedModel: '',
  connectors: [],
  dossiers: [],
  scheduledTasks: [],
  assistantChannels: [],
  streamingText: '',
  isStreaming: false,
  previewDossierId: null,
  groupModalOpen: false,
  editingGroupId: null,

  setActiveModule: (activeModule) => set({ activeModule }),
  setLocale: (locale) => {
    localStorage.setItem('aether.desktop.locale', locale);
    void i18n.changeLanguage(locale);
    void window.api?.setLocale(locale);
    set({ locale });
  },
  toggleColorScheme: () =>
    set((s) => {
      const next: ColorScheme = s.colorScheme === 'light' ? 'dark' : 'light';
      localStorage.setItem('aether.desktop.theme', next);
      return { colorScheme: next };
    }),
  setBridgeState: (bridgeState) => set({ bridgeState }),
  toggleBridgePause: () => {
    void window.api?.toggleBridgePause();
    set((s) => ({ bridgeState: s.bridgeState === 'online' ? 'paused' : 'online' }));
  },
  setPermMode: (permMode) => set({ permMode }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSelectedModel: (selectedModel) => set({ selectedModel }),

  loginWithPassword: async (phone, password) => {
    const token = await desktopLogin(phone.trim(), password);
    localStorage.setItem('aether.desktop.token', token);
    set({ accessToken: token, loggedIn: true, loginModalOpen: false });
    await get().hydrateSession();
  },

  registerWithPassword: async (payload) => {
    const token = await desktopRegister(payload);
    localStorage.setItem('aether.desktop.token', token);
    set({ accessToken: token, loggedIn: true, loginModalOpen: false });
    await get().hydrateSession();
  },

  hydrateSession: async () => {
    void desktopHubRequest<{ register_enabled: boolean; wechat_login_enabled: boolean }>(
      '/api/v1/auth/public-config',
    )
      .then((cfg) => {
        set({
          registerEnabled: cfg.register_enabled,
          wechatEnabled: cfg.wechat_login_enabled,
        });
      })
      .catch(() => undefined);

    const token = get().accessToken;
    if (!token) {
      set({ loggedIn: false, loginModalOpen: true });
      return;
    }
    try {
      const me = await desktopHubRequest<{
        user?: {
          name?: string;
          is_super_admin?: boolean;
          permissions?: string[];
        };
        wallet_balance?: string;
      }>('/api/v1/auth/me', token);
      const perms = me.user?.permissions ?? [];
      set({
        loggedIn: true,
        loginModalOpen: false,
        userName: me.user?.name || 'User',
        walletBalance: me.wallet_balance ?? '0.00',
        canEnterAdmin: Boolean(me.user?.is_super_admin) || perms.includes('admin.dashboard'),
      });
      await get().reloadWorkspaceData();
    } catch {
      localStorage.removeItem('aether.desktop.token');
      set({
        accessToken: null,
        loggedIn: false,
        loginModalOpen: true,
        userName: '',
        walletBalance: '0.00',
        canEnterAdmin: false,
      });
    }
  },

  reloadWorkspaceData: async () => {
    const token = get().accessToken;
    if (!token) return;
    const [modelsRes, projRes, sessRes, connRes, dosRes, schedRes, chRes] = await Promise.allSettled([
      desktopHubRequest<DesktopModelItem[]>('/api/v1/models', token),
      desktopHubRequest<Array<{ id: string; name: string; local_mount_path?: string; is_default?: boolean }>>(
        '/api/v1/projects',
        token,
      ),
      desktopHubRequest<{ list?: Array<{ id: string; project_id?: string; title: string; updated_at: string }> } | Array<{ id: string; project_id?: string; title: string; updated_at: string }>>(
        '/api/v1/sessions',
        token,
      ),
      desktopHubRequest<DesktopConnectorItem[]>('/api/v1/connectors', token),
      desktopHubRequest<DesktopDossierItem[]>('/api/v1/dossier/files', token),
      desktopHubRequest<DesktopScheduledTaskItem[]>('/api/v1/scheduled-tasks', token),
      desktopHubRequest<DesktopAssistantChannelItem[]>('/api/v1/assistants/channels', token),
    ]);

    const models = modelsRes.status === 'fulfilled' && Array.isArray(modelsRes.value) ? modelsRes.value : [];
    const defaultModel = models.find((m) => m.is_default)?.model_code ?? models[0]?.model_code ?? '';

    const projects: DesktopProject[] =
      projRes.status === 'fulfilled' && Array.isArray(projRes.value)
        ? projRes.value.map((p) => ({
            id: p.id,
            nameZh: p.name,
            nameEn: p.name,
            localMountPath: p.local_mount_path || undefined,
            isDefault: p.is_default,
          }))
        : [];

    const rawSessions =
      sessRes.status === 'fulfilled'
        ? Array.isArray(sessRes.value)
          ? sessRes.value
          : (sessRes.value?.list ?? [])
        : [];
    const fallbackProjId = projects[0]?.id ?? '';
    const sessions: DesktopSession[] = rawSessions.map((s) => ({
      id: s.id,
      projectId: s.project_id || fallbackProjId,
      titleZh: s.title,
      titleEn: s.title,
      updatedAt: s.updated_at,
      turns: [],
    }));

    set((prev) => ({
      availableModels: models,
      selectedModel:
        prev.selectedModel && models.some((m) => m.model_code === prev.selectedModel)
          ? prev.selectedModel
          : defaultModel,
      projects,
      selectedProjectId: prev.selectedProjectId || fallbackProjId,
      sessions,
      connectors: connRes.status === 'fulfilled' && Array.isArray(connRes.value) ? connRes.value : [],
      dossiers: dosRes.status === 'fulfilled' && Array.isArray(dosRes.value) ? dosRes.value : [],
      scheduledTasks: schedRes.status === 'fulfilled' && Array.isArray(schedRes.value) ? schedRes.value : [],
      assistantChannels: chRes.status === 'fulfilled' && Array.isArray(chRes.value) ? chRes.value : [],
    }));
  },

  logout: () => {
    localStorage.removeItem('aether.desktop.token');
    set({
      accessToken: null,
      loggedIn: false,
      loginModalOpen: true,
      userName: '',
      walletBalance: '0.00',
      canEnterAdmin: false,
      projects: [],
      sessions: [],
      activeSessionId: null,
      availableModels: [],
      selectedModel: '',
      connectors: [],
      dossiers: [],
      scheduledTasks: [],
      assistantChannels: [],
    });
  },

  openLoginModal: () => set({ loginModalOpen: true }),
  closeLoginModal: () => set({ loginModalOpen: false }),
  openNewGroupModal: () => set({ groupModalOpen: true, editingGroupId: null }),
  openEditGroupModal: (editingGroupId) => set({ groupModalOpen: true, editingGroupId }),
  closeGroupModal: () => set({ groupModalOpen: false, editingGroupId: null }),
  addAllowedDir: (dir) =>
    set((s) => (s.allowedDirs.includes(dir) ? s : { allowedDirs: [...s.allowedDirs, dir] })),
  removeAllowedDir: (dir) =>
    set((s) => ({ allowedDirs: s.allowedDirs.filter((d) => d !== dir) })),

  createProject: async (name, localMountPath) => {
    const cleanPath = localMountPath?.trim() || undefined;
    const token = get().accessToken;
    let createdId = `dproj_${Date.now()}`;
    if (token) {
      try {
        const res = await desktopHubRequest<{ id: string }>(
          '/api/v1/projects',
          token,
          undefined,
          'POST',
          { name, local_mount_path: cleanPath ?? '' },
        );
        if (res?.id) createdId = res.id;
      } catch {
        // fallback to local group id if offline
      }
    }
    set((s) => {
      const next: DesktopProject = {
        id: createdId,
        nameZh: name,
        nameEn: name,
        localMountPath: cleanPath,
      };
      const nextAllowed =
        cleanPath && !s.allowedDirs.includes(cleanPath)
          ? [...s.allowedDirs, cleanPath]
          : s.allowedDirs;
      return {
        projects: [next, ...s.projects],
        allowedDirs: nextAllowed,
        selectedProjectId: next.id,
        activeSessionId: null,
        activeModule: 'projects',
      };
    });
  },

  updateProject: (id, name, localMountPath) =>
    set((s) => {
      const cleanPath = localMountPath?.trim() || undefined;
      const nextAllowed =
        cleanPath && !s.allowedDirs.includes(cleanPath)
          ? [...s.allowedDirs, cleanPath]
          : s.allowedDirs;
      return {
        allowedDirs: nextAllowed,
        projects: s.projects.map((p) =>
          p.id !== id
            ? p
            : {
                ...p,
                nameZh: name,
                nameEn: name,
                localMountPath: cleanPath,
              },
        ),
      };
    }),

  setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),

  selectSession: async (activeSessionId) => {
    set((s) => {
      const found = activeSessionId ? s.sessions.find((it) => it.id === activeSessionId) : null;
      return {
        activeSessionId,
        activeModule: 'projects',
        selectedProjectId: found ? found.projectId : s.selectedProjectId,
      };
    });
    const token = get().accessToken;
    if (!activeSessionId || !token) return;
    try {
      const turns = await desktopHubRequest<Array<{ id: string; role: 'user' | 'assistant'; content_md: string }>>(
        `/api/v1/sessions/${activeSessionId}/turns`,
        token,
      );
      if (Array.isArray(turns)) {
        set((s) => ({
          sessions: s.sessions.map((sess) =>
            sess.id !== activeSessionId
              ? sess
              : {
                  ...sess,
                  turns: turns.map((t) => ({
                    id: t.id,
                    role: t.role,
                    markdownZh: t.content_md,
                    markdownEn: t.content_md,
                  })),
                },
          ),
        }));
      }
    } catch {
      // keep existing turns
    }
  },

  setPreviewDossierId: (id) => set({ activeModule: 'dossier', previewDossierId: id }),

  createScheduledTask: async (name, cronExpr) => {
    const token = get().accessToken;
    if (!token) return;
    await desktopHubRequest('/api/v1/scheduled-tasks', token, undefined, 'POST', {
      name,
      cron_expr: cronExpr,
      prompt: name,
      enabled: true,
    });
    await get().reloadWorkspaceData();
  },

  toggleScheduledTask: async (id, enabled) => {
    set((s) => ({
      scheduledTasks: s.scheduledTasks.map((it) => (it.id === id ? { ...it, enabled } : it)),
    }));
  },

  sendMessage: (content) => {
    const trimmed = content.trim();
    const token = get().accessToken;
    if (!trimmed || get().isStreaming) return;
    if (!token) {
      set({ loginModalOpen: true });
      return;
    }

    const tempSessId = get().activeSessionId ?? `dsess_${Date.now()}`;
    set((s) => {
      const exists = s.sessions.some((it) => it.id === tempSessId);
      const uTurn: DesktopTurn = {
        id: `du_${Date.now()}`,
        role: 'user',
        markdownZh: trimmed,
        markdownEn: trimmed,
      };
      return {
        activeSessionId: tempSessId,
        isStreaming: true,
        streamingText: '',
        sessions: exists
          ? s.sessions.map((it) => (it.id === tempSessId ? { ...it, turns: [...it.turns, uTurn] } : it))
          : [
              {
                id: tempSessId,
                projectId: s.selectedProjectId,
                titleZh: trimmed.slice(0, 18),
                titleEn: trimmed.slice(0, 24),
                updatedAt: 'Now',
                turns: [uTurn],
              },
              ...s.sessions,
            ],
      };
    });

    const runLive = async () => {
      let fullText = '';
      let resolvedSessId = tempSessId;
      let flushTimer: ReturnType<typeof setTimeout> | null = null;

      const flushFrame = () => {
        flushTimer = null;
        set({ streamingText: fullText });
      };

      try {
        await desktopStreamResponses(
          token,
          {
            model: get().selectedModel || undefined,
            session_id: tempSessId.startsWith('dsess_') ? undefined : tempSessId,
            project_id: get().selectedProjectId || undefined,
            input: trimmed,
            locale: get().locale,
          },
          (frame) => {
            if (frame.session_id && frame.session_id !== resolvedSessId) {
              const nextId = frame.session_id;
              set((s) => ({
                activeSessionId: nextId,
                sessions: s.sessions.map((it) => (it.id === resolvedSessId ? { ...it, id: nextId } : it)),
              }));
              resolvedSessId = nextId;
            }
            if (frame.type === 'response.output_text.delta' && frame.delta) {
              fullText += frame.delta;
              if (!flushTimer) {
                flushTimer = setTimeout(flushFrame, 36);
              }
            } else if (frame.type === 'error') {
              const errMsg = (frame as unknown as { message?: string }).message ?? String(i18n.t('err.internal'));
              fullText = `> ⚠️ ${errMsg}`;
            }
          },
        );
        if (flushTimer) {
          clearTimeout(flushTimer);
        }
        set((s) => ({
          isStreaming: false,
          streamingText: '',
          sessions: s.sessions.map((it) =>
            it.id !== resolvedSessId
              ? it
              : {
                  ...it,
                  turns: [
                    ...it.turns,
                    { id: `da_${Date.now()}`, role: 'assistant', markdownZh: fullText, markdownEn: fullText },
                  ],
                },
          ),
        }));
      } catch (err) {
        if (flushTimer) {
          clearTimeout(flushTimer);
        }
        const errText = `> ⚠️ ${err instanceof Error ? err.message : String(i18n.t('err.network'))}`;
        set((s) => ({
          isStreaming: false,
          streamingText: '',
          sessions: s.sessions.map((it) =>
            it.id !== resolvedSessId
              ? it
              : {
                  ...it,
                  turns: [
                    ...it.turns,
                    { id: `da_${Date.now()}`, role: 'assistant', markdownZh: errText, markdownEn: errText },
                  ],
                },
          ),
        }));
      }
    };
    void runLive();
  },
}));
