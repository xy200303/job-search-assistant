import { App as AntdApp, Alert, Button, Checkbox, Flex, Form, Input, Select, Tabs, Typography } from 'antd';
import { useOutletContext } from 'react-router-dom';
import type { CareerOutlet } from './ChatSidebar';
import ResumeVersions from './ResumeVersions';
import { Portrait, Entries, mergeDraft } from './ResumeFields';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { careerApi, type CareerProfile, type CareerResume } from '@/api/careerApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { CareerError, CareerLoading } from './CareerShared';

interface ProfileFormValues {
  details: CareerProfile['details'];
  education?: string;
  school?: string;
  major?: string;
  graduation_year?: string;
  target_job_types?: string[];
  preferred_cities?: string[];
}

const CITY_OPTIONS = [
  '北京',
  '上海',
  '广州',
  '深圳',
  '杭州',
  '南京',
  '成都',
  '武汉',
  '西安',
  '苏州',
  '天津',
  '重庆',
  '厦门',
  '长沙',
  '郑州',
  '合肥',
  '青岛',
  '济南',
  '宁波',
  '无锡',
].map((city) => ({ value: city, label: city }));

export default function CareerResumePage({ source, onDirty }: { source?: CareerResume; onDirty?: (dirty: boolean) => void }) {
  const { t } = useTranslation();
  const { message, modal } = AntdApp.useApp();
  const { controls } = useOutletContext<CareerOutlet>();
  const [tab, setTab] = useState('edit');
  const [imported, setImported] = useState<CareerResume>();
  const [dirty, setDirty] = useState(false);
  const [photo, setPhoto] = useState<string>();
  const cv = (key: string) => t(`career.cv.${key}`);
  const [form] = Form.useForm<ProfileFormValues>();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const [profile, setProfile] = useState<CareerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const educationOptions = useMemo(
    () => [
      { value: '高中', label: t('career.education.highSchool') },
      { value: '中专', label: t('career.education.secondary') },
      { value: '大专', label: t('career.education.associate') },
      { value: '本科', label: t('career.education.bachelor') },
      { value: '硕士', label: t('career.education.master') },
      { value: '博士', label: t('career.education.doctor') },
      { value: '博士后', label: t('career.education.postdoc') },
      { value: '其他', label: t('career.education.other') },
    ],
    [t],
  );
  const jobTypeOptions = useMemo(
    () => [
      { value: '实习', label: t('career.profile.jobType.internship') },
      { value: '校招', label: t('career.profile.jobType.campus') },
      { value: '社招', label: t('career.profile.jobType.social') },
    ],
    [t],
  );

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void careerApi
      .getProfile(accessToken, tenantId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setProfile(data);
        if (source?.structured.draft) {
          setImported(source);
          setDirty(true);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : t('career.profile.loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, reloadKey, source, t]);

  useEffect(() => {
    onDirty?.(dirty);
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', beforeUnload);
    if (!onDirty) controls.current = { guard: (action) => {
      if (!saving) modal.confirm({ title: t('career.dialogue.discardTitle'), okText: t('career.dialogue.discard'),
        cancelText: t('career.dialogue.keepEditing'), onOk: action });
    } };
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      if (!onDirty) controls.current = null;
    };
  }, [controls, dirty, modal, onDirty, saving, t]);

  function fill(resume: CareerResume) {
    if (!profile || !resume.structured.draft) return void message.warning(cv('noDraft'));
    form.setFieldsValue(mergeDraft({ ...profile, ...form.getFieldsValue(true) }, resume));
    setImported(resume);
    setDirty(true);
    setTab('edit');
    requestAnimationFrame(() => document.getElementById('cv-editor')?.scrollIntoView({ block: 'start' }));
  }

  const handleFinish = async (values: ProfileFormValues) => {
    if (!accessToken || !profile || saving) return;
    setSaving(true);
    try {
      const saved = await careerApi.updateProfile(accessToken, tenantId, {
        revision: profile.revision,
        has_photo: profile.has_photo,
        details: values.details,
        photo: photo === undefined ? undefined : photo.split(',')[1] ?? '',
        education: values.education ?? '',
        school: (values.school ?? '').trim(),
        major: (values.major ?? '').trim(),
        graduation_year: (values.graduation_year ?? '').trim(),
        target_job_types: values.target_job_types ?? [],
        preferred_cities: values.preferred_cities ?? [],
        target_occupation_id: profile?.target_occupation_id ?? '',
      });
      setProfile(saved);
      form.setFieldsValue(saved);
      setPhoto(undefined);
      setDirty(false);
      setImported(undefined);
      void message.success(t('career.profile.saved'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('career.profile.saveError'));
    } finally {
      setSaving(false);
    }
  };

  if (error && !profile) return <CareerError message={error} onRetry={() => setReloadKey((key) => key + 1)} />;
  if (loading || !profile || !accessToken) return <CareerLoading rows={7} />;
  const editor = (
    <section className="career-profile-form career-surface" id="cv-editor">
      <Form<ProfileFormValues> form={form} layout="vertical" requiredMark={false} disabled={saving}
        initialValues={source ? mergeDraft(profile, source) : profile} onValuesChange={() => setDirty(true)}
        scrollToFirstError onFinish={(values) => void handleFinish(values)}>
        {imported && <Alert type="info" showIcon title={t('career.cv.review', { file: imported.file_name })} />}
        <h3>{cv('basic')}</h3>
        <div className="cv-contact">
          <div className="career-profile-fields">
            {(['name', 'city', 'phone', 'email'] as const).map((key) => (
              <Form.Item key={key} name={['details', key]} label={cv(key)}
                rules={key === 'email' ? [{ type: 'email', message: cv('invalidEmail') }] : []}>
                <Input maxLength={key === 'email' ? 254 : 128} />
              </Form.Item>
            ))}
          </div>
          <Portrait token={accessToken} tenant={tenantId} profile={profile} value={photo}
            onChange={(value) => { setPhoto(value); setDirty(true); }} />
        </div>
        <Form.Item name={['details', 'summary']} label={cv('summary')}><Input.TextArea maxLength={4000} autoSize={{ minRows: 2, maxRows: 10 }} /></Form.Item>
        <h3>{cv('education')}</h3>
        <div className="career-profile-fields">
          <Form.Item name="education" label={t('career.profile.education')}>
            <Select
              allowClear
              placeholder={t('career.education.placeholder')}
              options={educationOptions}
            />
          </Form.Item>
          <Form.Item
            name="graduation_year"
            label={t('career.profile.graduationYear')}
            rules={[
              {
                pattern: /^(19|20)\d{2}$/,
                message: t('career.profile.validationYear'),
              },
            ]}
          >
            <Input
              maxLength={4}
              placeholder={t('career.profile.graduationYearPlaceholder')}
              inputMode="numeric"
            />
          </Form.Item>
          <Form.Item name="school" label={t('career.profile.school')}>
            <Input placeholder={t('career.profile.schoolPlaceholder')} maxLength={128} />
          </Form.Item>
          <Form.Item name="major" label={t('career.profile.major')}>
            <Input placeholder={t('career.profile.majorPlaceholder')} maxLength={64} />
          </Form.Item>
        </div>

        <h3>{t('career.profile.formTitle')}</h3>
        <Form.Item name={['details', 'target']} label={cv('target')}><Input maxLength={128} /></Form.Item>
        <Form.Item
          name="target_job_types"
          label={t('career.profile.jobTypes')}
          extra={t('career.profile.jobTypesHint')}
        >
          <Checkbox.Group options={jobTypeOptions} />
        </Form.Item>

        <Form.Item
          name="preferred_cities"
          label={t('career.profile.cities')}
          extra={t('career.profile.citiesHint')}
        >
          <Select
            mode="tags"
            showSearch
            optionFilterProp="label"
            tokenSeparators={[',', '，', '、', ' ']}
            placeholder={t('career.profile.citiesPlaceholder')}
            options={CITY_OPTIONS}
            maxTagCount="responsive"
          />
        </Form.Item>

        <Entries section="work" />
        <Entries section="projects" />
        <Entries section="social" />
        <h3>{cv('more')}</h3>
        {['skills', 'awards'].map((key) => <Form.Item key={key} name={['details', key]} label={cv(key)}>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 10 }} maxLength={4000} />
        </Form.Item>)}
        <Flex className="cv-save" justify="end" align="center" gap={12}>
          {dirty && <Typography.Text type="secondary">{cv('dirty')}</Typography.Text>}
          <Button type="primary" htmlType="submit" disabled={!dirty} loading={saving}>{cv('save')}</Button>
        </Flex>
      </Form>
    </section>
  );
  return <div className="cv-page">
    {!onDirty && <header className="career-page-head"><h1>{t('career.nav.resume')}</h1></header>}
    <Tabs activeKey={tab} onChange={setTab} items={[
      { key: 'edit', label: cv('edit'), children: editor },
      { key: 'files', label: cv('files'), disabled: saving, children: <ResumeVersions onFill={fill} /> },
    ]} />
  </div>;
}
