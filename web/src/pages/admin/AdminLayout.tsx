import {
  BankOutlined,
  BellOutlined,
  CloseOutlined,
  CrownOutlined,
  DownOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  GlobalOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MessageOutlined,
  MoonOutlined,
  ReloadOutlined,
  RightOutlined,
  SunOutlined,
} from '@ant-design/icons';
import {
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  ConfigProvider,
  Dropdown,
  Empty,
  Flex,
  Popover,
  Result,
  Select,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { App as AntdApp } from 'antd';
import type { MenuProps } from 'antd';
import { type ComponentType, type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { type EventInboxItemDTO, hubApi } from '@/api/hubApi';
import { SidebarMenuTree } from '@/components/admin/SidebarMenuTree';
import { AetherLogo } from '@/components/common/AetherLogo';
import {
  AgentConnectorsPage,
  AgentDevicesPage,
  AgentProvidersModelsPage,
} from '@/pages/admin/modules/AgentMgmtPages';
import { BillingLedgerPage, BillingUsagePage } from '@/pages/admin/modules/BillingPages';
import { CareerOpsPage } from '@/pages/admin/modules/CareerOpsPage';
import { DashboardPage } from '@/pages/admin/modules/DashboardPage';
import {
  PlatformTenantsPage,
  SysConfigsPage,
  SysDictsPage,
} from '@/pages/admin/modules/PlatformOpsPages';
import {
  SysLogsPage,
  SysOrgsPage,
  SysPostsPage,
  SysRolesPage,
  SysUsersPage,
} from '@/pages/admin/modules/SystemIamPages';
import {
  type AdminPageKey,
  filterAuthorizedMenuTree,
  findBreadcrumbChain,
  flattenAuthorizedLeafPaths,
} from '@/router/adminMenus';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import { useTagsViewStore } from '@/stores/useTagsViewStore';
import { ADMIN_SIDEBAR_VARS, buildAdminAntdTheme } from '@/theme/antdTheme';

const SIDEBAR_COLLAPSE_KEY = 'aether.pm.sidebarCollapsed';

const ADMIN_PAGE_REGISTRY: Record<AdminPageKey, ComponentType> = {
  dashboard: DashboardPage,
  agentModels: AgentProvidersModelsPage,
  agentDevices: AgentDevicesPage,
  agentConnectors: AgentConnectorsPage,
  billingUsage: BillingUsagePage,
  billingLedger: BillingLedgerPage,
  careerOps: CareerOpsPage,
  sysOrgs: SysOrgsPage,
  sysPosts: SysPostsPage,
  sysUsers: SysUsersPage,
  sysRoles: SysRolesPage,
  sysConfigs: SysConfigsPage,
  sysDicts: SysDictsPage,
  sysLogs: SysLogsPage,
  platTenants: PlatformTenantsPage,
};

export default function AdminLayout() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const location = useLocation();
  const navigate = useNavigate();

  const ready = useAuthStore((s) => s.ready);
  const accessToken = useAuthStore((s) => s.accessToken);
  const permissions = useAuthStore((s) => s.permissions);
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const multiTenant = useAuthStore((s) => s.multiTenant);
  const adminScope = useAuthStore((s) => s.adminScope);
  const tenantId = useAuthStore((s) => s.tenantId);
  const liveUserName = useAuthStore((s) => s.liveUserName);
  const liveTenantName = useAuthStore((s) => s.liveTenantName);
  const locale = useAuthStore((s) => s.locale);
  const colorScheme = useAuthStore((s) => s.colorScheme);

  const setLocale = useAuthStore((s) => s.setLocale);
  const toggleColorScheme = useAuthStore((s) => s.toggleColorScheme);
  const setAdminScope = useAuthStore((s) => s.setAdminScope);
  const logoutToGuest = useAuthStore((s) => s.logoutToGuest);

  const tags = useTagsViewStore((s) => s.tags);
  const visitTag = useTagsViewStore((s) => s.visitTag);
  const closeTag = useTagsViewStore((s) => s.closeTag);
  const closeOthers = useTagsViewStore((s) => s.closeOthers);
  const closeAll = useTagsViewStore((s) => s.closeAll);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
    if (saved !== null) return saved === '1';
    return typeof window !== 'undefined' && window.innerWidth < 992;
  });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );
  const [scopeTenants, setScopeTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxItems, setInboxItems] = useState<EventInboxItemDTO[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const selectSession = useChatStore((s) => s.selectSession);
  const setActiveModule = useChatStore((s) => s.setActiveModule);
  const activeTagRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const loadInbox = useCallback(async () => {
    if (!accessToken) return;
    setInboxLoading(true);
    try {
      const items = await hubApi.listEventInbox(accessToken, tenantId);
      setInboxItems(items);
    } catch {
      // Keep previous snapshot silently in header bell
    } finally {
      setInboxLoading(false);
    }
  }, [accessToken, tenantId]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    activeTagRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [location.pathname]);

  useEffect(() => {
    if (!accessToken || !isSuperAdmin || !multiTenant) return;
    void hubApi
      .listTenants(accessToken)
      .then((res) => {
        setScopeTenants(res.list.map((tRow) => ({ id: tRow.id, name: tRow.name })));
      })
      .catch(() => undefined);
  }, [accessToken, isSuperAdmin, multiTenant]);

  const effectiveScope = isSuperAdmin && multiTenant ? adminScope : 'tenant';

  const authorizedTree = useMemo(
    () => filterAuthorizedMenuTree(permissions, effectiveScope),
    [permissions, effectiveScope],
  );
  const authorizedLeafs = useMemo(() => flattenAuthorizedLeafPaths(authorizedTree), [authorizedTree]);

  const breadcrumbChain = useMemo(
    () => findBreadcrumbChain(authorizedTree, location.pathname),
    [authorizedTree, location.pathname],
  );

  const activeLeafNode = breadcrumbChain[breadcrumbChain.length - 1];

  useEffect(() => {
    if (activeLeafNode) {
      visitTag({
        path: activeLeafNode.path,
        i18nKey: activeLeafNode.i18nKey,
        affix: activeLeafNode.path === '/admin/dashboard',
      });
      document.title = `${t(activeLeafNode.i18nKey)} - ${t('admin.consoleTitle')}`;
    }
  }, [activeLeafNode, t, visitTag]);

  useEffect(() => {
    for (const tagItem of tags) {
      if (!tagItem.affix && !authorizedLeafs.includes(tagItem.path)) {
        closeTag(tagItem.path);
      }
    }
  }, [authorizedLeafs, closeTag, tags]);

  if (!ready) {
    return <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 32 }} />;
  }

  if (location.pathname === '/admin' || location.pathname === '/admin/') {
    if (authorizedLeafs.length > 0 && accessToken) {
      return <Navigate to={authorizedLeafs[0]} replace />;
    }
  }

  // Smooth fallback when Super Admin switches to Platform Scope while standing on a tenant-only route
  if (accessToken && isSuperAdmin && !authorizedLeafs.includes(location.pathname) && authorizedLeafs.length > 0) {
    const fallback = authorizedLeafs.includes('/admin/system/configs')
      ? '/admin/system/configs'
      : authorizedLeafs[0];
    return <Navigate to={fallback} replace />;
  }

  const currentAllowed = Boolean(accessToken) && authorizedLeafs.includes(location.pathname);

  if (!currentAllowed) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--ant-color-bg-layout)', paddingTop: 64 }}>
        <Result
          status="403"
          title={t('common.forbiddenTitle')}
          subTitle={t('common.forbiddenDesc')}
          extra={[
            <Button key="back" type="primary" onClick={() => void navigate('/')}>
              {t('common.backToWorkspace')}
            </Button>,
          ]}
        />
      </div>
    );
  }

  const shortName = (liveUserName || t('common.notLoggedIn')).split('·')[0].trim();

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0');
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen();
    }
  };

  const unreadAlertCount = inboxItems.filter(
    (ev) => ev.severity === 'critical' || ev.status === 'triaging',
  ).length;

  const userDropdownItems: MenuProps['items'] = [
    {
      key: 'workspace',
      icon: <MessageOutlined />,
      label: t('common.backToWorkspace'),
    },
    { type: 'divider' },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      danger: true,
      label: t('common.logout'),
    },
  ];

  const handleUserMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'workspace') {
      void navigate('/');
    } else if (key === 'logout') {
      logoutToGuest();
      void navigate('/');
    }
  };

  const ActivePageComponent =
    (activeLeafNode?.pageKey && ADMIN_PAGE_REGISTRY[activeLeafNode.pageKey]) || DashboardPage;

  return (
    <ConfigProvider theme={buildAdminAntdTheme(colorScheme)}>
      <div className="pm-admin-wrapper" style={ADMIN_SIDEBAR_VARS as CSSProperties}>
        <a href="#pm-main-content" className="pm-skip-link">
          {t('common.skipToMain')}
        </a>

        {!collapsed && (
          <div
            className="pm-sidebar-backdrop"
            aria-hidden="true"
            onClick={() => setCollapsed(true)}
          />
        )}

        {/* Left Deep Navy Sidebar — 1:1 aligned with 物业管理系统 (以太云) */}
        <aside className={`pm-sidebar${collapsed ? ' collapsed' : ''}`}>
          <div
            className="pm-sidebar-logo"
            role="button"
            tabIndex={0}
            onClick={() => void navigate('/admin/dashboard')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void navigate('/admin/dashboard');
              }
            }}
          >
            <AetherLogo size={30} />
            {!collapsed && <span className="pm-sidebar-logo-text">{t('app.name')}</span>}
          </div>

          <div className="pm-sidebar-scroll">
            <SidebarMenuTree
              nodes={authorizedTree}
              selectedPath={location.pathname}
              collapsed={collapsed}
              onNavigate={(p) => {
                void navigate(p);
                if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                  setCollapsed(true);
                }
              }}
            />
          </div>
        </aside>

        {/* Right Main Column: 50px Navbar + 40px TagsView + Dynamic AppMain */}
        <div className="pm-main-area">
          <header className="pm-navbar">
            <Flex align="center" gap={12} style={{ minWidth: 0 }}>
              <Button
                type="text"
                size="small"
                aria-label={t('common.toggleSidebar')}
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={toggleSidebar}
              />
              <Breadcrumb
                items={breadcrumbChain.map((node) => ({
                  title: t(node.i18nKey),
                }))}
              />
            </Flex>

            <Flex align="center" gap={8} style={{ flexShrink: 0 }}>
              {/* Unified Scope Switcher (SaaS Multi-Tenant Super Admin Only) */}
              {isSuperAdmin && multiTenant ? (
                <Select<string>
                  size="small"
                  popupMatchSelectWidth={false}
                  style={{ minWidth: 235 }}
                  value={effectiveScope === 'platform' ? 'platform' : `tenant:${tenantId}`}
                  onChange={(val) => {
                    if (val === 'platform') {
                      setAdminScope('platform');
                      void message.info(t('admin.scope.switchedPlatform'));
                    } else {
                      const nextId = val.replace('tenant:', '');
                      const matched = scopeTenants.find((it) => it.id === nextId);
                      setAdminScope('tenant', nextId);
                      if (matched) {
                        void message.info(
                          t('admin.scope.switchedTenant', { name: matched.name }),
                        );
                      }
                    }
                  }}
                  options={[
                    {
                      value: 'platform',
                      label: (
                        <Space size={6}>
                          <CrownOutlined style={{ color: 'var(--ant-color-warning)' }} />
                          <strong>{t('admin.scope.platformGlobal')}</strong>
                        </Space>
                      ),
                    },
                    {
                      label: t('admin.scope.tenantGroup'),
                      options: scopeTenants.map((ten) => ({
                        value: `tenant:${ten.id}`,
                        label: (
                          <Space size={6}>
                            <BankOutlined style={{ color: 'var(--ant-color-primary)' }} />
                            <span>
                              {t('admin.scope.tenantPrefix')} · {ten.name}
                            </span>
                          </Space>
                        ),
                      })),
                    },
                  ]}
                />
              ) : (
                <Tag icon={<BankOutlined />} color="processing" style={{ marginInlineEnd: 0 }}>
                  {liveTenantName}
                </Tag>
              )}

              <Dropdown
                trigger={['click']}
                placement="bottomRight"
                menu={{
                  selectable: true,
                  selectedKeys: [locale],
                  items: [
                    { key: 'zh-CN', label: t('common.langZh') },
                    { key: 'en-US', label: t('common.langEn') },
                  ],
                  onClick: ({ key }) => setLocale(key as 'zh-CN' | 'en-US'),
                }}
              >
                <Button
                  type="text"
                  size="small"
                  aria-label={t('common.switchLang')}
                  icon={<GlobalOutlined />}
                >
                  <Flex align="center" gap={4}>
                    <span style={{ fontSize: 13 }}>
                      {locale === 'zh-CN' ? t('common.langZh') : t('common.langEn')}
                    </span>
                    <DownOutlined style={{ fontSize: 10, color: 'var(--ant-color-text-tertiary)' }} />
                  </Flex>
                </Button>
              </Dropdown>

              <Tooltip title={colorScheme === 'light' ? t('common.darkMode') : t('common.lightMode')}>
                <Button
                  type="text"
                  size="small"
                  shape="circle"
                  aria-label={t('common.switchTheme')}
                  icon={colorScheme === 'light' ? <MoonOutlined /> : <SunOutlined />}
                  onClick={toggleColorScheme}
                />
              </Tooltip>

              <Tooltip title={t('common.fullscreen')}>
                <Button
                  type="text"
                  size="small"
                  shape="circle"
                  aria-label={t('common.fullscreen')}
                  icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                  onClick={toggleFullscreen}
                />
              </Tooltip>

              <Popover
                open={inboxOpen}
                onOpenChange={(open) => {
                  setInboxOpen(open);
                  if (open) void loadInbox();
                }}
                trigger="click"
                placement="bottomRight"
                title={
                  <Flex align="center" justify="space-between" gap={12}>
                    <span>{t('workspace.eventInbox')}</span>
                    <Button
                      type="text"
                      size="small"
                      aria-label={t('common.refresh')}
                      icon={<ReloadOutlined spin={inboxLoading} />}
                      onClick={() => void loadInbox()}
                    />
                  </Flex>
                }
                content={
                  <div style={{ width: 320 }}>
                    {inboxItems.length === 0 ? (
                      <div style={{ padding: '12px 0' }}>
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} />
                      </div>
                    ) : (
                      <Flex vertical gap={8} style={{ maxHeight: 300, overflowY: 'auto', paddingBlock: 4 }}>
                        {inboxItems.slice(0, 8).map((item) => (
                          <div
                            key={item.id}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--ant-color-border-secondary)',
                              background: 'var(--ant-color-fill-quaternary)',
                            }}
                          >
                            <Flex align="center" justify="space-between" gap={8} style={{ marginBottom: 4 }}>
                              <Space size={4}>
                                <Tag
                                  color={
                                    item.severity === 'critical'
                                      ? 'error'
                                      : item.severity === 'warning'
                                        ? 'warning'
                                        : 'processing'
                                  }
                                  style={{ marginInlineEnd: 0 }}
                                >
                                  {item.severity === 'critical'
                                    ? t('admin.events.severityCritical')
                                    : item.severity === 'warning'
                                      ? t('admin.events.severityWarning')
                                      : t('admin.events.severityInfo')}
                                </Tag>
                                <Typography.Text code style={{ fontSize: 11.5 }}>
                                  {item.source_code}
                                </Typography.Text>
                              </Space>
                              <Typography.Text
                                type="secondary"
                                className="tabular-nums"
                                style={{ fontSize: 11.5 }}
                              >
                                {item.occurred_at}
                              </Typography.Text>
                            </Flex>
                            <Typography.Paragraph
                              ellipsis={{ rows: 2 }}
                              style={{ margin: 0, fontSize: 12.5 }}
                            >
                              {item.summary}
                            </Typography.Paragraph>
                            {item.triage_session_id && (
                              <Button
                                type="link"
                                size="small"
                                style={{ padding: 0, height: 22, fontSize: 12, marginTop: 2 }}
                                onClick={() => {
                                  setInboxOpen(false);
                                  setActiveModule('projects');
                                  selectSession(item.triage_session_id ?? null);
                                  void navigate('/');
                                }}
                              >
                                {t('workspace.inboxViewTriage')} <RightOutlined style={{ fontSize: 10 }} />
                              </Button>
                            )}
                          </div>
                        ))}
                      </Flex>
                    )}
                    {authorizedLeafs.includes('/admin/agent/connectors') && (
                      <div
                        style={{
                          borderTop: '1px solid var(--ant-color-border-secondary)',
                          marginTop: 8,
                          paddingTop: 6,
                          textAlign: 'right',
                        }}
                      >
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0, fontSize: 12.5 }}
                          onClick={() => {
                            setInboxOpen(false);
                            void navigate('/admin/agent/connectors?tab=logs');
                          }}
                        >
                          {t('admin.dashboard.viewAllEvents')}
                        </Button>
                      </div>
                    )}
                  </div>
                }
              >
                <Badge count={unreadAlertCount} size="small" offset={[-3, 4]}>
                  <Button
                    type="text"
                    size="small"
                    shape="circle"
                    aria-label={t('workspace.eventInbox')}
                    icon={<BellOutlined />}
                  />
                </Badge>
              </Popover>

              <Dropdown menu={{ items: userDropdownItems, onClick: handleUserMenuClick }} trigger={['click']}>
                <Button type="text" style={{ paddingInline: 8, height: 34 }}>
                  <Flex align="center" gap={8}>
                    <Avatar size={24} style={{ backgroundColor: 'var(--ant-color-primary)', fontSize: 12 }}>
                      {shortName.slice(0, 1)}
                    </Avatar>
                    <span style={{ fontSize: 13.5 }}>{shortName}</span>
                    <DownOutlined style={{ fontSize: 10, color: 'var(--ant-color-text-tertiary)' }} />
                  </Flex>
                </Button>
              </Dropdown>
            </Flex>
          </header>

          {/* TagsView Multi-Tab Switcher Bar */}
          <nav className="pm-tags-view" role="tablist" aria-label={t('common.openTabs')}>
            {tags.map((tag) => {
              const active = location.pathname === tag.path;
              return (
                <Dropdown
                  key={tag.path}
                  trigger={['contextMenu']}
                  menu={{
                    items: [
                      {
                        key: 'others',
                        label: t('admin.tags.closeOthers'),
                        onClick: () => {
                          closeOthers(tag.path);
                          if (location.pathname !== tag.path) void navigate(tag.path);
                        },
                      },
                      {
                        key: 'all',
                        label: t('admin.tags.closeAll'),
                        onClick: () => {
                          closeAll();
                          void navigate('/admin/dashboard');
                        },
                      },
                    ],
                  }}
                >
                  <span
                    ref={active ? activeTagRef : undefined}
                    role="tab"
                    tabIndex={0}
                    aria-selected={active}
                    className={`pm-tag-item${active ? ' active' : ''}`}
                    onClick={() => void navigate(tag.path)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void navigate(tag.path);
                      } else if (!tag.affix && (e.key === 'Delete' || e.key === 'Backspace')) {
                        e.preventDefault();
                        const nextPath = closeTag(tag.path);
                        if (location.pathname === tag.path) void navigate(nextPath);
                      }
                    }}
                  >
                    <span className="pm-tag-dot" aria-hidden="true" />
                    <span>{t(tag.i18nKey)}</span>
                    {!tag.affix && (
                      <Button
                        type="text"
                        size="small"
                        aria-label={`${t('common.closeTab')} ${t(tag.i18nKey)}`}
                        icon={<CloseOutlined style={{ fontSize: 10 }} />}
                        style={{ width: 16, height: 16, minWidth: 16, padding: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextPath = closeTag(tag.path);
                          if (location.pathname === tag.path) void navigate(nextPath);
                        }}
                      />
                    )}
                  </span>
                </Dropdown>
              );
            })}
          </nav>

          <main id="pm-main-content" tabIndex={-1} className="pm-app-main">
            <ActivePageComponent />
          </main>
        </div>
      </div>
    </ConfigProvider>
  );
}
