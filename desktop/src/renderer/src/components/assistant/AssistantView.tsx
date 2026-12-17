import { QrcodeOutlined, WechatOutlined } from '@ant-design/icons';
import { Badge, Button, Card, Col, Empty, Flex, Modal, QRCode, Row, Space, Typography } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/stores/useAppStore';
import { BRAND } from '../../../../shared/brand';

export function AssistantView() {
  const { t } = useTranslation();
  const channels = useAppStore((s) => s.assistantChannels);
  const [qrOpen, setQrOpen] = useState(false);

  return (
    <div style={{ padding: 24, overflowY: 'auto', height: '100%' }}>
      <Flex align="center" justify="space-between" style={{ marginBottom: 16 }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {t('workspace.assistant')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('workspace.assistantDesc')}</Typography.Text>
        </div>
        <Button type="primary" icon={<QrcodeOutlined />} onClick={() => setQrOpen(true)}>
          QR Bind
        </Button>
      </Flex>

      {channels.length === 0 ? (
        <Card>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} />
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {channels.map((ch) => (
            <Col key={ch.id} xs={24} md={12}>
              <Card>
                <Flex align="center" justify="space-between">
                  <Space>
                    <WechatOutlined style={{ fontSize: 26, color: 'var(--ant-color-success)' }} />
                    <div>
                      <Typography.Text strong>{ch.name}</Typography.Text>
                      <div>
                        <Badge
                          status={ch.status === 'connected' ? 'success' : 'default'}
                          text={ch.scope_label || ch.status}
                        />
                      </div>
                    </div>
                  </Space>
                </Flex>
              </Card>
            </Col>
          ))}
        </Row>
      )}

      <Modal open={qrOpen} centered footer={null} title={t('workspace.assistant')} onCancel={() => setQrOpen(false)}>
        <Flex justify="center" style={{ padding: 20 }}>
          <QRCode value={BRAND.defaultHubUrl} />
        </Flex>
      </Modal>
    </div>
  );
}
