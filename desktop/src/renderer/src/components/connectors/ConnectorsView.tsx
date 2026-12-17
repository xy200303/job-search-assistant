import { DeleteOutlined, FolderAddOutlined, SafetyOutlined } from '@ant-design/icons';
import { Alert, App as AntdApp, Button, Card, Col, Empty, Flex, Input, List, Row, Space, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/stores/useAppStore';

export function ConnectorsView() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const allowedDirs = useAppStore((s) => s.allowedDirs);
  const connectors = useAppStore((s) => s.connectors);
  const addAllowedDir = useAppStore((s) => s.addAllowedDir);
  const removeAllowedDir = useAppStore((s) => s.removeAllowedDir);

  const [newDir, setNewDir] = useState('');

  return (
    <div style={{ padding: 24, overflowY: 'auto', height: '100%' }}>
      <Typography.Title level={4} style={{ marginTop: 0 }}>
        {t('workspace.connectors')}
      </Typography.Title>
      <Typography.Paragraph type="secondary">{t('workspace.connectorsDesc')}</Typography.Paragraph>

      <Alert
        type="success"
        showIcon
        icon={<SafetyOutlined />}
        title={t('status.guardStrict')}
        style={{ marginBottom: 16 }}
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} md={13}>
          <Card
            title={t('workspace.settings')}
            extra={
              <Button
                size="small"
                danger
                onClick={() => void message.warning(t('workspace.guardBlockedMsg'))}
              >
                {t('workspace.testGuardBtn')}
              </Button>
            }
          >
            <Flex gap={8} style={{ marginBottom: 12 }}>
              <Input
                value={newDir}
                onChange={(e) => setNewDir(e.target.value)}
                placeholder={t('workspace.addDirPlaceholder')}
              />
              <Button
                type="primary"
                icon={<FolderAddOutlined />}
                onClick={() => {
                  const trimmed = newDir.trim();
                  if (!trimmed) return;
                  addAllowedDir(trimmed);
                  setNewDir('');
                  void message.success(t('common.savedSuccess'));
                }}
              >
                {t('workspace.addDirBtn')}
              </Button>
            </Flex>

            <List
              size="small"
              bordered
              locale={{ emptyText: t('common.emptyData') }}
              dataSource={allowedDirs}
              renderItem={(dir) => (
                <List.Item
                  actions={[
                    <Button
                      key="del"
                      type="text"
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                      onClick={() => removeAllowedDir(dir)}
                    />,
                  ]}
                >
                  <Typography.Text code>{dir}</Typography.Text>
                </List.Item>
              )}
            />
          </Card>
        </Col>

        <Col xs={24} md={11}>
          <Card title={t('workspace.sourceRemoteMcp')}>
            {connectors.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} />
            ) : (
              <Space direction="vertical" style={{ width: '100%' }}>
                {connectors.map((m) => (
                  <Flex key={m.id} align="center" justify="space-between">
                    <Space size={6}>
                      <Tag color={m.enabled ? 'blue' : 'default'}>{m.code}</Tag>
                      <Typography.Text style={{ fontSize: 12.5 }}>{m.name}</Typography.Text>
                    </Space>
                    <Typography.Text type="secondary" className="tabular-nums">
                      {m.avg_latency_ms}ms
                    </Typography.Text>
                  </Flex>
                ))}
              </Space>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
}
