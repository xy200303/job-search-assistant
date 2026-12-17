import { PlusOutlined } from '@ant-design/icons';
import { App as AntdApp, Button, Card, Empty, Flex, Form, Input, Modal, Switch, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/stores/useAppStore';

export function SchedulerView() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const rows = useAppStore((s) => s.scheduledTasks);
  const createScheduledTask = useAppStore((s) => s.createScheduledTask);
  const toggleScheduledTask = useAppStore((s) => s.toggleScheduledTask);
  const [open, setOpen] = useState(false);

  return (
    <div style={{ padding: 24, overflowY: 'auto', height: '100%' }}>
      <Flex align="center" justify="space-between" style={{ marginBottom: 16 }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {t('workspace.scheduler')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('workspace.schedulerDesc')}</Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          {t('workspace.createTaskBtn')}
        </Button>
      </Flex>

      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} /> }}
          dataSource={rows}
          columns={[
            { title: t('workspace.scheduler'), dataIndex: 'name' },
            { title: 'Cron', dataIndex: 'cron_expr', render: (v: string) => <Tag>{v}</Tag> },
            {
              title: 'Enabled',
              render: (_, r) => (
                <Switch
                  checked={r.enabled}
                  onChange={(checked) => void toggleScheduledTask(r.id, checked)}
                />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={t('workspace.createTaskBtn')}
        open={open}
        centered
        footer={null}
        mask={{ closable: false }}
        onCancel={() => setOpen(false)}
      >
        <Form
          layout="vertical"
          initialValues={{ cron: '0 17 * * 5' }}
          onFinish={async (vals: { name: string; cron: string }) => {
            try {
              await createScheduledTask(vals.name, vals.cron);
              setOpen(false);
              void message.success(t('common.savedSuccess'));
            } catch (err) {
              void message.error(err instanceof Error ? err.message : t('err.network'));
            }
          }}
        >
          <Form.Item name="name" label={t('workspace.scheduler')} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="cron" label="Cron" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            {t('common.save')}
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
