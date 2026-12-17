import { EyeOutlined, FilePdfOutlined } from '@ant-design/icons';
import { Button, Card, Drawer, Empty, Flex, Segmented, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/stores/useAppStore';

export function DossierView() {
  const { t } = useTranslation();
  const dossiers = useAppStore((s) => s.dossiers);
  const previewDossierId = useAppStore((s) => s.previewDossierId);
  const setPreviewDossierId = useAppStore((s) => s.setPreviewDossierId);
  const selectSession = useAppStore((s) => s.selectSession);

  const [ext, setExt] = useState<string>('ALL');
  const filtered = dossiers.filter((f) => ext === 'ALL' || f.ext.toUpperCase() === ext);
  const active = dossiers.find((f) => f.id === previewDossierId) ?? null;

  return (
    <div style={{ padding: 24, overflowY: 'auto', height: '100%' }}>
      <Flex align="center" justify="space-between" style={{ marginBottom: 16 }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {t('workspace.dossier')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('workspace.dossierDesc')}</Typography.Text>
        </div>
        <Segmented value={ext} onChange={(v) => setExt(String(v))} options={['ALL', 'PDF', 'DOCX', 'XLSX']} />
      </Flex>

      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} /> }}
          dataSource={filtered}
          columns={[
            {
              title: t('workspace.dossier'),
              render: (_, r) => (
                <Space>
                  <FilePdfOutlined style={{ color: 'var(--ant-color-primary)' }} />
                  <Typography.Text strong>{r.file_name}</Typography.Text>
                </Space>
              ),
            },
            { title: 'Format', dataIndex: 'ext', render: (v: string) => <Tag>{v.toUpperCase()}</Tag> },
            {
              title: 'Size',
              dataIndex: 'size_label',
              align: 'right',
              render: (v: string) => <span className="tabular-nums">{v}</span>,
            },
            {
              title: 'Action',
              render: (_, r) => (
                <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setPreviewDossierId(r.id)}>
                  {t('common.detail')}
                </Button>
              ),
            },
          ]}
        />
      </Card>

      <Drawer
        open={Boolean(active)}
        title={active?.file_name}
        onClose={() => setPreviewDossierId(null)}
        extra={
          active?.session_id ? (
            <Button
              type="primary"
              size="small"
              onClick={() => {
                const sid = active.session_id ?? null;
                setPreviewDossierId(null);
                void selectSession(sid);
              }}
            >
              Session →
            </Button>
          ) : null
        }
      >
        <Typography.Paragraph>{t('status.guardStrict')}</Typography.Paragraph>
      </Drawer>
    </div>
  );
}
