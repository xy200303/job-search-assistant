import {
  BellOutlined,
  CompassOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  AudioOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  DesktopOutlined,
  DownloadOutlined,
  EllipsisOutlined,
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
  Dropdown,
  Empty,
  Flex,
  Input,
  Layout,
  Menu,
  Popover,
  Space,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { type EventInboxItemDTO, hubApi } from '@/api/hubApi';
import { AetherLogo } from '@/components/common/AetherLogo';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { FilePreviewPane } from '@/components/common/FilePreviewPane';
import {
  type SettingsTabKey,
  WorkspaceSettingsModal,
} from '@/components/common/WorkspaceSettingsModal';
import { AssistantModule } from '@/pages/workspace/modules/AssistantModule';
import { ChatStage, type ChatViewTab } from '@/pages/workspace/modules/ChatStage';
import { SchedulerModule } from '@/pages/workspace/modules/SchedulerModule';
import { filterAuthorizedMenuTree, flattenAuthorizedLeafPaths } from '@/router/adminMenus';
import { useAuthStore } from '@/stores/useAuthStore';
import { DEFAULT_PROJECT_ID, useChatStore, type WorkspaceModule } from '@/stores/useChatStore';
import { L } from '@/types/domain';

const { Sider, Content } = Layout;
const ResumeBook = lazy(() => import('@/pages/career/ResumeBook'));
const CareerAtlas = lazy(() => import('@/pages/career/CareerAtlas'));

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
  const [showResumes, setShowResumes] = useState(false);
  const [showAtlas, setShowAtlas] = useState(false);

  const activeModule = useChatStore((s) => s.activeModule);
  const setActiveModule = useChatStore((s) => s.setActiveModule);
  const sessions = useChatStore((s) => s.sessions);
  const setSelectedProjectId = useChatStore((s) => s.setSelectedProjectId);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const selectSession = useChatStore((s) => s.selectSession);
  const togglePinSession = useChatStore((s) => s.togglePinSession);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const pcBridgeOnline = useChatStore((s) => s.pcBridgeOnline);
  const togglePcBridge = useChatStore((s) => s.togglePcBridge);
  const refreshSessionsAndDossiers = useChatStore((s) => s.refreshSessionsAndDossiers);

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
  const [searchOpen, setSearchOpen] = useState(false);
  const [wsKeyword, setWsKeyword] = useState('');
  const [accountPopoverOpen, setAccountPopoverOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxItems, setInboxItems] = useState<EventInboxItemDTO[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>('account');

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

  const guardAction = (fn: () => void) => {
    if (!accessToken) {
      openLoginModal();
      return;
    }
    fn();
  };

  const activeSession = accessToken ? sessions.find((s) => s.id === activeSessionId) ?? null : null;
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
    scheduler: t('workspace.scheduler'),
  };

  const [inputVal, setInputVal] = useState('');
  const isStreaming = useChatStore((state) => state.isStreaming);
  const actions = [
    { key: 'analyze', icon: <FileSearchOutlined />, label: t('workspace.analyzeJob'), prompt: t('workspace.analyzeJobPrompt') },
    { key: 'jobs', icon: <SearchOutlined />, label: t('workspace.prompt1Title'), prompt: t('workspace.prompt1Desc') },
    { key: 'resume', icon: <FileTextOutlined />, label: t('workspace.improveResume'), prompt: t('workspace.improveResumePrompt') },
    { key: 'explore', icon: <CompassOutlined />, label: t('workspace.exploreCareers'), prompt: t('workspace.prompt3Desc') },
    { key: 'interview', icon: <AudioOutlined />, label: t('workspace.prompt4Title'), prompt: t('workspace.prompt4Desc') },
  ];
  const closeMobileSidebar = () => {
    if (window.innerWidth <= 768) setCollapsed(true);
  };

  const handleStartNewChat = (prompt = '') => guardAction(() => {
    setSelectedProjectId(DEFAULT_PROJECT_ID);
    selectSession(null);
    setActiveViewTab('chat');
    setInputVal((value) => {
      const previous = actions.find((action) => value === action.prompt || value.startsWith(action.prompt + '\n'));
      const draft = previous ? value.slice(previous.prompt.length).trimStart() : value;
      return [prompt, draft].filter(Boolean).join('\n');
    });
    setWsKeyword('');
    setSearchOpen(false);
    closeMobileSidebar();
  });

  const openSession = (id: string) => {
    selectSession(id);
    if (actions.some(({ prompt }) => inputVal === prompt)) setInputVal('');
    setActiveViewTab('chat');
    closeMobileSidebar();
  };

  const sessionMenuItems = useMemo(() => {
    const query = wsKeyword.trim().toLowerCase();
    return sessions
      .filter((sess) => L(locale, sess.title).toLowerCase().includes(query))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      .map((sess) => ({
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
      }));
  }, [locale, sessions, t, togglePinSession, wsKeyword]);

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
          <div className="dsh-sidebar-body">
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

            <Menu
              className="dsh-career-actions"
              mode="inline"
              inlineCollapsed={collapsed}
              selectable={false}
              items={actions.map(({ key, icon, label, prompt }) => ({
                key, icon, label, disabled: isStreaming,
                onClick: () => {
                  if (key !== 'explore') return handleStartNewChat(prompt);
                  closeMobileSidebar();
                  if (!accessToken) return openLoginModal();
                  setShowAtlas(true);
                },
              }))}
            />

            <Menu
              mode="inline"
              inlineCollapsed={collapsed}
              selectedKeys={activeModule === 'projects' ? [] : [activeModule]}
              onClick={({ key }) => guardAction(() => {
                setActiveModule(key as WorkspaceModule);
                closeMobileSidebar();
              })}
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
                  key: 'scheduler',
                  icon: <ClockCircleOutlined />,
                  label: t('workspace.scheduler'),
                },
              ]}
            />

            {/* Session history */}
            {!collapsed && accessToken && (
              <div className="dsh-sidebar-history">
                <Flex align="center" justify="space-between" style={{ paddingInline: 8, marginBottom: 4 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('workspace.historyTitle')}
                  </Typography.Text>
                  <Space size={2}>
                    <Tooltip title={t('workspace.searchSessions')}>
                      <Button
                        type="text"
                        size="small"
                        aria-label={t('workspace.searchSessions')}
                        icon={<SearchOutlined style={{ fontSize: 12.5 }} />}
                        style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
                        onClick={() => {
                          setWsKeyword('');
                          setSearchOpen(!searchOpen);
                        }}
                      />
                    </Tooltip>
                  </Space>
                </Flex>

                {searchOpen && (
                  <div style={{ padding: '0 6px 6px' }}>
                    <Input
                      size="small"
                      autoFocus
                      allowClear
                      value={wsKeyword}
                      onChange={(e) => setWsKeyword(e.target.value)}
                      onPressEnter={() => {
                        if (sessionMenuItems.length !== 1) return;
                        openSession(sessionMenuItems[0].key);
                      }}
                      placeholder={t('workspace.searchSessions')}
                    />
                  </div>
                )}

                {sessionMenuItems.length ? (
                  <Menu
                    mode="inline"
                    className="dsh-session-list"
                    selectedKeys={activeModule === 'projects' && activeSessionId ? [activeSessionId] : []}
                    items={sessionMenuItems}
                    onClick={({ key }) => openSession(key)}
                  />
                ) : (
                  <Typography.Text type="secondary" className="dsh-session-empty">
                    {t(wsKeyword.trim() ? 'workspace.noMatchingSessions' : 'workspace.emptyFolderSessions')}
                  </Typography.Text>
                )}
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
                      <button
                        type="button"
                        className="dsh-account-pop-item"
                        onClick={() => {
                          setAccountPopoverOpen(false);
                          setShowResumes(true);
                        }}
                      >
                        <FileTextOutlined className="dsh-account-pop-icon is-primary" />
                        <span>{t('resume.home')}</span>
                      </button>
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
                  <Typography.Text strong ellipsis>{L(locale, activeSession.title)}</Typography.Text>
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
            {activeModule === 'scheduler' && <SchedulerModule />}
            {activeModule === 'projects' && <ChatStage activeViewTab={activeViewTab} inputVal={inputVal} setInputVal={setInputVal} />}
          </main>
        </div>

        <FilePreviewPane />
      </Content>

      {showAtlas && accessToken && (
        <Suspense fallback={null}>
          <CareerAtlas key={tenantId} tenantId={tenantId} accessToken={accessToken}
            close={() => setShowAtlas(false)} chat={() => {
              setShowAtlas(false);
              handleStartNewChat(t('workspace.prompt3Desc'));
            }} />
        </Suspense>
      )}
      {showResumes && accessToken && (
        <Suspense fallback={null}>
          <ResumeBook key={tenantId} accessToken={accessToken} tenantId={tenantId} close={() => setShowResumes(false)} />
        </Suspense>
      )}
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
