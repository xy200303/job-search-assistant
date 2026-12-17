import {
  BankOutlined,
  GlobalOutlined,
  LaptopOutlined,
  LockOutlined,
  MobileOutlined,
  MoonOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SunOutlined,
  UserOutlined,
  WechatOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Flex,
  Form,
  Input,
  QRCode,
  Segmented,
  Space,
  Spin,
  Typography,
} from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { hubApi, type WeChatQRCodeDTO } from '@/api/hubApi';
import { AetherLogo } from '@/components/common/AetherLogo';
import { useAuthStore } from '@/stores/useAuthStore';

type AuthMode = 'login' | 'register';
type PhoneLoginTab = 'password' | 'sms';

interface LoginFormValues {
  phone: string;
  password?: string;
  smsCode?: string;
}

interface RegisterFormValues {
  name: string;
  phone: string;
  companyName?: string;
  password: string;
  confirmPassword: string;
}

export function AuthPage({ mode }: { mode: AuthMode }) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const locale = useAuthStore((s) => s.locale);
  const colorScheme = useAuthStore((s) => s.colorScheme);
  const publicConfig = useAuthStore((s) => s.publicConfig);
  const setLocale = useAuthStore((s) => s.setLocale);
  const toggleColorScheme = useAuthStore((s) => s.toggleColorScheme);
  const refreshPublicAuthConfig = useAuthStore((s) => s.refreshPublicAuthConfig);
  const loginWithCredentials = useAuthStore((s) => s.loginWithCredentials);
  const registerAndLogin = useAuthStore((s) => s.registerAndLogin);
  const acceptLoginPayload = useAuthStore((s) => s.acceptLoginPayload);

  const [loginForm] = Form.useForm<LoginFormValues>();
  const [registerForm] = Form.useForm<RegisterFormValues>();
  const [bindForm] = Form.useForm<{ phone: string; password: string }>();

  const [phoneTab, setPhoneTab] = useState<PhoneLoginTab>('password');
  const [wechatScanMode, setWechatScanMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [sendingSms, setSendingSms] = useState(false);

  // WeChat OAuth QR & Bind state
  const [qrLoading, setQrLoading] = useState(false);
  const [qrData, setQrData] = useState<WeChatQRCodeDTO | null>(null);
  const [wechatBindTicket, setWechatBindTicket] = useState<string>('');
  const [wechatNickname, setWechatNickname] = useState<string>('');
  const [callbackBusy, setCallbackBusy] = useState(false);
  const consumedCodeRef = useRef<string>('');

  const redirectTarget = useMemo(() => {
    const raw = searchParams.get('redirect') ?? '';
    return raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/login') && !raw.startsWith('/register')
      ? raw
      : '/';
  }, [searchParams]);

  useEffect(() => {
    void refreshPublicAuthConfig();
  }, [mode, refreshPublicAuthConfig]);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  // Reset auth view if admin or .env disabled WeChat / SMS
  useEffect(() => {
    if (wechatScanMode && !publicConfig.wechat_login_enabled) {
      setWechatScanMode(false);
    }
    if (phoneTab === 'sms' && !publicConfig.sms_login_enabled) {
      setPhoneTab('password');
    }
  }, [phoneTab, publicConfig.sms_login_enabled, publicConfig.wechat_login_enabled, wechatScanMode]);

  const loadWeChatQr = useCallback(async () => {
    setQrLoading(true);
    try {
      const fallbackUri = `${window.location.origin}/login`;
      const data = await hubApi.fetchWeChatQRCode(fallbackUri);
      setQrData(data);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '加载微信二维码失败');
    } finally {
      setQrLoading(false);
    }
  }, [message]);

  useEffect(() => {
    if (mode === 'login' && wechatScanMode && publicConfig.wechat_login_enabled && !wechatBindTicket) {
      void loadWeChatQr();
    }
  }, [loadWeChatQr, mode, publicConfig.wechat_login_enabled, wechatBindTicket, wechatScanMode]);

  // Handle WeChat OAuth2 redirect callback (?code=...&state=...)
  useEffect(() => {
    const code = searchParams.get('code')?.trim() ?? '';
    const state = searchParams.get('state')?.trim() ?? '';
    if (!code || !state || consumedCodeRef.current === code) return;
    consumedCodeRef.current = code;

    setCallbackBusy(true);
    void hubApi
      .exchangeWeChatCallback(code, state)
      .then((res) => {
        const cleaned = new URLSearchParams(searchParams);
        cleaned.delete('code');
        cleaned.delete('state');
        setSearchParams(cleaned, { replace: true });

        if (res.bound && res.login) {
          acceptLoginPayload(res.login);
          void navigate(redirectTarget, { replace: true });
          return;
        }
        if (res.bind_ticket) {
          setWechatBindTicket(res.bind_ticket);
          setWechatNickname(res.nickname || 'WeChat User');
        }
      })
      .catch((err: unknown) => {
        void message.error(err instanceof Error ? err.message : '微信登录回调验证失败');
      })
      .finally(() => {
        setCallbackBusy(false);
      });
  }, [acceptLoginPayload, message, navigate, redirectTarget, searchParams, setSearchParams]);

  const phoneTabOptions = useMemo(() => {
    const opts: Array<{ value: PhoneLoginTab; label: string }> = [
      { value: 'password', label: t('auth.tabPassword') },
    ];
    if (publicConfig.sms_login_enabled) {
      opts.push({ value: 'sms', label: t('auth.tabSms') });
    }
    return opts;
  }, [publicConfig.sms_login_enabled, t]);

  const handleSendSms = async () => {
    if (sendingSms || countdown > 0) return;
    setSendingSms(true);
    try {
      await loginForm.validateFields(['phone']);
      const phone = String(loginForm.getFieldValue('phone') ?? '').trim();
      const result = await hubApi.sendLoginSms(phone);
      const masked = `${phone.slice(0, 3)}****${phone.slice(7)}`;
      setCountdown(result.cooldown_seconds);
      void message.info(t('auth.smsSentHint', { phone: masked }));
    } catch (error) {
      if (error instanceof Error) void message.error(error.message);
    } finally {
      setSendingSms(false);
    }
  };

  const handleLoginSubmit = async (vals: LoginFormValues) => {
    setSubmitting(true);
    try {
      if (phoneTab === 'password' && vals.password) {
        await loginWithCredentials(vals.phone.trim(), vals.password);
      } else if (phoneTab === 'sms' && vals.smsCode) {
        acceptLoginPayload(await hubApi.loginSms(vals.phone.trim(), vals.smsCode));
      } else {
        return;
      }
      void navigate(redirectTarget, { replace: true });
    } catch (err) {
      void message.error(err instanceof Error ? err.message : t('auth.loginFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (vals: RegisterFormValues) => {
    setSubmitting(true);
    try {
      const bindTicket = searchParams.get('bind_ticket') ?? wechatBindTicket;
      await registerAndLogin({
        name: vals.name.trim(),
        phone: vals.phone.trim(),
        password: vals.password,
        company_name: vals.companyName?.trim() || undefined,
        wechat_bind_ticket: bindTicket || undefined,
      });
      void message.success(t('common.actionSuccess'));
      void navigate(redirectTarget, { replace: true });
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '注册失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBindExistingSubmit = async (vals: { phone: string; password: string }) => {
    setSubmitting(true);
    try {
      const res = await hubApi.bindWeChatAccount({
        bind_ticket: wechatBindTicket,
        phone: vals.phone.trim(),
        password: vals.password,
      });
      acceptLoginPayload(res);
      void message.success(t('common.actionSuccess'));
      void navigate(redirectTarget, { replace: true });
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '绑定失败');
    } finally {
      setSubmitting(false);
    }
  };

  const renderLoginPanel = () => {
    if (callbackBusy) {
      return (
        <Flex vertical align="center" gap={14} style={{ paddingBlock: 48 }}>
          <Spin size="large" />
          <Typography.Text type="secondary">{t('auth.wechatScanHint')}</Typography.Text>
        </Flex>
      );
    }

    if (wechatBindTicket) {
      return (
        <div>
          <Typography.Title level={3} style={{ margin: '0 0 6px', fontWeight: 600 }}>
            {t('auth.wechatBindTitle')}
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 22 }}>
            {t('auth.wechatBindSubtitle', { nickname: wechatNickname })}
          </Typography.Paragraph>

          <Form
            form={bindForm}
            layout="vertical"
            requiredMark={false}
            onFinish={(vals) => void handleBindExistingSubmit(vals)}
          >
            <Form.Item
              name="phone"
              label={t('auth.phoneLabel')}
              rules={[
                { required: true },
                { pattern: /^1\d{10}$/, message: t('auth.phonePlaceholder') },
              ]}
            >
              <Input size="large" prefix={<MobileOutlined />} placeholder={t('auth.phonePlaceholder')} />
            </Form.Item>
            <Form.Item name="password" label={t('auth.passwordLabel')} rules={[{ required: true }]}>
              <Input.Password
                size="large"
                prefix={<LockOutlined />}
                placeholder={t('auth.passwordPlaceholder')}
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={submitting}>
              {t('auth.wechatBindSubmit')}
            </Button>
          </Form>

          <Flex vertical gap={8} style={{ marginTop: 14 }}>
            {publicConfig.register_enabled && (
              <Button
                block
                onClick={() => void navigate(`/register?bind_ticket=${encodeURIComponent(wechatBindTicket)}`)}
              >
                {t('auth.wechatRegisterAndBind')}
              </Button>
            )}
            <Button
              type="text"
              block
              onClick={() => {
                setWechatBindTicket('');
                setWechatNickname('');
              }}
            >
              {t('auth.wechatCancelBind')}
            </Button>
          </Flex>
        </div>
      );
    }

    if (wechatScanMode && publicConfig.wechat_login_enabled) {
      return (
        <div>
          <Typography.Title level={3} style={{ margin: '0 0 6px', fontWeight: 600 }}>
            {t('auth.tabWechat')}
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 20 }}>
            {t('auth.wechatScanHint')}
          </Typography.Paragraph>

          <div className="pm-auth-wechat-box">
            {qrLoading ? (
              <div style={{ paddingBlock: 52 }}>
                <Spin />
              </div>
            ) : qrData?.configured && qrData.authorize_url ? (
              <Flex vertical align="center" gap={14}>
                <QRCode value={qrData.authorize_url} size={200} />
                <Space size={10}>
                  <Button
                    type="primary"
                    icon={<WechatOutlined />}
                    onClick={() => {
                      window.location.href = qrData.authorize_url;
                    }}
                  >
                    {t('auth.wechatOpenAuthBtn')}
                  </Button>
                  <Button icon={<ReloadOutlined />} onClick={() => void loadWeChatQr()}>
                    {t('auth.wechatRefreshBtn')}
                  </Button>
                </Space>
              </Flex>
            ) : (
              <Flex vertical align="center" gap={10} style={{ paddingBlock: 12 }}>
                <WechatOutlined style={{ fontSize: 36, color: 'var(--ant-color-text-tertiary)' }} />
                <Typography.Text strong>{t('auth.wechatUnconfiguredTitle')}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 13, lineHeight: 1.65 }}>
                  {t('auth.wechatUnconfiguredDesc')}
                </Typography.Text>
              </Flex>
            )}
          </div>

          <Button
            type="text"
            block
            style={{ marginTop: 14 }}
            onClick={() => setWechatScanMode(false)}
          >
            {t('auth.backToPhoneLogin')}
          </Button>
        </div>
      );
    }

    return (
      <div>
        <Typography.Title level={3} style={{ margin: '0 0 6px', fontWeight: 600 }}>
          {t('auth.loginTitle')}
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 22 }}>
          {t('auth.loginSubtitle')}
        </Typography.Paragraph>

        {phoneTabOptions.length > 1 && (
          <Segmented
            block
            size="large"
            value={phoneTab}
            style={{ marginBottom: 20 }}
            onChange={(v) => setPhoneTab(v as PhoneLoginTab)}
            options={phoneTabOptions}
          />
        )}

        <Form<LoginFormValues>
          form={loginForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(vals) => void handleLoginSubmit(vals)}
        >
          <Form.Item
            name="phone"
            label={t('auth.phoneLabel')}
            rules={[
              { required: true },
              { pattern: /^1\d{10}$/, message: t('auth.phonePlaceholder') },
            ]}
          >
            <Input
              size="large"
              prefix={<MobileOutlined />}
              placeholder={t('auth.phonePlaceholder')}
              autoComplete="username"
            />
          </Form.Item>

          {phoneTab === 'password' ? (
            <Form.Item name="password" label={t('auth.passwordLabel')} rules={[{ required: true }]}>
              <Input.Password
                size="large"
                prefix={<LockOutlined />}
                placeholder={t('auth.passwordPlaceholder')}
                autoComplete="current-password"
              />
            </Form.Item>
          ) : (
            <Form.Item label={t('auth.smsCodeLabel')} htmlFor="login-sms-code">
              <Space.Compact style={{ width: '100%' }}>
                <Form.Item name="smsCode" noStyle preserve={false} rules={[{ required: true, pattern: /^\d{6}$/, message: t('auth.smsCodePlaceholder') }]}>
                  <Input id="login-sms-code" size="large" maxLength={6} inputMode="numeric" autoComplete="one-time-code" placeholder={t('auth.smsCodePlaceholder')} />
                </Form.Item>
                <Button size="large" loading={sendingSms} disabled={countdown > 0 || submitting} onClick={() => void handleSendSms()}>
                  {countdown > 0 ? `${countdown}s` : t('auth.sendSmsBtn')}
                </Button>
              </Space.Compact>
            </Form.Item>
          )}

          <Button
            type="primary"
            htmlType="submit"
            size="large"
            block
            loading={submitting}
            style={{ marginTop: 6 }}
          >
            {t('auth.submitLogin')}
          </Button>
        </Form>

        {publicConfig.register_enabled && (
          <div className="pm-auth-switch-foot">
            <Typography.Text type="secondary">{t('auth.noAccountYet')}</Typography.Text>
            <Link to={`/register${location.search}`}>{t('auth.goRegisterLink')}</Link>
          </div>
        )}
      </div>
    );
  };

  const renderRegisterPanel = () => {
    if (!publicConfig.register_enabled) {
      return (
        <div>
          <Typography.Title level={3} style={{ margin: '0 0 12px', fontWeight: 600 }}>
            {t('auth.registerDisabledTitle')}
          </Typography.Title>
          <Alert
            type="warning"
            showIcon
            title={t('auth.registerDisabledDesc')}
            style={{ marginBottom: 20 }}
          />
          <Button type="primary" size="large" block onClick={() => void navigate('/login')}>
            {t('auth.goLoginLink')}
          </Button>
        </div>
      );
    }

    return (
      <div>
        <Typography.Title level={3} style={{ margin: '0 0 6px', fontWeight: 600 }}>
          {t('auth.registerTitle')}
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 20 }}>
          {t('auth.registerSubtitle')}
        </Typography.Paragraph>

        <Form<RegisterFormValues>
          form={registerForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(vals) => void handleRegisterSubmit(vals)}
        >
          <Form.Item name="name" label={t('auth.nameLabel')} rules={[{ required: true }]}>
            <Input size="large" prefix={<UserOutlined />} placeholder={t('auth.namePlaceholder')} />
          </Form.Item>

          <Form.Item
            name="phone"
            label={t('auth.phoneLabel')}
            rules={[
              { required: true },
              { pattern: /^1\d{10}$/, message: t('auth.phonePlaceholder') },
            ]}
          >
            <Input
              size="large"
              prefix={<MobileOutlined />}
              placeholder={t('auth.phonePlaceholder')}
              autoComplete="tel"
            />
          </Form.Item>

          {publicConfig.allow_create_tenant && (
            <Form.Item name="companyName" label={t('auth.companyLabel')}>
              <Input
                size="large"
                prefix={<BankOutlined />}
                placeholder={t('auth.companyPlaceholder')}
              />
            </Form.Item>
          )}

          <Form.Item
            name="password"
            label={t('auth.passwordLabel')}
            rules={[
              { required: true },
              { min: 8, message: t('auth.passwordMinRule') },
            ]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined />}
              placeholder={t('auth.passwordMinRule')}
              autoComplete="new-password"
            />
          </Form.Item>

          <Form.Item
            name="confirmPassword"
            label={t('auth.confirmPasswordLabel')}
            dependencies={['password']}
            rules={[
              { required: true },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('password') === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error(t('auth.passwordMismatch')));
                },
              }),
            ]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined />}
              placeholder={t('auth.confirmPasswordPlaceholder')}
              autoComplete="new-password"
            />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            size="large"
            block
            loading={submitting}
            style={{ marginTop: 4 }}
          >
            {t('auth.submitRegister')}
          </Button>
        </Form>

        <div className="pm-auth-switch-foot">
          <Typography.Text type="secondary">{t('auth.alreadyHaveAccount')}</Typography.Text>
          <Link to="/login">{t('auth.goLoginLink')}</Link>
        </div>
      </div>
    );
  };

  return (
    <div className="pm-auth-shell">
      <header className="pm-auth-topbar">
        <div className="pm-auth-brand-row">
          <AetherLogo size={24} />
          <span className="pm-auth-brand-name">{t('app.name')}</span>
        </div>
        <Space size={6}>
          <Button
            type="text"
            size="small"
            icon={<GlobalOutlined />}
            onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
          >
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </Button>
          <Button
            type="text"
            size="small"
            aria-label="Toggle appearance"
            icon={colorScheme === 'light' ? <MoonOutlined /> : <SunOutlined />}
            onClick={toggleColorScheme}
          />
        </Space>
      </header>

      <main className="pm-auth-stage">
        <div className="pm-auth-split-card">
          <section className="pm-auth-visual">
            <div>
              <h1 className="pm-auth-visual-title">{t('auth.asideHeadline')}</h1>
              <p className="pm-auth-visual-sub">{t('auth.loginSubtitle')}</p>
            </div>

            <div className="pm-auth-blueprint" aria-hidden="true">
              <svg width="260" height="200" viewBox="0 0 260 200" fill="none">
                <rect
                  x="20"
                  y="24"
                  width="220"
                  height="152"
                  rx="14"
                  stroke="var(--ant-color-border)"
                  strokeDasharray="4 4"
                />
                <circle
                  cx="130"
                  cy="100"
                  r="34"
                  fill="var(--ant-color-primary-bg)"
                  stroke="var(--ant-color-primary)"
                  strokeWidth="1.5"
                />
                <circle cx="130" cy="100" r="14" fill="var(--ant-color-primary)" />
                <line x1="68" y1="62" x2="104" y2="82" stroke="var(--ant-color-primary-border)" strokeWidth="1.5" />
                <line x1="192" y1="62" x2="156" y2="82" stroke="var(--ant-color-primary-border)" strokeWidth="1.5" />
                <line x1="68" y1="138" x2="104" y2="118" stroke="var(--ant-color-primary-border)" strokeWidth="1.5" />
                <line x1="192" y1="138" x2="156" y2="118" stroke="var(--ant-color-primary-border)" strokeWidth="1.5" />
                <rect
                  x="42"
                  y="44"
                  width="44"
                  height="30"
                  rx="8"
                  fill="var(--ant-color-bg-container)"
                  stroke="var(--ant-color-border)"
                />
                <rect
                  x="174"
                  y="44"
                  width="44"
                  height="30"
                  rx="8"
                  fill="var(--ant-color-bg-container)"
                  stroke="var(--ant-color-border)"
                />
                <rect
                  x="42"
                  y="126"
                  width="44"
                  height="30"
                  rx="8"
                  fill="var(--ant-color-bg-container)"
                  stroke="var(--ant-color-border)"
                />
                <rect
                  x="174"
                  y="126"
                  width="44"
                  height="30"
                  rx="8"
                  fill="var(--ant-color-bg-container)"
                  stroke="var(--ant-color-border)"
                />
              </svg>
            </div>

            <div className="pm-auth-visual-tags">
              <span className="pm-auth-visual-tag">{t('auth.ledger1Title')}</span>
              <span className="pm-auth-visual-tag">{t('auth.ledger2Title')}</span>
              <span className="pm-auth-visual-tag">{t('auth.ledger3Title')}</span>
            </div>
          </section>

          <section className="pm-auth-panel">
            {mode === 'login' && publicConfig.wechat_login_enabled && !wechatBindTicket && !callbackBusy && (
              <div className="pm-auth-corner-wrap">
                <span className="pm-auth-corner-tip">
                  {wechatScanMode ? t('auth.backToPhoneLogin') : t('auth.tabWechat')}
                </span>
                <button
                  type="button"
                  className="pm-auth-corner-btn"
                  aria-label={wechatScanMode ? t('auth.backToPhoneLogin') : t('auth.tabWechat')}
                  onClick={() => setWechatScanMode((prev) => !prev)}
                >
                  {wechatScanMode ? <LaptopOutlined /> : <QrcodeOutlined />}
                </button>
              </div>
            )}
            {mode === 'register' ? renderRegisterPanel() : renderLoginPanel()}
          </section>
        </div>
      </main>

      <footer className="pm-auth-footer">
        {t('app.name')} · {t('auth.platforms')}
      </footer>
    </div>
  );
}
