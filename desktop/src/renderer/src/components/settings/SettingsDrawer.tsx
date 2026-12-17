import { Alert, Drawer, List, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/stores/useAppStore';

export function SettingsDrawer() {
  const { t } = useTranslation();
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const allowedDirs = useAppStore((s) => s.allowedDirs);

  return (
    <Drawer
      title={t('workspace.settings')}
      open={open}
      onClose={() => setOpen(false)}
      resizable={{ onResize: () => {} }}
    >
      <Alert type="info" showIcon title={t('status.guardStrict')} style={{ marginBottom: 16 }} />
      <List
        size="small"
        bordered
        dataSource={allowedDirs}
        renderItem={(d) => (
          <List.Item>
            <Typography.Text code>{d}</Typography.Text>
          </List.Item>
        )}
      />
    </Drawer>
  );
}
