import {
  ApiOutlined,
  BellOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  DesktopOutlined,
  DownloadOutlined,
  EditOutlined,
  EllipsisOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LaptopOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MessageOutlined,
  PlusCircleOutlined,
  PushpinFilled,
  PushpinOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  UserOutlined,
  WechatOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Collapse,
  Dropdown,
  Empty,
  Flex,
  Form,
  Input,
  Layout,
  Menu,
  Modal,
  Popover,
  Space,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { type EventInboxItemDTO, hubApi } from '@/api/hubApi';
import { AetherLogo } from '@/components/common/AetherLogo';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { FilePreviewPane } from '@/components/common/FilePreviewPane';
import { pickBrowserLocalFolder } from '@/components/common/pickLocalFolder';
import {
  type SettingsTabKey,
  WorkspaceSettingsModal,
} from '@/components/common/WorkspaceSettingsModal';
import { AssistantModule } from '@/pages/workspace/modules/AssistantModule';
import { ChatStage, type ChatViewTab } from '@/pages/workspace/modules/ChatStage';
import { ConnectorsModule } from '@/pages/workspace/modules/ConnectorsModule';
import { DossierModule } from '@/pages/workspace/modules/DossierModule';
import { SchedulerModule } from '@/pages/workspace/modules/SchedulerModule';
import { filterAuthorizedMenuTree, flattenAuthorizedLeafPaths } from '@/router/adminMenus';
import { useAuthStore } from '@/stores/useAuthStore';
import { DEFAULT_PROJECT_ID, useChatStore, type WorkspaceModule } from '@/stores/useChatStore';
import { L } from '@/types/domain';

const { Sider, Content } = Layout;

interface GroupFormValues {
  name: string;
  localMountPath?: string;
}

export default function WorkspaceLayout() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();

  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const permissions = useAuthStore((s) => s.permissions);
  const liveUserName = useAuthStore((s) => s.liveUserName);
  const liveOrgName = useAuthStore((s) => s.liveOrgName);
  const liveTenantName = useAuthStore((s) => s.liveTenantName);
  const locale = useAuthStore((s) => s.locale);
  const logoutToGuest = useAuthStore((s) => s.logoutToGuest);
  const openLoginModal = useAuthStore((s) => s.openLoginModal);

  const activeModule = useChatStore((s) => s.activeModule);
  const setActiveModule = useChatStore((s) => s.setActiveModule);
  const sessions = useChatStore((s) => s.sessions);
  const projects = useChatStore((s) => s.projects);
  const selectedProjectId = useChatStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useChatStore((s) => s.setSelectedProjectId);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const selectSession = useChatStore((s) => s.selectSession);
  const togglePinSession = useChatStore((s) => s.togglePinSession);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const groupModalOpen = useChatStore((s) => s.groupModalOpen);
  const editingGroupId = useChatStore((s) => s.editingGroupId);
  const openNewGroupModal = useChatStore((s) => s.openNewGroupModal);
  const openEditGroupModal = useChatStore((s) => s.openEditGroupModal);
  const closeGroupModal = useChatStore((s) => s.closeGroupModal);
  const createProject = useChatStore((s) => s.createProject);
  const updateProject = useChatStore((s) => s.updateProject);
  const pcBridgeOnline = useChatStore((s) => s.pcBridgeOnline);
  const togglePcBridge = useChatStore((s) => s.togglePcBridge);
  const connectors = useChatStore((s) => s.connectors);
  const refreshSessionsAndDossiers = useChatStore((s) => s.refreshSessionsAndDossiers);

  const enabledConnectorCount = useMemo(
    () => connectors.filter((c) => c.enabled).length,
    [connectors],
  );
  const expiredConnectorCount = useMemo(
    () =>
      accessToken
        ? connectors.filter(
            (c) => c.enabled && c.userAuthMode !== 'none' && c.myCredential?.status === 'expired',
          ).length
        : 0,
    [accessToken, connectors],
  );

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) return true;
    try {
      return window.localStorage.getItem('aether.ws.sidebarCollapsed') === '1';
    } catch {
      return false;
    }
  });
  const [pendingDeleteSessionId, setPendingDeleteSessionId] = useState<string | null>(null);
  const [activeViewTab, setActiveViewTab] = useState<ChatViewTab>('chat');
  const [expandedKeys, setExpandedKeys] = useState<string[]>(() => projects.map((p) => p.id));
  const [searchOpen, setSearchOpen] = useState(false);
  const [wsKeyword, setWsKeyword] = useState('');
  const [accountPopoverOpen, setAccountPopoverOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxItems, setInboxItems] = useState<EventInboxItemDTO[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>('account');
  const [projForm] = Form.useForm<GroupFormValues>();

  const loadInbox = useCallback(() => {
    if (!accessToken) {
      setInboxItems([]);
      return;
    }
    setInboxLoading(true);
    void hubApi
      .listEventInbox(accessToken, tenantId)
      .then((rows) => setInboxItems(Array.isArray(rows) ? rows : []))
      .catch(() => undefined)
      .finally(() => setInboxLoading(false));
  }, [accessToken, tenantId]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('aether.ws.sidebarCollapsed', next ? '1' : '0');
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);
  const openSettingsAt = (tabKey: SettingsTabKey) => {
    setAccountPopoverOpen(false);
    setSettingsTab(tabKey);
    setSettingsOpen(true);
  };

  const adminTree = filterAuthorizedMenuTree(permissions);
  const adminLeafs = flattenAuthorizedLeafPaths(adminTree);
  const canEnterAdmin = Boolean(accessToken) && adminLeafs.length > 0;

  useEffect(() => {
    document.title = t('app.fullName');
  }, [locale, t]);

  useEffect(() => {
    setActiveViewTab('chat');
  }, [activeSessionId, activeModule]);

  useEffect(() => {
    setExpandedKeys((prev) => {
      const set = new Set(prev);
      let added = false;
      for (const p of projects) {
        if (!set.has(p.id)) {
          set.add(p.id);
          added = true;
        }
      }
      return added ? Array.from(set) : prev;
    });
  }, [projects]);

  // Sync Group Modal form values when opening in Create vs Edit mode
  useEffect(() => {
    if (!groupModalOpen) return;
    if (editingGroupId) {
      const target = projects.find((p) => p.id === editingGroupId);
      if (target) {
        projForm.setFieldsValue({
          name: L(locale, target.name),
          localMountPath: target.localMountPath ?? '',
        });
      }
    } else {
      projForm.setFieldsValue({
        name: '',
        localMountPath: '',
      });
    }
  }, [editingGroupId, groupModalOpen, locale, projForm, projects]);

  const guardAction = (fn: () => void) => {
    if (!accessToken) {
      openLoginModal();
      return;
    }
    fn();
  };

  const handleBrowseLocalFolderInModal = async () => {
    const picked = await pickBrowserLocalFolder();
    if (!picked) return;
    projForm.setFieldValue('localMountPath', picked.displayPath);
    const currentName = String(projForm.getFieldValue('name') ?? '').trim();
    if (!currentName) {
      projForm.setFieldValue('name', picked.folderName);
    }
  };

  const activeSession = accessToken ? sessions.find((s) => s.id === activeSessionId) ?? null : null;
  const activeProject = activeSession?.projectId
    ? projects.find((p) => p.id === activeSession.projectId) ?? null
    : projects.find((p) => p.id === selectedProjectId) ?? projects.find((p) => p.isDefault) ?? null;

  const { traceCount, artifactCount } = useMemo(() => {
    if (!activeSession) return { traceCount: 0, artifactCount: 0 };
    let traces = 0;
    let delivs = 0;
    const wsPaths = new Set<string>();
    for (const turn of activeSession.turns) {
      traces += turn.thoughtSteps?.length ?? 0;
      delivs += turn.deliverables?.length ?? 0;
      for (const att of turn.attachments ?? []) {
        wsPaths.add(att.path || att.fileId || att.name);
      }
      for (const st of turn.thoughtSteps ?? []) {
        for (const pf of st.producedFiles ?? []) {
          if (pf.path) wsPaths.add(pf.path);
        }
      }
    }
    return { traceCount: traces, artifactCount: delivs + wsPaths.size };
  }, [activeSession]);

  const shortUserName = (liveUserName || t('common.notLoggedIn')).split('·')[0].trim();
  const displayTenantName = liveTenantName;
  const avatarInitial = shortUserName.slice(0, 1) || 'U';
  const isHeroBlank = activeModule === 'projects' && !activeSession;

  const moduleLabelMap: Record<Exclude<WorkspaceModule, 'projects'>, string> = {
    assistant: t('workspace.assistant'),
    connectors: t('workspace.connectors'),
    scheduler: t('workspace.scheduler'),
    dossier: t('workspace.dossier'),
  };

  const handleStartNewChat = useCallback(
    (projId?: string) => {
      if (!accessToken) {
        openLoginModal();
        return;
      }
      const targetPid =
        projId ||
        (selectedProjectId && projects.some((p) => p.id === selectedProjectId)
          ? selectedProjectId
          : DEFAULT_PROJECT_ID);
      setExpandedKeys((prev) => (prev.includes(targetPid) ? prev : [...prev, targetPid]));
      setSelectedProjectId(targetPid);
      selectSession(null);
    },
    [accessToken, openLoginModal, projects, selectSession, selectedProjectId, setSelectedProjectId],
  );

  // WorkBuddy-style Groups (tight 6px icon-text gap + flush-aligned child session titles)
  const folderCollapseItems = useMemo(() => {
    const q = wsKeyword.trim().toLowerCase();
    return projects
      .map((proj) => {
        const allChildren = sessions.filter((s) => s.projectId === proj.id);
        const projMatches = !q || L(locale, proj.name).toLowerCase().includes(q);
        const childSessions = q && !projMatches
          ? allChildren.filter((s) => L(locale, s.title).toLowerCase().includes(q))
          : allChildren;
        if (q && !projMatches && childSessions.length === 0) return null;

        const isDraftHere = activeModule === 'projects' && !activeSessionId && selectedProjectId === proj.id;
        const draftMenuItems = isDraftHere
          ? [{ key: `__draft_${proj.id}`, label: t('workspace.newChat') }]
          : [];

        const sessionMenuItems = [
          ...draftMenuItems,
          ...childSessions.map((sess) => ({
            key: sess.id,
            label: (
              <Flex align="center" justify="space-between" gap={6}>
                <Flex align="center" gap={5} style={{ flex: 1, minWidth: 0 }}>
                  {sess.sourceKind === 'event' && (
                    <Tooltip title={t('dossierPage.sourceEvent')}>
                      <ThunderboltOutlined
                        style={{ fontSize: 11.5, color: 'var(--ant-color-warning)', flexShrink: 0 }}
                      />
                    </Tooltip>
                  )}
                  {sess.sourceKind === 'scheduler' && (
                    <Tooltip title={t('dossierPage.sourceScheduler')}>
                      <ClockCircleOutlined
                        style={{ fontSize: 11.5, color: 'var(--ant-color-primary)', flexShrink: 0 }}
                      />
                    </Tooltip>
                  )}
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {L(locale, sess.title)}
                  </span>
                </Flex>
                <span className="dsh-sess-meta" style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                  {sess.pinned ? (
                    <PushpinFilled style={{ fontSize: 10, color: 'var(--ant-color-text-tertiary)' }} />
                  ) : (
                    <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11 }}>
                      {sess.updatedAt.split(' ')[0]}
                    </Typography.Text>
                  )}
                </span>
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      {
                        key: 'pin',
                        icon: <PushpinOutlined />,
                        label: sess.pinned ? t('workspace.unpinSession') : t('workspace.pinSession'),
                        onClick: (info) => {
                          info.domEvent.stopPropagation();
                          togglePinSession(sess.id);
                        },
                      },
                      {
                        key: 'delete',
                        danger: true,
                        icon: <DeleteOutlined />,
                        label: t('workspace.deleteSession'),
                        onClick: (info) => {
                          info.domEvent.stopPropagation();
                          setPendingDeleteSessionId(sess.id);
                        },
                      },
                    ],
                  }}
                >
                  <button
                    type="button"
                    className="dsh-sess-more"
                    aria-label={t('workspace.moreActions')}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <EllipsisOutlined style={{ fontSize: 13 }} />
                  </button>
                </Dropdown>
              </Flex>
            ),
          })),
        ];

        return {
          key: proj.id,
          label: (
            <Flex align="center" gap={5} style={{ minWidth: 0 }}>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontWeight: 500,
                  fontSize: 13.5,
                }}
              >
                {L(locale, proj.name)}
              </span>
              {proj.localMountPath && (
                <Tooltip title={`${t('workspace.localMountedBadge')}: ${proj.localMountPath}`}>
                  <LaptopOutlined style={{ fontSize: 11.5, color: 'var(--ant-color-primary)', flexShrink: 0 }} />
                </Tooltip>
              )}
            </Flex>
          ),
          extra: (
            <Flex align="center" gap={2} className="dsh-ws-actions" onClick={(e) => e.stopPropagation()}>
              {!proj.isDefault && (
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      {
                        key: 'edit',
                        icon: <EditOutlined />,
                        label: t('workspace.editWorkspaceMenu'),
                        onClick: () => {
                          if (!accessToken) {
                            openLoginModal();
                            return;
                          }
                          openEditGroupModal(proj.id);
                        },
                      },
                    ],
                  }}
                >
                  <Button
                    type="text"
                    size="small"
                    title={t('workspace.moreActions')}
                    aria-label={t('workspace.moreActions')}
                    icon={<EllipsisOutlined style={{ fontSize: 14 }} />}
                    style={{ width: 22, height: 22, minWidth: 22, padding: 0 }}
                  />
                </Dropdown>
              )}

              <Tooltip title={t('workspace.newChatInProject')}>
                <Button
                  type="text"
                  size="small"
                  aria-label={t('workspace.newChatInProject')}
                  icon={<PlusCircleOutlined style={{ fontSize: 12.5 }} />}
                  style={{ width: 22, height: 22, minWidth: 22, padding: 0 }}
                  onClick={() => handleStartNewChat(proj.id)}
                />
              </Tooltip>
            </Flex>
          ),
          children:
            sessionMenuItems.length === 0 ? (
              <Typography.Text
                type="secondary"
                style={{ fontSize: 12, padding: '4px 8px 4px 29px', display: 'block' }}
              >
                {t('workspace.emptyFolderSessions')}
              </Typography.Text>
            ) : (
              <Menu
                mode="inline"
                className="dsh-folder-sessions"
                selectedKeys={
                  activeModule === 'projects'
                    ? activeSessionId
                      ? [activeSessionId]
                      : isDraftHere
                        ? [`__draft_${proj.id}`]
                        : []
                    : []
                }
                onClick={({ key }) => {
                  const k = String(key);
                  if (k.startsWith('__draft_')) {
                    selectSession(null);
                  } else {
                    selectSession(k);
                  }
                }}
                items={sessionMenuItems}
              />
            ),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [
    accessToken,
    activeModule,
    activeSessionId,
    handleStartNewChat,
    locale,
    openEditGroupModal,
    openLoginModal,
    projects,
    selectSession,
    selectedProjectId,
    sessions,
    t,
    togglePinSession,
    wsKeyword,
  ]);

  return (
    <Layout style={{ height: '100vh', overflow: 'hidden' }}>
      <a href="#dsh-workspace-main" className="pm-skip-link">
        {t('common.skipToMain')}
      </a>
      {!collapsed && (
        <div
          className="dsh-sider-backdrop"
          aria-hidden="true"
          onClick={toggleCollapsed}
        />
      )}
      <Sider
        className="dsh-workspace-sider"
        width={256}
        collapsedWidth={60}
        collapsed={collapsed}
        style={{
          borderInlineEnd: '0.5px solid var(--ant-color-border)',
        }}
      >
        <Flex vertical justify="space-between" style={{ height: '100%', padding: '12px 10px 10px' }}>
          <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column', flex: 1 }}>
            {/* Top Brand Row */}
            <Flex
              align="center"
              justify={collapsed ? 'center' : 'space-between'}
              style={{ height: 34, paddingInline: collapsed ? 0 : 6, marginBottom: 10 }}
            >
              {!collapsed && (
                <Flex align="center" gap={8} style={{ minWidth: 0 }}>
                  <AetherLogo size={20} />
                  <Typography.Text strong ellipsis style={{ fontSize: 14, letterSpacing: '-0.01em' }}>
                    {t('app.name')}
                  </Typography.Text>
                </Flex>
              )}
              <Button
                type="text"
                size="small"
                shape="circle"
                aria-label={t('common.toggleSidebar')}
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={toggleCollapsed}
              />
            </Flex>

            {/* Primary Action: ⊕ 新会话 */}
            <div style={{ marginBottom: 8 }}>
              {collapsed ? (
                <Tooltip title={t('workspace.newChat')} placement="right">
                  <Button
                    block
                    shape="round"
                    className={`dsh-new-chat-btn${isHeroBlank ? ' is-draft-active' : ''}`}
                    icon={<PlusCircleOutlined />}
                    aria-label={t('workspace.newChat')}
                    onClick={() => handleStartNewChat()}
                  />
                </Tooltip>
              ) : (
                <Button
                  block
                  shape="round"
                  className={`dsh-new-chat-btn${isHeroBlank ? ' is-draft-active' : ''}`}
                  icon={<PlusCircleOutlined />}
                  style={{ height: 36 }}
                  onClick={() => handleStartNewChat()}
                >
                  {t('workspace.newChat')}
                </Button>
              )}
            </div>

            {/* Core Modules Menu */}
            <Menu
              mode="inline"
              inlineCollapsed={collapsed}
              selectedKeys={activeModule === 'projects' ? [] : [activeModule]}
              onClick={({ key }) => guardAction(() => setActiveModule(key as WorkspaceModule))}
              style={{ borderInlineEnd: 'none' }}
              items={[
                {
                  key: 'assistant',
                  icon: <WechatOutlined />,
                  label: (
                    <Flex align="center" justify="space-between">
                      <span>{t('workspace.assistant')}</span>
                      {!collapsed && (
                        <Tag color="success" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                          {t('workspace.wechatBadge')}
                        </Tag>
                      )}
                    </Flex>
                  ),
                },
                {
                  key: 'connectors',
                  icon:
                    collapsed && expiredConnectorCount > 0 ? (
                      <Badge dot offset={[2, 0]} color="var(--ant-color-warning)">
                        <ApiOutlined />
                      </Badge>
                    ) : (
                      <ApiOutlined />
                    ),
                  label: (
                    <Flex align="center" justify="space-between">
                      <span>{t('workspace.connectors')}</span>
                      {!collapsed && (
                        <Space size={5}>
                          {expiredConnectorCount > 0 && (
                            <Tooltip title={t('connectorsPage.boundExpired')}>
                              <Badge status="warning" />
                            </Tooltip>
                          )}
                          <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11.5 }}>
                            {enabledConnectorCount}
                          </Typography.Text>
                        </Space>
                      )}
                    </Flex>
                  ),
                },
                {
                  key: 'scheduler',
                  icon: <ClockCircleOutlined />,
                  label: t('workspace.scheduler'),
                },
                {
                  key: 'dossier',
                  icon: <FolderOpenOutlined />,
                  label: t('workspace.dossier'),
                },
              ]}
            />

            {/* Groups Section (分组 + 🔍 + 📁+) */}
            {!collapsed && accessToken && (
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', marginTop: 14 }}>
                <Flex align="center" justify="space-between" style={{ paddingInline: 8, marginBottom: 4 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('workspace.projectFoldersTitle')}
                  </Typography.Text>
                  <Space size={2}>
                    <Tooltip title={t('workspace.searchWorkspaces')}>
                      <Button
                        type="text"
                        size="small"
                        aria-label={t('workspace.searchWorkspaces')}
                        icon={<SearchOutlined style={{ fontSize: 12.5 }} />}
                        style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
                        onClick={() => setSearchOpen((o) => !o)}
                      />
                    </Tooltip>
                    <Tooltip title={t('workspace.newProject')}>
                      <Button
                        type="text"
                        size="small"
                        aria-label={t('workspace.newProject')}
                        icon={<FolderAddOutlined style={{ fontSize: 13 }} />}
                        style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
                        onClick={() => guardAction(openNewGroupModal)}
                      />
                    </Tooltip>
                  </Space>
                </Flex>

                {searchOpen && (
                  <div style={{ padding: '0 6px 6px' }}>
                    <Input
                      size="small"
                      allowClear
                      value={wsKeyword}
                      onChange={(e) => setWsKeyword(e.target.value)}
                      placeholder={t('workspace.searchWorkspaces')}
                    />
                  </div>
                )}

                <Collapse
                  ghost
                  size="small"
                  className="dsh-folder-collapse"
                  activeKey={expandedKeys}
                  onChange={(keys) => setExpandedKeys(Array.isArray(keys) ? keys : [keys])}
                  expandIcon={({ isActive }) =>
                    isActive ? (
                      <FolderOpenOutlined style={{ color: 'var(--ant-color-primary)' }} />
                    ) : (
                      <FolderOutlined />
                    )
                  }
                  items={folderCollapseItems}
                />
              </div>
            )}
          </div>

          {/* Bottom-Left Account Dock */}
          <div style={{ paddingTop: 8, borderTop: '0.5px solid var(--ant-color-border)' }}>
            {!accessToken ? (
              <Button type="primary" icon={<UserOutlined />} block onClick={openLoginModal}>
                {!collapsed && t('common.login')}
              </Button>
            ) : (
              <Popover
                open={accountPopoverOpen}
                onOpenChange={setAccountPopoverOpen}
                trigger="click"
                placement="topLeft"
                styles={{ container: { padding: 8, borderRadius: 14 } }}
                content={
                  <div className="dsh-account-popover">
                    <div className="dsh-account-pop-head">
                      <Avatar size={34} style={{ backgroundColor: 'var(--ant-color-primary)', flexShrink: 0 }}>
                        {avatarInitial}
                      </Avatar>
                      <div style={{ minWidth: 0 }}>
                        <Typography.Text strong ellipsis style={{ display: 'block', fontSize: 13.5 }}>
                          {shortUserName}
                        </Typography.Text>
                        <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, display: 'block' }}>
                          {displayTenantName}
                        </Typography.Text>
                      </div>
                    </div>

                    <div className="dsh-account-pop-divider" />

                    <div className="dsh-account-pop-menu">
                      {canEnterAdmin && (
                        <button
                          type="button"
                          className="dsh-account-pop-item"
                          onClick={() => {
                            setAccountPopoverOpen(false);
                            void navigate(adminLeafs[0]);
                          }}
                        >
                          <SafetyCertificateOutlined className="dsh-account-pop-icon is-primary" />
                          <span>{t('workspace.enterAdmin')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="dsh-account-pop-item"
                        onClick={() => openSettingsAt('account')}
                      >
                        <SettingOutlined className="dsh-account-pop-icon" />
                        <span>{t('settingsModal.title')}</span>
                      </button>

                      <button
                        type="button"
                        className="dsh-account-pop-item"
                        onClick={() => openSettingsAt('client')}
                      >
                        <DownloadOutlined className="dsh-account-pop-icon" />
                        <span>{t('common.downloadClient')}</span>
                      </button>
                    </div>

                    <div className="dsh-account-pop-divider" />

                    <button
                      type="button"
                      className="dsh-account-pop-item is-danger"
                      onClick={() => {
                        setAccountPopoverOpen(false);
                        logoutToGuest();
                      }}
                    >
                      <LogoutOutlined className="dsh-account-pop-icon" />
                      <span>{t('common.logout')}</span>
                    </button>
                  </div>
                }
              >
                <Button
                  type="text"
                  block
                  style={{
                    height: 44,
                    paddingInline: collapsed ? 0 : 6,
                    justifyContent: collapsed ? 'center' : 'flex-start',
                    textAlign: 'left',
                  }}
                >
                  <Flex align="center" gap={9} style={{ minWidth: 0 }}>
                    <Avatar size={28} style={{ backgroundColor: 'var(--ant-color-primary)', flexShrink: 0, fontSize: 12 }}>
                      {avatarInitial}
                    </Avatar>
                    {!collapsed && (
                      <div style={{ minWidth: 0, lineHeight: 1.25 }}>
                        <Typography.Text strong ellipsis style={{ fontSize: 13, display: 'block', maxWidth: 168 }}>
                          {shortUserName}
                        </Typography.Text>
                        <Typography.Text type="secondary" ellipsis style={{ fontSize: 11, display: 'block', maxWidth: 168 }}>
                          {liveOrgName || displayTenantName}
                        </Typography.Text>
                      </div>
                    )}
                  </Flex>
                </Button>
              </Popover>
            )}
          </div>
        </Flex>
      </Sider>

      {/* Main Content Stage + Right-Side Split File Preview Pane */}
      <Content
        style={{
          display: 'flex',
          flexDirection: 'row',
          height: '100vh',
          background: 'var(--ant-color-bg-container)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            overflow: 'hidden',
          }}
        >
          <header
            style={{
              flexShrink: 0,
              padding: isHeroBlank ? '10px 20px 6px' : activeModule === 'projects' ? '10px 24px 0' : '10px 24px',
              borderBottom: isHeroBlank ? 'none' : '0.5px solid var(--ant-color-border)',
              background: 'var(--ant-color-bg-container)',
            }}
          >
            <Flex align="center" justify="space-between" gap={12} style={{ minHeight: 30 }}>
              <div style={{ minWidth: 0 }}>
                {activeModule === 'projects' && activeSession ? (
                  <Breadcrumb
                    items={[
                      { title: activeProject ? L(locale, activeProject.name) : t('app.name') },
                      { title: L(locale, activeSession.title) },
                    ]}
                  />
                ) : activeModule !== 'projects' ? (
                  <Breadcrumb
                    items={[
                      { title: t('app.name') },
                      { title: moduleLabelMap[activeModule] },
                    ]}
                  />
                ) : (
                  <span />
                )}
              </div>

              <Space size={4} style={{ flexShrink: 0 }}>
                <Popover
                  open={inboxOpen}
                  onOpenChange={(open) => {
                    setInboxOpen(open);
                    if (open) loadInbox();
                  }}
                  trigger="click"
                  placement="bottomRight"
                  title={
                    <Flex align="center" justify="space-between" gap={8}>
                      <span>{t('workspace.eventInbox')}</span>
                      <Space size={4}>
                        <Button
                          type="text"
                          size="small"
                          icon={<ThunderboltOutlined />}
                          loading={inboxLoading}
                          onClick={() => {
                            if (!accessToken) return;
                            setInboxLoading(true);
                            void hubApi
                              .simulateEvent(accessToken, {}, tenantId)
                              .then(() => {
                                void message.success(t('workspace.inboxSimulatedToast'));
                                loadInbox();
                                setTimeout(() => {
                                  loadInbox();
                                  void refreshSessionsAndDossiers();
                                }, 4000);
                              })
                              .catch((err: unknown) =>
                                message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                              )
                              .finally(() => setInboxLoading(false));
                          }}
                        >
                          {t('workspace.inboxSimulateBtn')}
                        </Button>
                        <Button
                          type="text"
                          size="small"
                          aria-label={t('common.refresh')}
                          icon={<ReloadOutlined spin={inboxLoading} />}
                          onClick={loadInbox}
                        />
                      </Space>
                    </Flex>
                  }
                  content={
                    <div style={{ width: 340, maxHeight: 380, overflowY: 'auto', padding: '4px 0' }}>
                      {inboxItems.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} />
                      ) : (
                        <Flex vertical gap={8}>
                          {inboxItems.map((ev) => {
                            const sevColor =
                              ev.severity === 'critical'
                                ? 'error'
                                : ev.severity === 'warning'
                                  ? 'warning'
                                  : 'processing';
                            return (
                              <div
                                key={ev.id}
                                style={{
                                  padding: '8px 10px',
                                  borderRadius: 8,
                                  border: '0.5px solid var(--ant-color-border)',
                                  background: 'var(--ant-color-fill-quaternary)',
                                }}
                              >
                                <Flex align="center" justify="space-between" gap={6}>
                                  <Space size={4} wrap>
                                    <Tag color={sevColor} style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                      {ev.severity === 'critical'
                                        ? t('admin.events.severityCritical')
                                        : ev.severity === 'warning'
                                          ? t('admin.events.severityWarning')
                                          : t('admin.events.severityInfo')}
                                    </Tag>
                                    <Typography.Text strong style={{ fontSize: 12.5 }}>
                                      {ev.entity_name || ev.source_code}
                                    </Typography.Text>
                                  </Space>
                                  <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11 }}>
                                    {ev.occurred_at}
                                  </Typography.Text>
                                </Flex>
                                <Typography.Paragraph
                                  style={{ fontSize: 12.5, margin: '6px 0 6px' }}
                                  ellipsis={{ rows: 2, tooltip: ev.summary }}
                                >
                                  {ev.summary}
                                </Typography.Paragraph>
                                <Flex align="center" justify="space-between">
                                  <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                    {ev.status === 'triaging'
                                      ? t('workspace.inboxTriaging')
                                      : ev.status === 'triaged'
                                        ? t('workspace.inboxTriaged')
                                        : ev.status === 'coalesced'
                                          ? t('workspace.inboxCoalesced')
                                          : ev.status}
                                  </Tag>
                                  {ev.triage_session_id && (
                                    <Button
                                      type="link"
                                      size="small"
                                      icon={<MessageOutlined />}
                                      style={{ padding: 0, height: 'auto', fontSize: 12 }}
                                      onClick={() => {
                                        const sid = ev.triage_session_id!;
                                        setInboxOpen(false);
                                        void refreshSessionsAndDossiers().then(() => selectSession(sid));
                                      }}
                                    >
                                      {t('workspace.inboxViewTriage')}
                                    </Button>
                                  )}
                                </Flex>
                              </div>
                            );
                          })}
                        </Flex>
                      )}
                    </div>
                  }
                >
                  <Badge count={inboxItems.length} size="small" overflowCount={99} offset={[-3, 3]}>
                    <Button
                      type="text"
                      size="small"
                      shape="circle"
                      aria-label={t('workspace.eventInbox')}
                      icon={<BellOutlined />}
                    />
                  </Badge>
                </Popover>

                <Tooltip title={pcBridgeOnline ? t('workspace.pcReady') : t('workspace.pcPaused')}>
                  <Button
                    type="text"
                    size="small"
                    shape="circle"
                    aria-label={t('workspace.pcReady')}
                    onClick={togglePcBridge}
                    icon={
                      <DesktopOutlined
                        style={{
                          color: pcBridgeOnline ? 'var(--ant-color-success)' : 'var(--ant-color-text-tertiary)',
                        }}
                      />
                    }
                  />
                </Tooltip>
              </Space>
            </Flex>

            {activeModule === 'projects' && activeSession && (
              <Tabs
                size="small"
                activeKey={activeViewTab}
                onChange={(k) => setActiveViewTab(k as ChatViewTab)}
                tabBarStyle={{ marginBottom: 0, borderBottom: 'none' }}
                items={[
                  { key: 'chat', label: t('workspace.tabChat') },
                  {
                    key: 'trace',
                    label: `${t('workspace.tabTrace')}${traceCount > 0 ? ` (${traceCount})` : ''}`,
                  },
                  {
                    key: 'artifacts',
                    label: `${t('workspace.tabArtifacts')}${artifactCount > 0 ? ` (${artifactCount})` : ''}`,
                  },
                ]}
              />
            )}
          </header>

          {!accessToken && <Alert banner type="info" showIcon title={t('auth.guestBanner')} />}

          <main
            id="dsh-workspace-main"
            tabIndex={-1}
            style={{
              flex: 1,
              minHeight: 0,
              outline: 'none',
              overflowY: activeModule === 'projects' ? 'hidden' : 'auto',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {activeModule === 'assistant' && <AssistantModule />}
            {activeModule === 'connectors' && <ConnectorsModule />}
            {activeModule === 'scheduler' && <SchedulerModule />}
            {activeModule === 'dossier' && <DossierModule />}
            {activeModule === 'projects' && <ChatStage activeViewTab={activeViewTab} />}
          </main>
        </div>

        <FilePreviewPane />
      </Content>

      {/* Zero-Cognitive-Load Group Create / Edit Modal (Cloud Sandbox Auto-Workspace + Optional Native Folder Picker) */}
      <Modal
        open={groupModalOpen}
        centered
        title={editingGroupId ? t('workspace.editProjectModalTitle') : t('workspace.newProjectModalTitle')}
        onCancel={closeGroupModal}
        okText={editingGroupId ? t('common.save') : t('workspace.createAndChatBtn')}
        cancelText={t('common.cancel')}
        onOk={() => projForm.submit()}
      >
        <Form<GroupFormValues>
          form={projForm}
          layout="vertical"
          onFinish={(vals) => {
            if (editingGroupId) {
              updateProject(editingGroupId, vals.name, vals.localMountPath);
            } else {
              createProject(vals.name, vals.localMountPath);
            }
            projForm.resetFields();
            closeGroupModal();
            void message.success(t('common.savedSuccess'));
          }}
        >
          <Form.Item name="name" label={t('workspace.projectName')} rules={[{ required: true }]}>
            <Input placeholder={t('workspace.projectNamePlaceholder')} />
          </Form.Item>

          <Form.Item
            style={{ marginBottom: 0 }}
            label={t('workspace.localMountPathLabel')}
            extra={t('workspace.workspaceModeCloud')}
          >
            <Space.Compact style={{ width: '100%' }}>
              <Form.Item name="localMountPath" noStyle>
                <Input allowClear spellCheck={false} placeholder={t('workspace.localMountPlaceholder')} />
              </Form.Item>
              <Button icon={<FolderOpenOutlined />} onClick={() => void handleBrowseLocalFolderInModal()}>
                {t('workspace.workspaceModeLocal')}
              </Button>
            </Space.Compact>
          </Form.Item>
        </Form>
      </Modal>

      <ConfirmModal
        open={Boolean(pendingDeleteSessionId)}
        title={t('workspace.deleteSessionConfirmTitle')}
        description={t('workspace.deleteSessionConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setPendingDeleteSessionId(null)}
        onConfirm={() => {
          if (pendingDeleteSessionId) {
            deleteSession(pendingDeleteSessionId);
          }
          setPendingDeleteSessionId(null);
        }}
      />

      {/* Split-Pane Centered Settings Modal (Account & Balance / General / Client) */}
      <WorkspaceSettingsModal
        key={`${settingsTab}-${settingsOpen ? '1' : '0'}`}
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
      />
    </Layout>
  );
}
