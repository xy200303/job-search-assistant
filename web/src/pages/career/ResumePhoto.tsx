import { CameraOutlined, SunOutlined } from '@ant-design/icons';
import { Alert, App, Button, Flex, Modal, Typography } from 'antd';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HubApiError, hubRequest } from '@/api/client';

interface PhotoProps {
  accessToken: string;
  tenantId: string;
  photo: string;
  onChange: (photo: string) => void;
  onBusy: (pending: boolean) => void;
}

async function readPhoto(file: File) {
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error();
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 16000000) throw new Error();
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.95);
  } finally {
    bitmap.close();
  }
}

export default function ResumePhoto({ accessToken, tenantId, photo, onChange, onBusy }: PhotoProps) {
  const { t } = useTranslation();
  const { modal } = App.useApp();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [original, setOriginal] = useState('');
  const [preview, setPreview] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  function select(value: string) {
    setOriginal('');
    setError('');
    onChange(value);
  }

  async function upload(file: File) {
    onBusy(true);
    try {
      select(await readPhoto(file));
    } catch {
      setError(t('resume.photoInvalid'));
    } finally {
      onBusy(false);
    }
  }

  function enhance() {
    modal.confirm({
      title: t('resume.beautify'), content: t('resume.consent'),
      okText: t('resume.start'), cancelText: t('resume.later'),
      onOk() {
        setError('');
        onBusy(true);
        setAdjusting(true);
        void hubRequest<{ photo: string }>('/api/v1/resumes/photo/enhance', {
          accessToken, tenantId, method: 'POST', body: { photo, consent: true, client: 'web' },
        }).then(result => setPreview(result.photo))
          .catch(err => setError(err instanceof HubApiError ? err.message : t('resume.photoFailed')))
          .finally(() => { onBusy(false); setAdjusting(false); });
      },
    });
  }

  return (
    <div className="resume-portrait">
      <div className="resume-portrait-thumb">
        {photo ? <img src={photo} alt={t('resume.photo')} /> : <CameraOutlined />}
      </div>
      <div>
        <Typography.Text strong>{t('resume.photo')}</Typography.Text>
        <Typography.Paragraph type="secondary">{t('resume.photoTip')}</Typography.Paragraph>
        <input hidden type="file" ref={input} accept="image/jpeg,image/png" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void upload(file);
        }} />
        <Flex gap={8} wrap>
          <Button size="small" onClick={() => input.current?.click()}>{t(photo ? 'resume.replacePhoto' : 'resume.pick')}</Button>
          {photo && <>
            <Button size="small" type="primary" ghost icon={<SunOutlined />} loading={adjusting} onClick={enhance}>
              {t(adjusting ? 'resume.photoBusy' : 'resume.beautify')}
            </Button>
            {original && <Button size="small" onClick={() => select(original)}>{t('resume.undoPhoto')}</Button>}
            <Button size="small" type="text" danger onClick={() => select('')}>{t('resume.remove')}</Button>
          </>}
        </Flex>
        {error && <Alert type="error" title={error} />}
      </div>
      <Modal open={!!preview} title={t('resume.beautify')} okText={t('resume.usePhoto')} cancelText={t('resume.keepPhoto')}
        centered onCancel={() => setPreview('')} onOk={() => {
          setOriginal(original || photo);
          onChange(preview);
          setPreview('');
        }}>
        <div className="resume-compare">
          {preview && [photo, preview].map((src, index) => (
            <figure key={index}>
              <img src={src} alt={t(index ? 'resume.after' : 'resume.before')} />
              <figcaption>{t(index ? 'resume.after' : 'resume.before')}</figcaption>
            </figure>
          ))}
        </div>
      </Modal>
    </div>
  );
}
