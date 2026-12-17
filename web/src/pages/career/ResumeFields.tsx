import { CameraOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Flex, Form, Input, Typography, Upload } from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { careerApi, type CareerProfile, type CareerResume } from '@/api/careerApi';

export function mergeDraft(current: CareerProfile, source: CareerResume) {
  const draft = source.structured.draft;
  if (!draft) return current;
  const next = { ...current, details: { ...current.details } };
  for (const key of ['education', 'major', 'school', 'graduation_year'] as const) {
    if (!current[key]?.trim() && draft[key]) next[key] = draft[key];
  }
  for (const key of ['name', 'phone', 'email', 'city', 'target', 'summary', 'skills', 'awards'] as const) {
    if (!current.details[key]?.trim() && draft.details[key]) next.details[key] = draft.details[key];
  }
  for (const key of ['work', 'projects'] as const) {
    const entries = current.details[key] ?? [];
    const additions = draft.details[key]?.filter((item) => !entries.some((row) =>
      row.name === item.name && row.period === item.period && row.role === item.role && row.description === item.description));
    if (additions?.length) next.details[key] = [...entries, ...additions].slice(0, 30);
  }
  const accounts = current.details.social ?? [];
  const additions = draft.details.social?.filter((item) => !accounts.some((row) => row.account === item.account));
  if (additions?.length) next.details.social = [...accounts, ...additions].slice(0, 20);
  return next;
}

export function Entries({ section }: { section: 'work' | 'projects' | 'social' }) {
  const { t } = useTranslation();
  const cv = (key: string) => t(`career.cv.${key}`);
  const social = section === 'social';
  return <Form.List name={['details', section]}>
    {(fields, { add, remove }) => <section className="cv-section">
      <Flex justify="space-between" align="center">
        <h3>{cv(section)}</h3>
        <Button type="link" icon={<PlusOutlined />} disabled={fields.length >= (social ? 20 : 30)}
          onClick={() => add({})}>{t('career.cv.add', { section: cv(section) })}</Button>
      </Flex>
      {fields.map(({ key, name }) => <div key={key} className="cv-entry">
        <Button type="text" danger icon={<DeleteOutlined />} aria-label={cv('remove')} onClick={() => remove(name)} />
        <div className="career-profile-fields">
          {social ? <>
            <Form.Item name={[name, 'platform']} label={cv('platform')}><Input maxLength={64} /></Form.Item>
            <Form.Item name={[name, 'account']} label={cv('account')} rules={[{ required: true, whitespace: true, message: cv('required') }]}><Input maxLength={512} /></Form.Item>
          </> : <>
            <Form.Item name={[name, 'name']} label={cv(section === 'work' ? 'company' : 'project')}><Input maxLength={128} /></Form.Item>
            <Form.Item name={[name, 'role']} label={cv('role')}><Input maxLength={128} /></Form.Item>
            <Form.Item name={[name, 'period']} label={cv('period')}><Input maxLength={128} placeholder={cv('dates')} /></Form.Item>
            <Form.Item name={[name, 'link']} label={cv('link')}><Input maxLength={512} /></Form.Item>
          </>}
        </div>
        {!social && <Form.Item name={[name, 'description']} label={cv('description')}><Input.TextArea autoSize={{ minRows: 2, maxRows: 10 }} maxLength={4000} /></Form.Item>}
      </div>)}
    </section>}
  </Form.List>;
}

interface PortraitProps {
  token: string;
  tenant: string;
  profile: CareerProfile;
  value?: string;
  onChange: (photo: string) => void;
}

export function Portrait({ token, tenant, profile, value, onChange }: PortraitProps) {
  const { message } = App.useApp();
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  useEffect(() => {
    setUrl('');
    if (!profile.has_photo || value !== undefined) return;
    const controller = new AbortController();
    let objectUrl = '';
    void careerApi.profilePhoto(token, tenant, controller.signal).then(({ blob }) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (!controller.signal.aborted) void message.error(t('career.cv.photoError')); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [profile, value, token, tenant, message, t]);
  const preview = value ?? url;
  return <Flex vertical align="center" gap={4} className="cv-portrait">
    <Upload showUploadList={false} accept="image/jpeg,image/png" beforeUpload={(file) => {
      if (!['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
        void message.error(t('career.cv.photoError'));
        return false;
      }
      const reader = new FileReader();
      reader.onload = () => onChange(String(reader.result));
      reader.onerror = () => void message.error(t('career.cv.photoError'));
      reader.readAsDataURL(file);
      return false;
    }}>
      <Button type="dashed" aria-label={t('career.cv.photo')}>
        {preview ? <img src={preview} alt={t('career.cv.photo')} /> : <><CameraOutlined />{t('career.cv.photo')}</>}
      </Button>
    </Upload>
    {preview ? <Button type="link" size="small" onClick={() => onChange('')}>{t('career.cv.remove')}</Button>
      : <Typography.Text type="secondary">{t('career.cv.portraitHint')}</Typography.Text>}
  </Flex>;
}
