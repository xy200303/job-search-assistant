import {
  CheckCircleFilled,
  ClockCircleOutlined,
  FileAddOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Tooltip,
} from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  careerApi,
  type CareerLexicon,
  type CareerResume,
  type CareerResumeSummary,
} from '@/api/careerApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { CareerError, CareerLoading } from './CareerShared';
import { ResumeFilePicker } from './ResumeFilePicker';
import { formatCareerDate } from './careerUtils';

const SECTION_ORDER = [
  'education',
  'experience',
  'projects',
  'skills',
  'certifications',
  'summary',
  'header',
  'other',
];

type UploadMode = 'file' | 'text';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function ResumeVersions({ onFill }: { onFill: (source: CareerResume) => void }) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const locale = useAuthStore((s) => s.locale);

  const [resumes, setResumes] = useState<CareerResumeSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<CareerResume | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [uploadMode, setUploadMode] = useState<UploadMode>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  async function extract(resume: CareerResume) {
    if (!accessToken || extracting) return;
    setExtracting(true);
    try {
      const draft = await careerApi.extractDraft(accessToken, tenantId, resume.id);
      const contact = resume.structured.contact;
      draft.details.phone = contact?.phone ?? '';
      draft.details.email = contact?.email ?? '';
      onFill({ ...resume, structured: { ...resume.structured, draft } });
    } catch {
      void message.error(t('career.cv.aiError'));
    } finally { setExtracting(false); }
  }
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [lexicon, setLexicon] = useState<CareerLexicon | null>(null);
  const [lexiconLoading, setLexiconLoading] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [savingSkills, setSavingSkills] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [activating, setActivating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoadingList(true);
    setListError(null);
    void careerApi
      .listResumes(accessToken, tenantId, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setResumes(list);
        setSelectedId((current) => {
          if (current && list.some((item) => item.id === current)) return current;
          return list.find((item) => item.is_current)?.id ?? list[0]?.id ?? '';
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setListError(err instanceof Error ? err.message : t('career.resume.loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingList(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, reloadKey, t]);

  useEffect(() => {
    if (!accessToken || !selectedId) {
      setDetail(null);
      setDetailError(null);
      setLoadingDetail(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoadingDetail(true);
    setDetailError(null);
    void careerApi
      .getResume(accessToken, tenantId, selectedId, controller.signal)
      .then((resume) => {
        if (controller.signal.aborted) return;
        setDetail(resume);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setDetailError(err instanceof Error ? err.message : t('career.resume.loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDetail(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, selectedId, reloadKey, t]);

  const finishUpload = (resume: CareerResume) => {
    setDetail(resume);
    setSelectedId(resume.id);
    setSelectedFile(null);
    setResumeText('');
    setUploadError(null);
    setReloadKey((key) => key + 1);
    void message.success(t('career.resume.uploadSuccess'));
    onFill(resume);
  };

  const handleParseFile = async () => {
    if (!accessToken || !selectedFile) return;
    setUploading(true);
    setUploadError(null);
    try {
      const resume = await careerApi.uploadResumeFile(accessToken, tenantId, selectedFile);
      finishUpload(resume);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : t('career.resume.uploadError'));
    } finally {
      setUploading(false);
    }
  };

  const handleParseText = async () => {
    if (!accessToken || !resumeText.trim()) return;
    setUploading(true);
    setUploadError(null);
    try {
      const resume = await careerApi.uploadResumeText(accessToken, tenantId, resumeText);
      finishUpload(resume);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : t('career.resume.uploadError'));
    } finally {
      setUploading(false);
    }
  };

  const openSkillsEditor = async () => {
    if (!detail) return;
    setSelectedSkills(detail.skills.map((skill) => skill.code));
    setSkillsOpen(true);
    if (lexicon || !accessToken) return;
    setLexiconLoading(true);
    try {
      setLexicon(await careerApi.getLexicon(accessToken, tenantId));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('career.common.errorTitle'));
    } finally {
      setLexiconLoading(false);
    }
  };

  const handleSaveSkills = async () => {
    if (!accessToken || !detail) return;
    setSavingSkills(true);
    try {
      const updated = await careerApi.updateResumeSkills(
        accessToken,
        tenantId,
        detail.id,
        selectedSkills.map((code) => ({ code, confirmed: true })),
      );
      setDetail(updated);
      setSkillsOpen(false);
      setReloadKey((key) => key + 1);
      void message.success(t('career.resume.skillsSaved'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('career.common.errorTitle'));
    } finally {
      setSavingSkills(false);
    }
  };

  const handleConfirmSkills = async () => {
    if (!accessToken || !detail || detail.skills.length === 0) return;
    setConfirming(true);
    try {
      const updated = await careerApi.updateResumeSkills(
        accessToken,
        tenantId,
        detail.id,
        detail.skills.map((skill) => ({ code: skill.code, confirmed: true })),
      );
      setDetail(updated);
      setReloadKey((key) => key + 1);
      void message.success(t('career.resume.confirmSuccess'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('career.common.errorTitle'));
    } finally {
      setConfirming(false);
    }
  };

  const handleActivate = async () => {
    if (!accessToken || !detail || detail.is_current) return;
    setActivating(true);
    try {
      const updated = await careerApi.activateResume(accessToken, tenantId, detail.id);
      setDetail(updated);
      setReloadKey((key) => key + 1);
      void message.success(t('career.resume.activateSuccess'));
    } catch (err: unknown) {
      void message.error(errorMessage(err, t('career.resume.activateErrorTitle')));
    } finally {
      setActivating(false);
    }
  };

  const handleDelete = async () => {
    if (!accessToken || !detail) return;
    setDeleting(true);
    try {
      const result = await careerApi.deleteResume(accessToken, tenantId, detail.id);
      setDetail(null);
      setSelectedId('');
      setResumes([]);
      setReloadKey((key) => key + 1);
      if (result.file_cleanup_failed) {
        void message.warning(
          t('career.resume.deleteFileCleanupWarning', { count: result.file_cleanup_failed }),
        );
      } else {
        void message.success(t('career.resume.deleteSuccess'));
      }
    } catch (err: unknown) {
      void message.error(errorMessage(err, t('career.resume.deleteErrorTitle')));
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = async () => {
    if (!accessToken || !detail) return;
    setExporting(true);
    try {
      const { blob, filename } = await careerApi.exportResume(accessToken, tenantId, detail.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || `resume-v${detail.version_no}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      void message.success(t('career.resume.exportSuccess'));
    } catch (err: unknown) {
      void message.error(errorMessage(err, t('career.resume.exportErrorTitle')));
    } finally {
      setExporting(false);
    }
  };

  const lexiconOptions = (lexicon?.skills ?? []).map((skill) => ({
    value: skill.code,
    label: `${skill.name} · ${skill.category}`,
  }));
  const sections = detail?.structured.sections ?? {};
  const sectionKeys = SECTION_ORDER.filter((key) => Boolean(sections[key]));
  const unconfirmedCount = detail?.skills.filter((skill) => !skill.confirmed).length ?? 0;

  return (
    <div className="career-resume-page">

      {listError && resumes === null ? (
        <CareerError message={listError} onRetry={() => setReloadKey((key) => key + 1)} />
      ) : loadingList && resumes === null ? (
        <CareerLoading rows={7} />
      ) : (
        <div className="career-resume-grid">
          <section className="career-resume-intake career-surface-soft" aria-labelledby="career-resume-intake-title">
            <h2 id="career-resume-intake-title">{t('career.resume.panelTitle')}</h2>
            <Segmented<UploadMode>
              block
              value={uploadMode}
              options={[
                { value: 'file', label: t('career.resume.tabFile') },
                { value: 'text', label: t('career.resume.tabText') },
              ]}
              onChange={(value) => {
                setUploadMode(value);
                setUploadError(null);
              }}
            />

            {uploadMode === 'file' ? (
              <div className="career-resume-upload-form">
                <ResumeFilePicker selected={selectedFile} disabled={uploading} onSelect={(file, error) => {
                  setSelectedFile(file);
                  setUploadError(error);
                }} />
                <Button
                  type="primary"
                  icon={<FileAddOutlined />}
                  loading={uploading}
                  disabled={!selectedFile}
                  onClick={() => void handleParseFile()}
                >
                  {uploading ? t('career.resume.parsing') : t('career.resume.parse')}
                </Button>
              </div>
            ) : (
              <div className="career-resume-upload-form">
                <label className="career-visually-hidden" htmlFor="career-resume-text">
                  {t('career.resume.tabText')}
                </label>
                <textarea
                  id="career-resume-text"
                  className="career-resume-textarea"
                  rows={9}
                  value={resumeText}
                  placeholder={t('career.resume.textPlaceholder')}
                  onChange={(event) => setResumeText(event.target.value)}
                />
                <Button
                  type="primary"
                  icon={<FileAddOutlined />}
                  loading={uploading}
                  disabled={!resumeText.trim()}
                  onClick={() => void handleParseText()}
                >
                  {uploading ? t('career.resume.parsing') : t('career.resume.parseText')}
                </Button>
              </div>
            )}

            {uploadError ? (
              <Alert
                type="error"
                showIcon
                message={t('career.resume.uploadError')}
                description={uploadError}
              />
            ) : null}
          </section>

          <section className="career-resume-detail" aria-label={t('career.resume.currentTitle')}>
            {detailError ? (
              <CareerError message={detailError} onRetry={() => setReloadKey((key) => key + 1)} />
            ) : !selectedId ? (
              <div className="career-empty">
                <h3>{t('career.resume.noResumeTitle')}</h3>
                <p>{t('career.resume.noResumeDesc')}</p>
              </div>
            ) : loadingDetail && !detail ? (
              <CareerLoading rows={7} />
            ) : detail ? (
              <article className="career-resume-sheet career-surface">
                <header className="career-resume-sheet-head">
                  <div>
                    <div className="career-resume-tags">
                      <span className="career-chip is-primary">{t('career.resume.parsedTag')}</span>
                      {detail.is_current ? (
                        <span className="career-chip is-success">{t('career.resume.currentTag')}</span>
                      ) : (
                        <span className="career-chip">{t('career.resume.historyTag')}</span>
                      )}
                    </div>
                    <h2>{detail.file_name}</h2>
                    <p className="career-fine">
                      {t('career.resume.versionLabel', { version: detail.version_no })}
                      {' · '}
                      {t('career.resume.savedAt', {
                        date: formatCareerDate(detail.updated_at, locale),
                      })}
                    </p>
                  </div>
                  <div className="career-resume-head-side">
                    {resumes && resumes.length > 1 ? (
                      <div className="career-resume-version-picker">
                        <label htmlFor="career-resume-version" className="career-fine">
                          {t('career.resume.versionsLabel')}
                        </label>
                        <Select
                          id="career-resume-version"
                          value={selectedId}
                          options={resumes.map((resume) => ({
                            value: resume.id,
                            label: `${t('career.resume.versionLabel', { version: resume.version_no })} · ${formatCareerDate(resume.updated_at, locale)}`,
                          }))}
                          onChange={(value) => setSelectedId(value)}
                        />
                      </div>
                    ) : null}
                    <div className="career-resume-actions">
                      <Button size="small" type="primary" onClick={() => onFill(detail)}>{t('career.cv.fill')}</Button>
                      <Popconfirm title={t('career.cv.ai')} description={t('career.cv.consent')}
                        okText={t('career.cv.allow')} cancelText={t('career.common.cancel')} onConfirm={() => extract(detail)}>
                        <Button size="small" loading={extracting}>{t('career.cv.ai')}</Button>
                      </Popconfirm>
                      <Button size="small" loading={exporting} onClick={() => void handleExport()}>
                        {exporting ? t('career.resume.exporting') : t('career.resume.exportWord')}
                      </Button>
                      {!detail.is_current ? (
                        <Button
                          size="small"
                          type="primary"
                          loading={activating}
                          onClick={() => void handleActivate()}
                        >
                          {t('career.resume.setCurrent')}
                        </Button>
                      ) : null}
                      <Popconfirm
                        title={t('career.resume.deleteConfirmTitle')}
                        description={t('career.resume.deleteConfirmDesc')}
                        okText={t('career.resume.deleteConfirmOk')}
                        cancelText={t('career.common.cancel')}
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void handleDelete()}
                      >
                        <Button size="small" danger loading={deleting}>
                          {t('career.resume.deleteResume')}
                        </Button>
                      </Popconfirm>
                    </div>
                  </div>
                </header>

                {!detail.is_current ? (
                  <Alert type="info" showIcon message={t('career.resume.historyHint')} />
                ) : null}

                {detail.warnings.length > 0 ? (
                  <Alert
                    type="warning"
                    showIcon
                    message={t('career.resume.warningsTitle')}
                    description={
                      <ul className="career-warning-list">
                        {detail.warnings.map((warning) => (
                          <li key={warning}>{warning}</li>
                        ))}
                      </ul>
                    }
                  />
                ) : null}

                <section className="career-resume-block" aria-labelledby="career-resume-skills-title">
                  <div className="career-resume-block-head">
                    <div>
                      <h3 id="career-resume-skills-title">{t('career.resume.skillsTitle')}</h3>
                      <p className="career-fine">{t('career.resume.skillsHint')}</p>
                    </div>
                    {detail.is_current ? (
                      <div className="career-button-row">
                        <Button size="small" onClick={() => void openSkillsEditor()}>
                          {t('career.resume.editSkills')}
                        </Button>
                        {unconfirmedCount > 0 ? (
                          <Button
                            size="small"
                            type="primary"
                            loading={confirming}
                            onClick={() => void handleConfirmSkills()}
                          >
                            {t('career.resume.confirmSkills')}
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {detail.skills.length > 0 ? (
                    <div className="career-chip-row career-skill-chips">
                      {detail.skills.map((skill) => {
                        const chip = (
                          <span
                            className={`career-chip ${skill.confirmed ? 'is-success' : 'is-warning'}`}
                            key={skill.code}
                          >
                            {skill.confirmed ? <CheckCircleFilled aria-hidden="true" /> : <ClockCircleOutlined aria-hidden="true" />}
                            {skill.name}
                            <span className="career-sr-only">
                              {skill.confirmed ? t('career.resume.confirmed') : t('career.resume.unconfirmed')}
                            </span>
                          </span>
                        );
                        return skill.evidence ? (
                          <Tooltip
                            key={skill.code}
                            title={t('career.resume.evidence', { evidence: skill.evidence })}
                          >
                            {chip}
                          </Tooltip>
                        ) : (
                          chip
                        );
                      })}
                    </div>
                  ) : (
                    <p className="career-muted">{t('career.resume.skillsEmpty')}</p>
                  )}
                </section>

                <section className="career-resume-block" aria-labelledby="career-resume-sections-title">
                  <h3 id="career-resume-sections-title">{t('career.resume.sectionsTitle')}</h3>
                  {sectionKeys.length > 0 ? (
                    <div className="career-resume-sections">
                      {sectionKeys.map((key) => (
                        <div className="career-resume-section" key={key}>
                          <h4>{t(`career.resume.sections.${key}`)}</h4>
                          <p>{sections[key]}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="career-muted">{t('career.resume.noSections')}</p>
                  )}
                  {detail.text ? (
                    <details className="career-resume-raw">
                      <summary>{t('career.resume.viewText')}</summary>
                      <pre>{detail.text}</pre>
                    </details>
                  ) : null}
                </section>
              </article>
            ) : null}
          </section>
        </div>
      )}

      <Modal
        open={skillsOpen}
        title={t('career.resume.editSkillsTitle')}
        width={640}
        okText={t('career.common.save')}
        cancelText={t('career.common.cancel')}
        confirmLoading={savingSkills}
        onOk={() => void handleSaveSkills()}
        onCancel={() => setSkillsOpen(false)}
      >
        <p className="career-fine">{t('career.resume.editSkillsHint')}</p>
        <Select
          mode="multiple"
          showSearch
          optionFilterProp="label"
          loading={lexiconLoading}
          value={selectedSkills}
          options={lexiconOptions}
          placeholder={t('career.resume.skillsSelectPlaceholder')}
          onChange={(values) => setSelectedSkills(values)}
          style={{ width: '100%' }}
          aria-label={t('career.resume.editSkillsTitle')}
        />
      </Modal>
    </div>
  );
}
