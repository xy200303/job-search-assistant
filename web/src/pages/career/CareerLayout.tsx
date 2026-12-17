import {
  CompassOutlined,
  PlusOutlined,
  FileTextOutlined,
  LogoutOutlined,
  MenuOutlined,
  MoreOutlined,
  RadarChartOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ShareAltOutlined,
} from '@ant-design/icons';
import { Avatar, Breadcrumb, Button, Drawer, Dropdown, Flex, Grid, Layout, Menu } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { WorkspaceBrandRow } from '@/components/common/WorkspaceUI';
import { filterAuthorizedMenuTree, flattenAuthorizedLeafPaths } from '@/router/adminMenus';
import { useAuthStore } from '@/stores/useAuthStore';
import { ChatSidebar, type ChatControls } from './ChatSidebar';
import './career.css';

const pages = [
  { key: '/resume', label: 'career.nav.resume', icon: <FileTextOutlined /> },
  { key: '/recommendations', label: 'career.nav.recommendations', icon: <CompassOutlined /> },
  { key: '/network', label: 'career.nav.network', icon: <ShareAltOutlined /> },
  { key: '/assessment', label: 'career.nav.assessment', icon: <RadarChartOutlined /> },
  { key: '/coach', label: 'career.nav.coach', icon: <RobotOutlined /> },
];

function AccountMenu({ compact, onSelect }: { compact: boolean; onSelect: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const name = useAuthStore((state) => state.liveUserName) || t('career.topbar.student');
  const logout = useAuthStore((state) => state.logoutToGuest);
  const adminPath = useAuthStore((state) => {
    const scope = state.isSuperAdmin && state.multiTenant ? state.adminScope : 'tenant';
    return flattenAuthorizedLeafPaths(filterAuthorizedMenuTree(state.permissions, scope))[0];
  });

  return (
    <div className="career-account">
      <Dropdown
        trigger={['click']}
        placement="topLeft"
        autoFocus
        classNames={{ root: 'career-account-popup' }}
        styles={{ root: { minWidth: compact ? 200 : undefined } }}
        menu={{
          selectedKeys: [pathname],
          items: [
            adminPath ? { key: adminPath, icon: <SafetyCertificateOutlined />, label: t('workspace.enterAdmin') } : null,
            { type: 'divider' },
            { key: 'logout', icon: <LogoutOutlined />, label: t('career.topbar.logout'), danger: true },
          ],
          onClick: ({ key }) => {
            onSelect();
            if (key === 'logout') {
              logout();
              navigate('/login', { replace: true });
            } else if (key !== pathname) {
              navigate(key);
            }
          },
        }}
      >
        <Button block type="text" aria-label={name} aria-haspopup="menu">
          <Avatar size={28} style={{ background: 'var(--ant-color-primary)', flexShrink: 0 }}>{Array.from(name)[0]}</Avatar>
          {!compact && <span className="career-user-name">{name}</span>}
          {!compact && <MoreOutlined aria-hidden="true" />}
        </Button>
      </Dropdown>
    </div>
  );
}

export default function CareerLayout() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const { lg: desktop } = Grid.useBreakpoint();
  const brand = t('career.brand.name');
  const currentPage = pages.find((page) => page.key === pathname);
  const pageLabel = t(currentPage?.label ?? 'career.nav.overview');

  useEffect(() => {
    window.scrollTo({ top: 0 });
    document.title = `${pageLabel} · ${brand}`;
  }, [pathname, pageLabel, brand]);

  const controls = useRef<ChatControls | null>(null);
  const [refresh, setRefresh] = useState(0);
  const token = useAuthStore((state) => state.accessToken);
  const tenant = useAuthStore((state) => state.tenantId);
  const compact = Boolean(desktop && collapsed);
  const close = () => setMenuOpen(false);
  const select = (path: string) => {
    const proceed = () => {
      close();
      if (path === '/' && controls.current?.open) controls.current.open();
      else navigate(path);
    };
    if (controls.current) controls.current.guard(proceed);
    else proceed();
  };
  const nav = (
    <Flex vertical style={{ height: '100%' }}>
      {desktop && <WorkspaceBrandRow title={brand} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />}
      <Button block type="text" className="dsh-new-chat-btn" icon={<PlusOutlined />}
        aria-label={t('career.dialogue.new')} onClick={() => select('/')}>
        {!compact && t('career.dialogue.new')}
      </Button>
      <Menu
        aria-label={t('career.nav.label')}
        mode="inline"
        inlineCollapsed={Boolean(desktop && collapsed)}
        selectedKeys={[pathname]}
        items={pages.map(({ key, icon, label }) => ({ key, icon, label: t(label) }))}
        onClick={({ key }) => {
          if (pathname !== key) select(key); else close();
        }}
        style={{ borderInlineEnd: 'none', flexShrink: 0 }}
      />
      {compact || !token ? <div style={{ flex: 1 }} /> : <ChatSidebar key={JSON.stringify([tenant, token])}
        token={token} tenant={tenant} controls={controls} refresh={refresh} close={close} />}
      <AccountMenu compact={compact} onSelect={close} />
    </Flex>
  );

  return (
    <Layout hasSider className={`career-root${pathname === '/' ? ' career-home' : ''}`}>
      <a className="pm-skip-link" href="#career-main">{t('career.common.skipLink')}</a>
      {desktop && (
        <Layout.Sider width={256} collapsedWidth={60} collapsed={collapsed} className="dsh-workspace-sider">
          {nav}
        </Layout.Sider>
      )}
      <Layout>
        <Flex component="header" className="career-topbar" align="center" gap={8}>
          {!desktop && (
            <Button type="text" icon={<MenuOutlined />} aria-label={t('career.topbar.openMenu')}
              aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} />
          )}
          <Breadcrumb items={[{ title: t('career.topbar.space') }, { title: pageLabel }]} />
        </Flex>
        <Layout.Content id="career-main" className="career-content" tabIndex={-1}>
          <Outlet context={{ controls, refreshChats: () => setRefresh((n) => n + 1) }} />
        </Layout.Content>
      </Layout>
      <Drawer
        title={<WorkspaceBrandRow title={brand} />}
        placement="left"
        size="min(286px, 90vw)"
        closable={{ placement: 'end' }}
        open={menuOpen && !desktop}
        onClose={() => setMenuOpen(false)}
        afterOpenChange={(open) => { if (!open) setMenuOpen(false); }}
        rootClassName="career-nav-drawer"
        styles={{ body: { padding: 10 }, header: { padding: '10px 12px' } }}
      >
        {!desktop && nav}
      </Drawer>
    </Layout>
  );
}
