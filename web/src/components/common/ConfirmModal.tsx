import { ExclamationCircleFilled } from '@ant-design/icons';
import { Button, Flex, Modal, Space, Typography } from 'antd';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmText?: string;
  danger?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

// Enterprise anti-misclick Modal strictly enforcing AGENTS.md §5.2.4:
// centered, mask={{ closable: false }}, Cancel 108px + gap >= 24px + Confirm button.
export function ConfirmModal({
  open,
  title,
  description,
  confirmText,
  danger = true,
  loading = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  const { t } = useTranslation();

  return (
    <Modal
      open={open}
      centered
      mask={{ closable: false }}
      onCancel={onCancel}
      title={
        <Space>
          <ExclamationCircleFilled style={{ color: 'var(--ant-color-warning)' }} />
          <span>{title}</span>
        </Space>
      }
      footer={
        <Flex justify="flex-end" gap={24} style={{ paddingTop: 8 }}>
          <Button style={{ width: 108 }} onClick={onCancel} disabled={loading}>
            {t('common.cancel')}
          </Button>
          <Button
            type="primary"
            danger={danger}
            loading={loading}
            style={{ minWidth: 108 }}
            onClick={onConfirm}
          >
            {confirmText ?? t('common.confirm')}
          </Button>
        </Flex>
      }
    >
      <div style={{ marginBottom: 0 }}>
        {typeof description === 'string' ? (
          <Typography.Paragraph style={{ marginBottom: 0 }}>{description}</Typography.Paragraph>
        ) : (
          description
        )}
      </div>
    </Modal>
  );
}
