import { Button, Flex, Form, Modal } from 'antd';
import type { FormInstance } from 'antd';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface EnterpriseFormDrawerProps<TValues extends object> {
  open: boolean;
  title: string;
  defaultWidth?: number;
  initialValues?: Partial<TValues>;
  onClose: () => void;
  onSubmit: (values: TValues) => Promise<boolean | void> | boolean | void;
  children: ReactNode | ((form: FormInstance<TValues>) => ReactNode);
}

/**
 * Centered Ant Design 6 Form Modal for all Admin create/edit workflows
 * (while read-only detail/preview inspections remain right-side Drawers).
 * Prevents accidental mask-click dismissal, double-click submission, and browser autofill pollution.
 */
export function EnterpriseFormDrawer<TValues extends object>({
  open,
  title,
  defaultWidth = 560,
  initialValues,
  onClose,
  onSubmit,
  children,
}: EnterpriseFormDrawerProps<TValues>) {
  const { t } = useTranslation();
  const [form] = Form.useForm<TValues>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      form.resetFields();
      if (initialValues) {
        form.setFieldsValue(initialValues as Parameters<typeof form.setFieldsValue>[0]);
      }
    }
  }, [form, initialValues, open]);

  const handleFinish = async (vals: TValues) => {
    setSubmitting(true);
    try {
      const res = await onSubmit(vals);
      if (res !== false) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      centered
      width={defaultWidth}
      title={title}
      onCancel={onClose}
      destroyOnHidden
      mask={{ closable: false }}
      styles={{
        body: {
          maxHeight: '68vh',
          overflowY: 'auto',
          paddingTop: 12,
          paddingInlineEnd: 4,
        },
      }}
      footer={
        <Flex justify="flex-end" gap={24} style={{ paddingTop: 6 }}>
          <Button style={{ width: 108 }} onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          <Button
            type="primary"
            loading={submitting}
            style={{ minWidth: 108 }}
            onClick={() => form.submit()}
          >
            {t('common.save')}
          </Button>
        </Flex>
      }
    >
      <Form<TValues>
        form={form}
        layout="vertical"
        autoComplete="off"
        onFinish={(vals) => void handleFinish(vals)}
      >
        {typeof children === 'function' ? children(form) : children}
      </Form>
    </Modal>
  );
}
