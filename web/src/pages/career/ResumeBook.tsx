import { ArrowLeftOutlined, FileTextOutlined, PaperClipOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import { Alert, App, Button, Empty, Flex, Form, Input, Modal, Spin, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HubApiError, hubRequest } from '@/api/client';
import './ResumeBook.css';
import ResumePhoto from './ResumePhoto';

export interface ResumeEntry {
  organization: string;
  role: string;
  period: string;
  description: string;
}

export interface ResumeContent {
  name: string;
  target: string;
  city: string;
  phone: string;
  email: string;
  summary: string;
  education: ResumeEntry[];
  experience: ResumeEntry[];
  projects: ResumeEntry[];
  skills: string[];
  awards: string[];
}

export interface ResumeRow {
  id: string;
  title: string;
  revision: number;
  draft: boolean;
  updated_at: string;
  target: string;
  original_name: string;
}

export interface PersonalResume extends ResumeRow {
  photo?: string;
  content: ResumeContent;
  original_file_id: string;
  original_url?: string;
}

type EditorValues = Omit<ResumeContent, 'skills' | 'awards'> & { title: string; skills: string; awards: string };
const sections = [
  ['education', 'school', 'degree'],
  ['experience', 'company', 'job'],
  ['projects', 'project', 'role'],
] as const;
const lines = (value = '') => value.split('\n').map(line => line.trim()).filter(Boolean);
const endpoint = '/api/v1/resumes';

interface Props {
  accessToken: string;
  tenantId: string;
  close: () => void;
}

export default function ResumeBook({ accessToken, tenantId, close }: Props) {
  const { t } = useTranslation();
  const { modal, message } = App.useApp();
  const [rows, setRows] = useState<ResumeRow[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<PersonalResume | 'new' | null>(null);
  const [dirty, setDirty] = useState(false);
  const [photo, setPhoto] = useState<string>();
  const [form] = Form.useForm<EditorValues>();
  const auth = { accessToken, tenantId };
  const current = editing === 'new' ? null : editing;
  const failure = (err: unknown) => err instanceof HubApiError ? err.message : t('resume.failure');

  useEffect(() => {
    const controller = new AbortController();
    hubRequest<ResumeRow[]>(endpoint, { accessToken, tenantId, signal: controller.signal })
      .then(items => {
        if (controller.signal.aborted) return;
        setRows(items);
        setMore(items.length === 20);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof HubApiError ? err.message : t('resume.failure'));
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [accessToken, tenantId, t]);

  async function load(append = false) {
    setBusy(true);
    setError('');
    try {
      const items = await hubRequest<ResumeRow[]>(endpoint + '?offset=' + (append ? rows.length : 0), auth);
      setRows(append ? [...rows, ...items] : items);
      setMore(items.length === 20);
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  async function open(id?: string) {
    setPhoto(undefined);
    setError('');
    setBusy(true);
    try {
      setEditing(id ? await hubRequest<PersonalResume>(endpoint + '/' + id, auth) : 'new');
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  function leave(action: () => void) {
    if (busy && editing) return;
    const proceed = () => {
      setDirty(false);
      setError('');
      action();
    };
    if (!dirty) return proceed();
    modal.confirm({ title: t('resume.discard'), okText: t('resume.leave'), cancelText: t('resume.cancel'), onOk: proceed });
  }

  async function save({ title, skills, awards, ...fields }: EditorValues) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await hubRequest<PersonalResume>(current ? endpoint + '/' + current.id : endpoint, {
        ...auth,
        method: current ? 'PUT' : 'POST',
        body: {
          title: title.trim(), revision: current?.revision ?? 0, original_file_id: current?.original_file_id ?? '', photo,
          content: { ...fields, skills: lines(skills), awards: lines(awards) },
        },
      });
      setDirty(false);
      setEditing(null);
      setRows([]);
      setMore(false);
      void message.success(t('resume.saved'));
      await load();
    } catch (err) {
      setError(failure(err));
      setBusy(false);
    }
  }

  const initial = current && {
    ...current.content, title: current.title,
    skills: current.content.skills.join('\n'), awards: current.content.awards.join('\n'),
  };
  return (
    <Modal open centered width={720} onCancel={() => leave(close)}
      title={t(!editing ? 'resume.home' : current ? 'resume.edit' : 'resume.create')}
      styles={{ body: { maxHeight: '66dvh', overflowY: 'auto' } }}
      footer={<>
        {error && <Alert type="error" showIcon title={error} style={{ marginBlock: 8, textAlign: 'left' }} />}
        {editing ? (
          <Flex justify="space-between" gap={8}>
            <Button disabled={busy} icon={<ArrowLeftOutlined />} onClick={() => leave(() => setEditing(null))}>{t('resume.back')}</Button>
            <Button type="primary" loading={busy} onClick={() => form.submit()}>{t(current?.draft ? 'resume.confirm' : 'resume.save')}</Button>
          </Flex>
        ) : (
          <Flex gap={8} justify="end">
            {error && <Button onClick={() => void load()}>{t('resume.retry')}</Button>}
            <Button type="primary" disabled={busy} icon={<PlusOutlined />} onClick={() => void open()}>{t('resume.create')}</Button>
          </Flex>
        )}
      </>}
    >
      {!editing ? (
        <Spin spinning={busy}>
          <div className="resume-index">
            {!rows.length && !busy && !error && <Empty description={t('resume.empty')} />}
            {rows.map(row => (
              <button className="resume-row" type="button" key={row.id} disabled={busy} onClick={() => void open(row.id)}>
                <FileTextOutlined className="resume-mark" />
                <span className="resume-meta">
                  <strong>{row.title}</strong>
                  <span>{[row.target, row.updated_at].filter(Boolean).join(' · ')}</span>
                  {row.original_name && <span><PaperClipOutlined /> {row.original_name}</span>}
                </span>
                <Tag color={row.draft ? 'gold' : 'default'}>{t(row.draft ? 'resume.draft' : 'resume.confirmed')}</Tag>
                <RightOutlined />
              </button>
            ))}
            {more && <Button type="text" block disabled={busy} onClick={() => void load(true)}>{t('resume.more')}</Button>}
          </div>
        </Spin>
      ) : (
        <Form form={form} layout="vertical" disabled={busy} initialValues={initial ?? {}} preserve={false}
          clearOnDestroy scrollToFirstError onValuesChange={() => setDirty(true)} onFinish={save} className="resume-form">
          {current?.draft && <Alert type="warning" showIcon title={t('resume.review')} />}
          {current?.original_url && (
            <Typography.Link href={current.original_url} target="_blank" rel="noopener noreferrer" ellipsis>
              <PaperClipOutlined /> {t('resume.file')} · {current.original_name}
            </Typography.Link>
          )}
          <ResumePhoto {...auth} photo={photo ?? current?.photo ?? ''} onBusy={setBusy}
            onChange={value => { setPhoto(value); setDirty(true); }} />
          <div className="resume-grid">
            <Form.Item name="title" label={t('resume.title')} rules={[{ required: true, whitespace: true, message: t('resume.required') }]}>
              <Input maxLength={120} />
            </Form.Item>
            {(['target','name','city','phone','email'] as const).map(key => (
              <Form.Item key={key} name={key} label={t('resume.' + key)}><Input /></Form.Item>
            ))}
          </div>
          <Form.Item name="summary" label={t('resume.summary')}><Input.TextArea rows={3} /></Form.Item>
          {sections.map(([key, org, role]) => (
            <Form.List name={key} key={key}>
              {(entries, { add, remove }) => (
                <section>
                  <Flex align="center" justify="space-between">
                    <Typography.Text strong>{t('resume.' + key)}</Typography.Text>
                    <Button type="link" icon={<PlusOutlined />} onClick={() => add({})}>{t('resume.add')}</Button>
                  </Flex>
                  {entries.map(({ key: entryKey, name }) => (
                    <div key={entryKey} className="resume-entry">
                      <div className="resume-grid">
                        <Form.Item name={[name, 'organization']} label={t('resume.' + org)}><Input /></Form.Item>
                        <Form.Item name={[name, 'role']} label={t('resume.' + role)}><Input /></Form.Item>
                      </div>
                      <Form.Item name={[name, 'period']} label={t('resume.period')}><Input /></Form.Item>
                      <Form.Item name={[name, 'description']} label={t('resume.description')}><Input.TextArea rows={3} /></Form.Item>
                      <Button danger type="text" size="small" onClick={() => remove(name)}>{t('resume.remove')}</Button>
                    </div>
                  ))}
                </section>
              )}
            </Form.List>
          ))}
          {['skills','awards'].map(key => (
            <Form.Item key={key} name={key} label={t('resume.' + key)}><Input.TextArea rows={3} placeholder={t('resume.lines')} /></Form.Item>
          ))}
        </Form>
      )}
    </Modal>
  );
}
