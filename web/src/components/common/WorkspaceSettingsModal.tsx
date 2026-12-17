import {
  CloseOutlined,
  DesktopOutlined,
  DownloadOutlined,
  LogoutOutlined,
  MoonOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SunOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Avatar,
  Button,
  Flex,
  Modal,
  QRCode,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { filterAuthorizedMenuTree, flattenAuthorizedLeafPaths } from '@/router/adminMenus';
import { useAuthStore } from '@/stores/useAuthStore';
import { type PermMode, useChatStore } from '@/stores/useChatStore';

export type SettingsTabKey = 'account' | 'general' | 'client';

export interface WorkspaceSettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabKey;
  onClose: () => void;
}

export function WorkspaceSettingsModal({
  open,
  initialTab = 'account',
  onClose,
}: WorkspaceSettingsModalProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const accessToken = useAuthStore((s) => s.accessToken);
  const permissions = useAuthStore((s) => s.permissions);
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const tenantPlanCode = useAuthStore((s) => s.tenantPlanCode);
  const liveBalance = useAuthStore((s) => s.liveBalance);
  const liveUserName = useAuthStore((s) => s.liveUserName);
  const liveOrgName = useAuthStore((s) => s.liveOrgName);
  const liveTenantName = useAuthStore((s) => s.liveTenantName);
  const locale = useAuthStore((s) => s.locale);
  const colorScheme = useAuthStore((s) => s.colorScheme);
  const setLocale = useAuthStore((s) => s.setLocale);
  const setColorScheme = useAuthStore((s) => s.setColorScheme);
  const setAdminScope = useAuthStore((s) => s.setAdminScope);
  const logoutToGuest = useAuthStore((s) => s.logoutToGuest);

  const permMode = useChatStore((s) => s.permMode);
  const setPermMode = useChatStore((s) => s.setPermMode);
  const pcBridgeOnline = useChatStore((s) => s.pcBridgeOnline);
  const togglePcBridge = useChatStore((s) => s.togglePcBridge);

  const [tab, setTab] = useState<SettingsTabKey>(initialTab);

  const displayFullUser = liveUserName || t('common.notLoggedIn');
  const shortName = displayFullUser.split('·')[0].trim();
  const roleSubtitle = displayFullUser.split('·')[1]?.trim() ?? '';
  const avatarInitial = shortName.slice(0, 1) || 'U';
  const orgSuffix = liveOrgName ? ` · ${liveOrgName}` : '';

  const adminLeafs = flattenAuthorizedLeafPaths(filterAuthorizedMenuTree(permissions));
  const canEnterAdmin = Boolean(accessToken) && adminLeafs.length > 0;
  const localizedPlanLabel =
    tenantPlanCode === 'enterprise'
      ? t('admin.platform.planEnterprise')
      : tenantPlanCode === 'standard'
        ? t('admin.platform.planStandard')
        : tenantPlanCode;
  const openClientReleasePage = () => {
    window.open('https://gitee.com/etvec/aether-pm-hub/releases', '_blank', 'noopener,noreferrer');
  };

  const navItems: Array<{ key: SettingsTabKey; icon: React.ReactNode; label: string }> = [
    { key: 'account', icon: <UserOutlined />, label: t('settingsModal.tabAccount') },
    { key: 'general', icon: <SettingOutlined />, label: t('settingsModal.tabGeneral') },
    { key: 'client', icon: <DesktopOutlined />, label: t('settingsModal.tabClient') },
  ];

  return (
    <Modal
      open={open}
      centered
      width={720}
      footer={null}
      closable={false}
      styles={{
        container: { padding: 0, borderRadius: 16, overflow: 'hidden' },
        body: { padding: 0 },
      }}
      onCancel={onClose}
    >
      <div className="dsh-settings-shell">
        <div className="dsh-settings-head">
          <Typography.Text strong style={{ fontSize: 15.5 }}>
            {t('settingsModal.title')}
          </Typography.Text>
          <button
            type="button"
            className="dsh-opt-nav-btn"
            aria-label={t('workspace.previewClose')}
            onClick={onClose}
          >
            <CloseOutlined style={{ fontSize: 14 }} />
          </button>
        </div>

        <div className="dsh-settings-body">
          <nav className="dsh-settings-nav" aria-label={t('settingsModal.title')}>
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`dsh-settings-nav-item${tab === item.key ? ' is-active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                <span className="dsh-settings-nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="dsh-settings-content">
            {tab === 'account' && (
              <Flex vertical gap={14}>
                <div className="dsh-settings-card">
                  <Flex align="center" justify="space-between" gap={12}>
                    <Flex align="center" gap={12} style={{ minWidth: 0 }}>
                      <Avatar
                        size={42}
                        style={{ backgroundColor: 'var(--ant-color-primary)', flexShrink: 0, fontSize: 16 }}
                      >
                        {avatarInitial}
                      </Avatar>
                      <div style={{ minWidth: 0 }}>
                        <Flex align="center" gap={8}>
                          <Typography.Text strong style={{ fontSize: 15 }}>
                            {shortName}
                          </Typography.Text>
                          {roleSubtitle && (
                            <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>{roleSubtitle}</Tag>
                          )}
                        </Flex>
                        {liveTenantName && (
                          <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 2 }}>
                            {liveTenantName}{orgSuffix}
                          </Typography.Text>
                        )}
                      </div>
                    </Flex>

                    {accessToken && (
                      <Button
                        danger
                        size="small"
                        icon={<LogoutOutlined />}
                        onClick={() => {
                          logoutToGuest();
                          onClose();
                        }}
                      >
                        {t('common.logout')}
                      </Button>
                    )}
                  </Flex>
                </div>

                <div className="dsh-settings-card">
                  <Flex align="center" justify="space-between" gap={12} style={{ paddingBottom: 14 }}>
                    <Typography.Text style={{ fontSize: 13.5, color: 'var(--ant-color-text-secondary)' }}>
                      {t('workspace.pointsBalance')}
                    </Typography.Text>
                    <Typography.Text strong className="tabular-nums" style={{ fontSize: 20 }}>
                      {liveBalance}
                    </Typography.Text>
                  </Flex>

                  <div className="dsh-settings-card-divider" />

                  <Flex align="center" justify="space-between" wrap gap={10} style={{ paddingTop: 12 }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('workspace.planLabel')}：{localizedPlanLabel}
                    </Typography.Text>

                    {canEnterAdmin && (
                      <Space size={8}>
                        <Button
                          size="small"
                          onClick={() => {
                            if (isSuperAdmin) setAdminScope('tenant');
                            onClose();
                            void navigate('/admin/billing/usage');
                          }}
                        >
                          {t('workspace.billingBtn')}
                        </Button>
                        <Button
                          type="primary"
                          size="small"
                          icon={<SafetyCertificateOutlined />}
                          onClick={() => {
                            onClose();
                            void navigate(adminLeafs[0]);
                          }}
                        >
                          {t('workspace.enterAdmin')}
                        </Button>
                      </Space>
                    )}
                  </Flex>
                </div>
              </Flex>
            )}

            {tab === 'general' && (
              <div className="dsh-settings-card">
                <div className="dsh-settings-row">
                  <div>
                    <Typography.Text strong style={{ fontSize: 13.5, display: 'block' }}>
                      {t('settingsModal.appearanceLabel')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('settingsModal.appearanceDesc')}
                    </Typography.Text>
                  </div>
                  <Segmented
                    size="small"
                    value={colorScheme}
                    onChange={(v) => setColorScheme(v as 'light' | 'dark')}
                    options={[
                      { value: 'light', icon: <SunOutlined />, label: t('common.lightMode') },
                      { value: 'dark', icon: <MoonOutlined />, label: t('common.darkMode') },
                    ]}
                  />
                </div>

                <div className="dsh-settings-card-divider" />

                <div className="dsh-settings-row">
                  <div>
                    <Typography.Text strong style={{ fontSize: 13.5, display: 'block' }}>
                      {t('settingsModal.languageLabel')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('settingsModal.languageDesc')}
                    </Typography.Text>
                  </div>
                  <Segmented
                    size="small"
                    value={locale}
                    onChange={(v) => setLocale(v as 'zh-CN' | 'en-US')}
                    options={[
                      { value: 'zh-CN', label: t('common.langZh') },
                      { value: 'en-US', label: t('common.langEn') },
                    ]}
                  />
                </div>

                <div className="dsh-settings-card-divider" />

                <div className="dsh-settings-row">
                  <div>
                    <Typography.Text strong style={{ fontSize: 13.5, display: 'block' }}>
                      {t('settingsModal.defaultPermLabel')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('settingsModal.defaultPermDesc')}
                    </Typography.Text>
                  </div>
                  <Select<PermMode>
                    size="small"
                    style={{ width: 185 }}
                    value={permMode}
                    onChange={setPermMode}
                    options={[
                      { value: 'workspace_edit', label: t('workspace.permWorkspaceEdit') },
                      { value: 'confirm', label: t('workspace.permDefaultConfirm') },
                      { value: 'readonly', label: t('workspace.permReadOnly') },
                    ]}
                  />
                </div>
              </div>
            )}

            {tab === 'client' && (
              <Flex vertical gap={14}>
                <div className="dsh-settings-card">
                  <Flex align="center" justify="space-between" gap={12}>
                    <div>
                      <Typography.Text strong style={{ fontSize: 13.5, display: 'block' }}>
                        {t('settingsModal.desktopBridgeLabel')}
                      </Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {pcBridgeOnline ? t('workspace.pcReady') : t('workspace.pcPaused')}
                      </Typography.Text>
                    </div>
                    <Switch checked={pcBridgeOnline} onChange={togglePcBridge} />
                  </Flex>
                </div>

                <div className="dsh-settings-card">
                  <Typography.Text strong style={{ fontSize: 13.5, display: 'block', marginBottom: 14 }}>
                    {t('common.downloadClient')}
                  </Typography.Text>
                  <Flex align="center" justify="space-around" wrap gap={16}>
                    <div style={{ textAlign: 'center' }}>
                      <QRCode value="https://gitee.com/etvec/aether-pm-hub/releases" size={120} />
                      <Typography.Text type="secondary" style={{ fontSize: 11.5, display: 'block', marginTop: 6 }}>
                        App (iOS / Android)
                      </Typography.Text>
                    </div>
                    <Flex vertical gap={8}>
                      <Button type="primary" icon={<DownloadOutlined />} onClick={openClientReleasePage}>
                        Windows x64 (.exe)
                      </Button>
                      <Button icon={<DownloadOutlined />} onClick={openClientReleasePage}>
                        macOS Apple Silicon (.dmg)
                      </Button>
                    </Flex>
                  </Flex>
                </div>
              </Flex>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
