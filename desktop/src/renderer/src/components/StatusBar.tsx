import { Badge, Button, Flex, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/stores/useAppStore';

export function StatusBar() {
  const { t } = useTranslation();
  const bridgeState = useAppStore((s) => s.bridgeState);
  const toggleBridgePause = useAppStore((s) => s.toggleBridgePause);

  const badgeStatus = bridgeState === 'online' ? 'success' : bridgeState === 'paused' ? 'warning' : 'default';
  const labelKey =
    bridgeState === 'online'
      ? 'status.bridgeOnline'
      : bridgeState === 'paused'
        ? 'status.bridgePaused'
        : 'status.bridgeOffline';

  return (
    <Flex
      align="center"
      justify="space-between"
      style={{
        height: 28,
        paddingInline: 14,
        background: 'var(--ant-color-bg-layout)',
        borderTop: '0.5px solid var(--ant-color-border)',
      }}
    >
      <Button type="text" size="small" onClick={toggleBridgePause} style={{ paddingInline: 4, height: 22 }}>
        <Badge status={badgeStatus} text={<span style={{ fontSize: 12 }}>{t(labelKey)}</span>} />
      </Button>

      <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
        {t('status.guardStrict')}
      </Typography.Text>
    </Flex>
  );
}
