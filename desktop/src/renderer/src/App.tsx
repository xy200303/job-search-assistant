import { GlobalOutlined, MoonOutlined, SunOutlined, WechatOutlined } from '@ant-design/icons';
import { App as AntdApp, Button, ConfigProvider, Divider, Flex, Form, Input, Space, Typography } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AetherLogo } from '@/components/AetherLogo';
import { AssistantView } from '@/components/assistant/AssistantView';
import { ChatView } from '@/components/chat/ChatView';
import { ConnectorsView } from '@/components/connectors/ConnectorsView';
import { DossierView } from '@/components/dossier/DossierView';
import { SchedulerView } from '@/components/scheduler/SchedulerView';
import { SettingsDrawer } from '@/components/settings/SettingsDrawer';
import { Sidebar } from '@/components/Sidebar';
import { StatusBar } from '@/components/StatusBar';
import { useAppStore } from '@/stores/useAppStore';
import { buildAntdTheme } from '@/theme/antdTheme';
import { BRAND } from '../../shared/brand';

function DesktopStandaloneAuth() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAppStore((s) => s.locale);
  const colorScheme = useAppStore((s) => s.colorScheme);
  const setLocale = useAppStore((s) => s.setLocale);
  const toggleColorScheme = useAppStore((s) => s.toggleColorScheme);
  const registerEnabled = useAppStore((s) => s.registerEnabled);
  const wechatEnabled = useAppStore((s) => s.wechatEnabled);
  const loginWithPassword = useAppStore((s) => s.loginWithPassword);
  const registerWithPassword = useAppStore((s) => s.registerWithPassword);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [submitting, setSubmitting] = useState(false);

  return (
    <Flex vertical style={{ height: '100vh', width: '100vw', background: 'var(--ant-color-bg-container)' }}>
      <Flex align="center" justify="space-between" style={{ padding: '18px 28px' }}>
        <Space size={8}>
          <AetherLogo size={22} />
          <Typography.Text strong style={{ fontSize: 15 }}>
            {t('app.name')}
          </Typography.Text>
        </Space>
        <Space size={6}>
          <Button
            type="text"
            size="small"
            icon={<GlobalOutlined />}
            onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
          >
            {t('common.switchLang')}
          </Button>
          <Button
            type="text"
            size="small"
            icon={colorScheme === 'light' ? <MoonOutlined /> : <SunOutlined />}
            onClick={toggleColorScheme}
          />
        </Space>
      </Flex>

      <Flex align="center" justify="center" style={{ flex: 1, padding: '16px 24px 48px' }}>
        <div style={{ width: '100%', maxWidth: 380 }}>
          <Typography.Title level={3} style={{ margin: '0 0 6px', fontWeight: 600 }}>
            {mode === 'register' ? t('common.create') : t('common.login')}
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 22 }}>
            {t('workspace.welcomeDesc')}
          </Typography.Paragraph>

          {mode === 'login' ? (
            <Form
              layout="vertical"
              onFinish={async (vals: { phone: string; password: string }) => {
                setSubmitting(true);
                try {
                  await loginWithPassword(vals.phone, vals.password);
                  void message.success(t('common.actionSuccess'));
                } catch (err) {
                  void message.error(err instanceof Error ? err.message : t('err.network'));
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              <Form.Item name="phone" rules={[{ required: true }]}>
                <Input size="large" placeholder={t('auth.phonePlaceholder')} autoComplete="username" />
              </Form.Item>
              <Form.Item name="password" rules={[{ required: true }]}>
                <Input.Password
                  size="large"
                  placeholder={t('auth.passwordPlaceholder')}
                  autoComplete="current-password"
                />
              </Form.Item>
              <Button type="primary" htmlType="submit" size="large" block loading={submitting}>
                {t('auth.submitBtn')}
              </Button>
            </Form>
          ) : (
            <Form
              layout="vertical"
              onFinish={async (vals: { name: string; phone: string; company_name?: string; password: string }) => {
                setSubmitting(true);
                try {
                  await registerWithPassword({
                    name: vals.name,
                    phone: vals.phone,
                    company_name: vals.company_name,
                    password: vals.password,
                  });
                  void message.success(t('common.actionSuccess'));
                } catch (err) {
                  void message.error(err instanceof Error ? err.message : t('err.network'));
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              <Form.Item name="name" rules={[{ required: true }]}>
                <Input size="large" placeholder={t('auth.namePlaceholder')} />
              </Form.Item>
              <Form.Item name="phone" rules={[{ required: true }]}>
                <Input size="large" placeholder={t('auth.phonePlaceholder')} />
              </Form.Item>
              <Form.Item name="company_name">
                <Input size="large" placeholder={t('auth.companyPlaceholder')} />
              </Form.Item>
              <Form.Item name="password" rules={[{ required: true, min: 8 }]}>
                <Input.Password size="large" placeholder={t('auth.passwordPlaceholder')} />
              </Form.Item>
              <Button type="primary" htmlType="submit" size="large" block loading={submitting}>
                {t('auth.registerBtn')}
              </Button>
            </Form>
          )}

          {mode === 'login' && wechatEnabled && (
            <>
              <Divider style={{ margin: '16px 0' }} />
              <Button
                block
                icon={<WechatOutlined style={{ color: 'var(--ant-color-success)' }} />}
                onClick={() => window.open(`${BRAND.defaultHubUrl}/login`, '_blank')}
              >
                {t('auth.wechatWebBtn')}
              </Button>
            </>
          )}

          {(mode === 'register' || registerEnabled) && (
            <Flex justify="center" style={{ marginTop: 18 }}>
              <Button
                type="link"
                size="small"
                onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
              >
                {mode === 'login' ? t('auth.switchToRegister') : t('auth.switchToLogin')}
              </Button>
            </Flex>
          )}
        </div>
      </Flex>
    </Flex>
  );
}

export function App() {
  const loggedIn = useAppStore((s) => s.loggedIn);
  const locale = useAppStore((s) => s.locale);
  const colorScheme = useAppStore((s) => s.colorScheme);
  const activeModule = useAppStore((s) => s.activeModule);
  const setBridgeState = useAppStore((s) => s.setBridgeState);
  const hydrateSession = useAppStore((s) => s.hydrateSession);

  useEffect(() => {
    void window.api?.getStatus().then((st) => {
      setBridgeState(st.bridgeState);
    });
    void hydrateSession();
  }, [hydrateSession, setBridgeState]);

  const renderModule = () => {
    switch (activeModule) {
      case 'assistant':
        return <AssistantView />;
      case 'connectors':
        return <ConnectorsView />;
      case 'scheduler':
        return <SchedulerView />;
      case 'dossier':
        return <DossierView />;
      default:
        return <ChatView />;
    }
  };

  return (
    <ConfigProvider locale={locale === 'en-US' ? enUS : zhCN} theme={buildAntdTheme(colorScheme)}>
      <AntdApp>
        {!loggedIn ? (
          <DesktopStandaloneAuth />
        ) : (
          <Flex vertical style={{ height: '100vh', width: '100vw' }}>
            <Flex style={{ flex: 1, minHeight: 0 }}>
              <Sidebar />
              <div style={{ flex: 1, minWidth: 0, background: 'var(--ant-color-bg-container)', overflow: 'hidden' }}>
                {renderModule()}
              </div>
            </Flex>
            <StatusBar />
            <SettingsDrawer />
          </Flex>
        )}
      </AntdApp>
    </ConfigProvider>
  );
}
