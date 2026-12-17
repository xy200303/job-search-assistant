import {
  ApiOutlined,
  ClockCircleOutlined,
  EditOutlined,
  EllipsisOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  GlobalOutlined,
  LaptopOutlined,
  LogoutOutlined,
  MoonOutlined,
  PlusCircleOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SunOutlined,
  UserOutlined,
  WechatOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Avatar,
  Button,
  Collapse,
  Divider,
  Dropdown,
  Flex,
  Input,
  Menu,
  Modal,
  Popover,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AetherLogo } from '@/components/AetherLogo';
import { useAppStore } from '@/stores/useAppStore';
import { BRAND } from '../../../shared/brand';
import type { WorkspaceModuleKey } from '../../../shared/types';

export function Sidebar() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();

  const loggedIn = useAppStore((s) => s.loggedIn);
  const userName = useAppStore((s) => s.userName);
  const walletBalance = useAppStore((s) => s.walletBalance);
  const canEnterAdmin = useAppStore((s) => s.canEnterAdmin);
  const connectorsCount = useAppStore((s) => s.connectors.length);
  const activeModule = useAppStore((s) => s.activeModule);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const projects = useAppStore((s) => s.projects);
  const selectedProjectId = useAppStore((s) => s.selectedProjectId);
  const groupModalOpen = useAppStore((s) => s.groupModalOpen);
  const editingGroupId = useAppStore((s) => s.editingGroupId);
  const openNewGroupModal = useAppStore((s) => s.openNewGroupModal);
  const openEditGroupModal = useAppStore((s) => s.openEditGroupModal);
  const closeGroupModal = useAppStore((s) => s.closeGroupModal);
  const createProject = useAppStore((s) => s.createProject);
  const updateProject = useAppStore((s) => s.updateProject);
  const setSelectedProjectId = useAppStore((s) => s.setSelectedProjectId);
  const sessions = useAppStore((s) => s.sessions);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const selectSession = useAppStore((s) => s.selectSession);
  const locale = useAppStore((s) => s.locale);
  const colorScheme = useAppStore((s) => s.colorScheme);
  const setLocale = useAppStore((s) => s.setLocale);
  const toggleColorScheme = useAppStore((s) => s.toggleColorScheme);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const logout = useAppStore((s) => s.logout);
  const openLoginModal = useAppStore((s) => s.openLoginModal);

  const [expandedKeys, setExpandedKeys] = useState<string[]>(() => projects.map((p) => p.id));
  const [newProjName, setNewProjName] = useState('');
  const [localPath, setLocalPath] = useState('');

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

  useEffect(() => {
    if (!groupModalOpen) return;
    if (editingGroupId) {
      const target = projects.find((p) => p.id === editingGroupId);
      if (target) {
        setNewProjName(locale === 'en-US' ? target.nameEn : target.nameZh);
        setLocalPath(target.localMountPath ?? '');
      }
    } else {
      setNewProjName('');
      setLocalPath('');
    }
  }, [editingGroupId, groupModalOpen, locale, projects]);

  const handleBrowseNativeFolder = async () => {
    const selected = await window.api?.selectDirectory();
    if (!selected) return;
    setLocalPath(selected);
    if (!newProjName.trim()) {
      const segments = selected.split(/[\\/]/).filter(Boolean);
      const base = segments[segments.length - 1] ?? selected;
      setNewProjName(base);
    }
  };

  const displayName = userName || t('common.login');

  const folderCollapseItems = useMemo(
    () =>
      projects.map((proj) => {
        const childSessions = sessions.filter((s) => s.projectId === proj.id);
        const isDraftHere = activeModule === 'projects' && !activeSessionId && selectedProjectId === proj.id;
        const menuItems = [
          ...(isDraftHere ? [{ key: `__draft_${proj.id}`, label: t('workspace.newChat') }] : []),
          ...childSessions.map((s) => ({
            key: s.id,
            label: (
              <span
                style={{
                  display: 'block',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {locale === 'en-US' ? s.titleEn : s.titleZh}
              </span>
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
                  fontSize: 13.5,
                  fontWeight: 500,
                }}
              >
                {locale === 'en-US' ? proj.nameEn : proj.nameZh}
              </span>
              {proj.localMountPath && (
                <Tooltip title={proj.localMountPath}>
                  <LaptopOutlined style={{ fontSize: 11.5, color: 'var(--ant-color-primary)', flexShrink: 0 }} />
                </Tooltip>
              )}
            </Flex>
          ),
          extra: (
            <Flex align="center" gap={2} className="dsh-ws-actions" onClick={(e) => e.stopPropagation()}>
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'edit',
                      icon: <EditOutlined />,
                      label: t('workspace.editWorkspaceMenu'),
                      onClick: () => openEditGroupModal(proj.id),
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

              <Tooltip title={t('workspace.newChatInProject')}>
                <Button
                  type="text"
                  size="small"
                  aria-label={t('workspace.newChatInProject')}
                  icon={<PlusCircleOutlined style={{ fontSize: 12.5 }} />}
                  style={{ width: 22, height: 22, minWidth: 22, padding: 0 }}
                  onClick={() => {
                    setExpandedKeys((prev) => (prev.includes(proj.id) ? prev : [...prev, proj.id]));
                    setSelectedProjectId(proj.id);
                    void selectSession(null);
                  }}
                />
              </Tooltip>
            </Flex>
          ),
          children: (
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
                  void selectSession(null);
                } else {
                  void selectSession(k);
                }
              }}
              items={menuItems}
            />
          ),
        };
      }),
    [
      activeModule,
      activeSessionId,
      locale,
      openEditGroupModal,
      projects,
      selectSession,
      selectedProjectId,
      sessions,
      setSelectedProjectId,
      t,
    ],
  );

  return (
    <aside
      style={{
        width: 248,
        flexShrink: 0,
        background: 'var(--ant-color-bg-layout)',
        borderInlineEnd: '0.5px solid var(--ant-color-border)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Flex vertical justify="space-between" style={{ height: '100%', padding: '12px 10px 10px' }}>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <Flex align="center" gap={8} style={{ height: 34, paddingInline: 6, marginBottom: 10 }}>
            <AetherLogo size={20} />
            <Typography.Text strong ellipsis style={{ fontSize: 14 }}>
              {t('app.name')}
            </Typography.Text>
          </Flex>

          <Button
            block
            shape="round"
            icon={<PlusCircleOutlined />}
            style={{ marginBottom: 8, height: 36, background: 'var(--ant-color-bg-container)' }}
            onClick={() => (loggedIn ? void selectSession(null) : openLoginModal())}
          >
            {t('workspace.newChat')}
          </Button>

          <Menu
            mode="inline"
            selectedKeys={activeModule === 'projects' ? [] : [activeModule]}
            onClick={({ key }) => (loggedIn ? setActiveModule(key as WorkspaceModuleKey) : openLoginModal())}
            style={{ borderInlineEnd: 'none' }}
            items={[
              {
                key: 'assistant',
                icon: <WechatOutlined />,
                label: (
                  <Flex align="center" justify="space-between">
                    <span>{t('workspace.assistant')}</span>
                    <Tag color="success" variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                      {t('workspace.wechatBadge')}
                    </Tag>
                  </Flex>
                ),
              },
              {
                key: 'connectors',
                icon: <ApiOutlined />,
                label: (
                  <Flex align="center" justify="space-between">
                    <span>{t('workspace.connectors')}</span>
                    {connectorsCount > 0 && (
                      <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11.5 }}>
                        {connectorsCount}
                      </Typography.Text>
                    )}
                  </Flex>
                ),
              },
              { key: 'scheduler', icon: <ClockCircleOutlined />, label: t('workspace.scheduler') },
              { key: 'dossier', icon: <FolderOpenOutlined />, label: t('workspace.dossier') },
            ]}
          />

          {loggedIn && (
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', marginTop: 14 }}>
              <Flex align="center" justify="space-between" style={{ paddingInline: 8, marginBottom: 4 }}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('workspace.projectFoldersTitle')}
                </Typography.Text>
                <Tooltip title={t('workspace.newProject')}>
                  <Button
                    type="text"
                    size="small"
                    aria-label={t('workspace.newProject')}
                    icon={<FolderAddOutlined style={{ fontSize: 13 }} />}
                    style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
                    onClick={openNewGroupModal}
                  />
                </Tooltip>
              </Flex>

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

        <div style={{ paddingTop: 8, borderTop: '0.5px solid var(--ant-color-border)' }}>
          {!loggedIn ? (
            <Button type="primary" block icon={<UserOutlined />} onClick={openLoginModal}>
              {t('common.login')}
            </Button>
          ) : (
            <Popover
              trigger="click"
              placement="topLeft"
              content={
                <div style={{ width: 262 }}>
                  <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
                    {displayName}
                  </Typography.Text>
                  <div
                    style={{
                      padding: '10px 12px',
                      marginBottom: 10,
                      borderRadius: 8,
                      background: 'var(--ant-color-fill-quaternary)',
                      border: '0.5px solid var(--ant-color-border)',
                    }}
                  >
                    <Flex justify="space-between">
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('workspace.pointsBalance')}
                      </Typography.Text>
                      <Typography.Text strong className="tabular-nums">
                        ¥{walletBalance}
                      </Typography.Text>
                    </Flex>
                    {canEnterAdmin && (
                      <Button
                        type="primary"
                        size="small"
                        icon={<SafetyCertificateOutlined />}
                        block
                        style={{ marginTop: 10 }}
                        onClick={() => window.open(`${BRAND.defaultHubUrl}/admin/dashboard`, '_blank')}
                      >
                        {t('common.openWebAdmin')}
                      </Button>
                    )}
                  </div>

                  <Flex vertical gap={2}>
                    <Button
                      type="text"
                      size="small"
                      icon={<SettingOutlined />}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => setSettingsOpen(true)}
                    >
                      {t('workspace.settings')}
                    </Button>
                    <Button
                      type="text"
                      size="small"
                      icon={colorScheme === 'light' ? <MoonOutlined /> : <SunOutlined />}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={toggleColorScheme}
                    >
                      {t('common.switchTheme')}
                    </Button>
                    <Button
                      type="text"
                      size="small"
                      icon={<GlobalOutlined />}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
                    >
                      {t('common.switchLang')}
                    </Button>
                    <Button
                      type="text"
                      size="small"
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => void message.success(t('common.checkUpdate'))}
                    >
                      {t('common.checkUpdate')}
                    </Button>
                    <Divider style={{ margin: '6px 0' }} />
                    <Button
                      type="text"
                      danger
                      size="small"
                      icon={<LogoutOutlined />}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={logout}
                    >
                      {t('common.logout')}
                    </Button>
                  </Flex>
                </div>
              }
            >
              <Button type="text" block style={{ height: 42, paddingInline: 6, justifyContent: 'flex-start' }}>
                <Flex align="center" gap={8} style={{ minWidth: 0 }}>
                  <Avatar size={26} style={{ backgroundColor: 'var(--ant-color-primary)', flexShrink: 0, fontSize: 12 }}>
                    {displayName.slice(0, 1)}
                  </Avatar>
                  <Typography.Text ellipsis style={{ maxWidth: 162, fontSize: 13 }}>
                    {displayName}
                  </Typography.Text>
                </Flex>
              </Button>
            </Popover>
          )}
        </div>
      </Flex>

      <Modal
        open={groupModalOpen}
        centered
        title={editingGroupId ? t('workspace.editProjectModalTitle') : t('workspace.newProject')}
        onCancel={closeGroupModal}
        onOk={async () => {
          const trimmed = newProjName.trim();
          if (!trimmed) return;
          if (editingGroupId) {
            updateProject(editingGroupId, trimmed, localPath);
          } else {
            await createProject(trimmed, localPath);
          }
          setNewProjName('');
          setLocalPath('');
          closeGroupModal();
          void message.success(t('common.savedSuccess'));
        }}
      >
        <Flex vertical gap={12} style={{ paddingTop: 6 }}>
          <Input
            value={newProjName}
            onChange={(e) => setNewProjName(e.target.value)}
            placeholder={t('workspace.projectName')}
          />
          <Space.Compact style={{ width: '100%' }}>
            <Input
              allowClear
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder={t('workspace.localMountPathPlaceholder')}
            />
            <Button icon={<FolderOpenOutlined />} onClick={() => void handleBrowseNativeFolder()}>
              {t('workspace.workspaceModeLocal')}
            </Button>
          </Space.Compact>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('workspace.workspaceModeCloud')}
          </Typography.Text>
        </Flex>
      </Modal>
    </aside>
  );
}
