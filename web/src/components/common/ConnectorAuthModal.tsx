import {
  ApiOutlined,
  CheckCircleFilled,
  LinkOutlined,
  LockOutlined,
  MobileOutlined,
  SwapOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Avatar,
  Button,
  Flex,
  Form,
  Input,
  Modal,
  Segmented,
  Space,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AetherLogo } from '@/components/common/AetherLogo';
import { L, type McpConnectorItem, type UserBoundCredential } from '@/types/domain';
import { useAuthStore } from '@/stores/useAuthStore';

export interface ConnectorAuthModalProps {
  open: boolean;
  connector: McpConnectorItem | null;
  onCancel: () => void;
  onSuccess: (
    connectorId: string,
    credential: UserBoundCredential,
    rawAccount?: string,
    rawSecret?: string,
  ) => void;
}

interface AuthFormValues {
  account?: string;
  password?: string;
  phone?: string;
  smsCode?: string;
}

function maskAccountDisplay(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{11}$/.test(trimmed)) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(7)}`;
  }
  if (trimmed.length > 5) {
    return `${trimmed.slice(0, 3)}•••${trimmed.slice(-2)}`;
  }
  return trimmed;
}

/**
 * OIDC-style Unified Connector Consent & Login Panel:
 * - Co-branded handshake header (Aether PM Hub <-> Target Legacy System)
 * - Displays target system URL, connector source (built-in vs external), and requested scopes
 * - Collects password or SMS OTP for the Hub AES-256-GCM Vault while delegating login handshake to the connector
 */
export function ConnectorAuthModal({
  open,
  connector,
  onCancel,
  onSuccess,
}: ConnectorAuthModalProps) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);

  const [form] = Form.useForm<AuthFormValues>();
  const [activeTab, setActiveTab] = useState<'password' | 'sms_otp'>('password');
  const [countdown, setCountdown] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && connector) {
      form.resetFields();
      if (connector.userAuthMode === 'sms_otp') {
        setActiveTab('sms_otp');
      } else {
        setActiveTab('password');
      }
      setCountdown(0);
    }
  }, [connector, form, open]);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  if (!connector) return null;

  const connectorName = L(locale, connector.name);
  const supportsBoth = connector.userAuthMode === 'password_or_sms';

  const handleSendCode = async () => {
    try {
      await form.validateFields(['phone']);
      const phone = String(form.getFieldValue('phone') ?? '');
      setCountdown(60);
      void message.success(t('connectorsPage.oidcCodeSent', { phone: maskAccountDisplay(phone) }));
    } catch {
      // validation highlighted inline
    }
  };

  const handleFinish = (vals: AuthFormValues) => {
    setSubmitting(true);
    window.setTimeout(() => {
      const rawAccount = activeTab === 'sms_otp' ? (vals.phone ?? '') : (vals.account ?? '');
      const rawSecret = activeTab === 'sms_otp' ? (vals.smsCode ?? '') : (vals.password ?? '');
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const boundAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

      onSuccess(
        connector.id,
        {
          accountMask: maskAccountDisplay(rawAccount),
          authMethod: activeTab,
          status: 'valid',
          boundAt,
        },
        rawAccount,
        rawSecret,
      );
      setSubmitting(false);
      void message.success(t('connectorsPage.oidcSuccess', { name: connectorName }));
    }, 320);
  };

  return (
    <Modal
      open={open}
      centered
      width={460}
      mask={{ closable: false }}
      title={null}
      footer={null}
      onCancel={onCancel}
    >
      <div style={{ paddingTop: 6 }}>
        {/* 1. OIDC Co-Branded Handshake Header */}
        <Flex vertical align="center" gap={10} style={{ textAlign: 'center', marginBottom: 16 }}>
          <Flex align="center" justify="center" gap={14}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                background: 'var(--aether-primary-tint)',
                border: '1px solid var(--ant-color-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AetherLogo size={28} />
            </div>

            <SwapOutlined style={{ fontSize: 18, color: 'var(--ant-color-text-tertiary)' }} />

            <Avatar
              shape="square"
              size={48}
              style={{
                borderRadius: 12,
                background: 'var(--ant-color-primary)',
                fontSize: 18,
                fontWeight: 600,
              }}
              icon={<ApiOutlined />}
            />
          </Flex>

          <Typography.Title level={5} style={{ margin: '2px 0 0' }}>
            {connectorName}
          </Typography.Title>

          <Space size={6} wrap>
            <Tag color={connector.sourceType === 'builtin' ? 'blue' : 'purple'}>
              {connector.sourceType === 'builtin'
                ? t('connectorsPage.sourceBuiltin')
                : t('connectorsPage.sourceExternal')}
            </Tag>
            <Tag icon={<LinkOutlined />}>{connector.targetSystemUrl}</Tag>
          </Space>
        </Flex>

        {/* 2. OIDC Consent Scopes Box */}
        {connector.authScopes.length > 0 && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              background: 'var(--ant-color-fill-quaternary)',
              border: '1px solid var(--ant-color-border-secondary)',
              marginBottom: 16,
            }}
          >
            <Typography.Text strong style={{ fontSize: 12.5, display: 'block', marginBottom: 6 }}>
              {t('connectorsPage.oidcScopesTitle')}
            </Typography.Text>
            <Flex vertical gap={4}>
              {connector.authScopes.map((sc, idx) => (
                <Flex key={idx} align="flex-start" gap={6}>
                  <CheckCircleFilled
                    style={{
                      color: 'var(--ant-color-success)',
                      fontSize: 13,
                      marginTop: 3,
                      flexShrink: 0,
                    }}
                  />
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                    {L(locale, sc)}
                  </Typography.Text>
                </Flex>
              ))}
            </Flex>
          </div>
        )}

        {/* 3. Dual-Mode Login Switcher (Password vs SMS OTP) */}
        {supportsBoth && (
          <Segmented
            block
            value={activeTab}
            style={{ marginBottom: 14 }}
            onChange={(val) => setActiveTab(val as 'password' | 'sms_otp')}
            options={[
              { value: 'password', label: t('connectorsPage.oidcTabPassword') },
              { value: 'sms_otp', label: t('connectorsPage.oidcTabSms') },
            ]}
          />
        )}

        {/* 4. Delegated Login Form */}
        <Form<AuthFormValues> form={form} layout="vertical" onFinish={handleFinish}>
          {activeTab === 'password' ? (
            <>
              <Form.Item
                name="account"
                label={t('connectorsPage.oidcAccountLabel')}
                rules={[{ required: true }]}
              >
                <Input
                  prefix={<UserOutlined style={{ color: 'var(--ant-color-text-tertiary)' }} />}
                  placeholder={t('connectorsPage.oidcAccountPlaceholder')}
                />
              </Form.Item>
              <Form.Item
                name="password"
                label={t('connectorsPage.oidcPasswordLabel')}
                rules={[{ required: true }]}
              >
                <Input.Password
                  prefix={<LockOutlined style={{ color: 'var(--ant-color-text-tertiary)' }} />}
                  placeholder={t('connectorsPage.oidcPasswordPlaceholder')}
                />
              </Form.Item>
            </>
          ) : (
            <>
              <Form.Item
                name="phone"
                label={t('connectorsPage.oidcPhoneLabel')}
                rules={[
                  { required: true },
                  { pattern: /^1\d{10}$/, message: t('connectorsPage.oidcPhonePlaceholder') },
                ]}
              >
                <Input
                  prefix={<MobileOutlined style={{ color: 'var(--ant-color-text-tertiary)' }} />}
                  placeholder={t('connectorsPage.oidcPhonePlaceholder')}
                />
              </Form.Item>
              <Form.Item
                name="smsCode"
                label={t('connectorsPage.oidcSmsCodeLabel')}
                rules={[{ required: true }]}
              >
                <Space.Compact style={{ width: '100%' }}>
                  <Input placeholder={t('connectorsPage.oidcSmsCodePlaceholder')} maxLength={6} />
                  <Button disabled={countdown > 0} onClick={() => void handleSendCode()}>
                    {countdown > 0
                      ? `${countdown}s`
                      : t('connectorsPage.oidcSendCode')}
                  </Button>
                </Space.Compact>
              </Form.Item>
            </>
          )}

          <Flex justify="flex-end" gap={24} style={{ marginTop: 8 }}>
            <Button style={{ width: 108 }} onClick={onCancel} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={submitting}
              style={{ flex: 1 }}
            >
              {t('connectorsPage.oidcSubmitBtn')}
            </Button>
          </Flex>
        </Form>
      </div>
    </Modal>
  );
}
