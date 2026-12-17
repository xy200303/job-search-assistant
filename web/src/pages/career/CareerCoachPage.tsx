import {
  App as AntdApp,
  Alert,
  Button,
  Checkbox,
  Popconfirm,
  Segmented,
  Select,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  careerApi,
  type CareerCoachChecks,
  type CareerCoachPolishOutput,
  type CareerCoachRuleCheck,
  type CareerCoachPolishRunView,
  type CareerCoachReviewOutput,
  type CareerCoachReviewRunView,
  type CareerRecommendation,
  type CareerResume,
} from '@/api/careerApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { CareerError, CareerLoading } from './CareerShared';

type CoachMode = 'review' | 'polish';

const DEFAULT_COACH_SECTIONS = ['experience', 'projects', 'summary', 'education'];

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function listFromData(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function CoachChecksPanel({
  checks,
  error,
}: {
  checks: CareerCoachChecks | null;
  error: string | null;
}) {
  const { t } = useTranslation();
  if (error) {
    return (
      <Alert
        className="career-coach-alert"
        type="warning"
        showIcon
        message={t('career.coach.checksLoadError')}
        description={error}
      />
    );
  }
  const items = checks?.checks ?? [];
  const renderDetail = (check: CareerCoachRuleCheck) => {
    const data = check.data ?? {};
    const skills = listFromData(data.skills).join(' / ');
    const count = typeof data.count === 'number' ? data.count : 0;
    const occupation = typeof data.occupation === 'string' ? data.occupation : '';
    switch (check.code) {
      case 'missing_target_skills':
        return t('career.coach.checkItems.missing_target_skills.detail', { occupation, skills });
      case 'skills_without_experience':
        return t('career.coach.checkItems.skills_without_experience.detail', { skills });
      case 'duplicate_lines':
        return t('career.coach.checkItems.duplicate_lines.detail', { count });
      case 'unconfirmed_skills':
        return t('career.coach.checkItems.unconfirmed_skills.detail', { count });
      default:
        return t(`career.coach.checkItems.${check.code}.detail`, { defaultValue: check.code });
    }
  };
  return (
    <section className="career-coach-checks career-surface" aria-labelledby="career-coach-checks-title">
      <div className="career-coach-panel-head">
        <div>
          <h2 id="career-coach-checks-title">{t('career.coach.checksTitle')}</h2>
          <p className="career-fine">{t('career.coach.checksHint')}</p>
        </div>
        {checks ? (
          <span className="career-chip">{t('career.coach.checksCount', { count: items.length })}</span>
        ) : null}
      </div>
      {!checks ? (
        <p className="career-fine">{t('career.common.loading')}</p>
      ) : items.length === 0 ? (
        <p className="career-fine">{t('career.coach.checksEmpty')}</p>
      ) : (
        <ul className="career-coach-check-list">
          {items.map((check, index) => (
            <li key={`${check.code}-${index}`} className="career-coach-check">
              <div className="career-coach-check-head">
                <span className={`career-coach-check-severity is-${check.severity}`}>
                  {t(`career.coach.severity.${check.severity}`)}
                </span>
                <strong>
                  {t(`career.coach.checkItems.${check.code}.title`, { defaultValue: check.code })}
                </strong>
              </div>
              <p>{renderDetail(check)}</p>
              {check.evidence ? (
                <p className="career-fine">{t('career.coach.evidence', { evidence: check.evidence })}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReviewResultView({ output }: { output: CareerCoachReviewOutput }) {
  const { t } = useTranslation();
  const strengths = Array.isArray(output.strengths) ? output.strengths : [];
  const issues = Array.isArray(output.issues) ? output.issues : [];
  const skillGaps = Array.isArray(output.skill_gaps) ? output.skill_gaps : [];
  const directions = Array.isArray(output.rewrite_suggestions) ? output.rewrite_suggestions : [];
  const actions = Array.isArray(output.next_actions) ? output.next_actions : [];
  const limitations = Array.isArray(output.limitations) ? output.limitations : [];

  return (
    <div className="career-coach-result">
      <section className="career-coach-summary">
        <h3>{t('career.coach.summary')}</h3>
        <p>{output.summary}</p>
      </section>

      <div className="career-coach-result-grid">
        <section>
          <h3>{t('career.coach.strengths')}</h3>
          {strengths.length > 0 ? (
            <ul className="career-coach-evidence-list">
              {strengths.map((item, index) => (
                <li key={`${item.title}-${index}`}>
                  <strong>{item.title}</strong>
                  <p className="career-fine">{t('career.coach.evidence', { evidence: item.evidence })}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="career-fine">{t('career.coach.noStrengths')}</p>
          )}
        </section>

        <section>
          <h3>{t('career.coach.skillGaps')}</h3>
          {skillGaps.length > 0 ? (
            <div className="career-coach-gap-list">
              {skillGaps.map((gap, index) => (
                <div key={`${gap.name}-${index}`} className="career-coach-gap">
                  <span className="career-chip is-warning">{gap.name}</span>
                  <span className="career-fine">
                    {t(`career.coach.importance.${gap.importance}`)}
                    {gap.source ? ` · ${gap.source}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="career-fine">{t('career.coach.noSkillGaps')}</p>
          )}
        </section>
      </div>

      <section>
        <h3>{t('career.coach.issues')}</h3>
        {issues.length > 0 ? (
          <div className="career-coach-issues">
            {issues.map((issue, index) => (
              <article key={`${issue.title}-${index}`} className={`career-coach-issue is-${issue.severity}`}>
                <div className="career-coach-issue-head">
                  <span className="career-chip is-primary">{t(`career.coach.severity.${issue.severity}`)}</span>
                  <span className="career-fine">{t(`career.coach.sourceLabel.${issue.source}`, { defaultValue: issue.source })}</span>
                </div>
                <strong>{issue.title}</strong>
                <p>{issue.detail}</p>
                <p className="career-fine">{t('career.coach.evidence', { evidence: issue.evidence })}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="career-fine">{t('career.coach.noIssues')}</p>
        )}
      </section>

      <section>
        <h3>{t('career.coach.rewriteDirections')}</h3>
        {directions.length > 0 ? (
          <div className="career-coach-directions">
            {directions.map((item, index) => (
              <div key={`${item.section}-${index}`} className="career-coach-direction">
                <span className="career-chip">
                  {t(`career.resume.sections.${item.section}`, { defaultValue: item.section })}
                </span>
                <p>{item.direction}</p>
                <blockquote>{item.original}</blockquote>
                <p className="career-fine">{t('career.coach.evidence', { evidence: item.evidence })}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="career-fine">{t('career.coach.noRewriteDirections')}</p>
        )}
      </section>

      <section>
        <h3>{t('career.coach.nextActions')}</h3>
        {actions.length > 0 ? (
          <ol className="career-coach-actions">
            {actions.map((item, index) => (
              <li key={`${item.action}-${index}`}>
                <strong>{item.action}</strong>
                <p className="career-fine">{item.rationale}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="career-fine">{t('career.coach.noNextActions')}</p>
        )}
      </section>

      {limitations.length > 0 ? (
        <section className="career-coach-limitations">
          <h3>{t('career.coach.limitations')}</h3>
          <ul>
            {limitations.map((item, index) => (
              <li key={`${item}-${index}`}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export default function CareerCoachPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [resume, setResume] = useState<CareerResume | null>(null);
  const [recommendation, setRecommendation] = useState<CareerRecommendation | null>(null);
  const [checks, setChecks] = useState<CareerCoachChecks | null>(null);
  const [checksError, setChecksError] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [mode, setMode] = useState<CoachMode>('review');

  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewRun, setReviewRun] = useState<CareerCoachReviewRunView | null>(null);

  const [polishSection, setPolishSection] = useState('');
  const [polishLoading, setPolishLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [polishRun, setPolishRun] = useState<CareerCoachPolishRunView | null>(null);

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    void Promise.all([
      careerApi.listResumes(accessToken, tenantId, controller.signal),
      careerApi.latestRecommendation(accessToken, tenantId, controller.signal),
    ])
      .then(async ([resumes, latest]) => {
        if (controller.signal.aborted) return;
        setRecommendation(latest);
        const current = resumes.find((item) => item.is_current) ?? resumes[0] ?? null;
        if (current) {
          const detail = await careerApi.getResume(accessToken, tenantId, current.id, controller.signal);
          if (controller.signal.aborted) return;
          setResume(detail);
        } else {
          setResume(null);
        }
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(errorText(err, t('career.coach.loadErrorTitle')));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, reloadKey, t]);

  const sections = resume?.structured.sections ?? {};
  const sectionEntries = useMemo(
    () => Object.entries(sections).filter(([, text]) => typeof text === 'string' && text.trim().length > 0),
    [sections],
  );
  const sectionOptions = useMemo(
    () =>
      sectionEntries.map(([key]) => ({
        value: key,
        label: t(`career.resume.sections.${key}`, { defaultValue: key }),
      })),
    [sectionEntries, t],
  );

  useEffect(() => {
    if (!resume) return;
    const keys = sectionEntries.map(([key]) => key);
    setPolishSection((current) => {
      if (current && keys.includes(current)) return current;
      return DEFAULT_COACH_SECTIONS.find((key) => keys.includes(key)) ?? keys[0] ?? '';
    });
    setPolishRun(null);
    setPolishError(null);
    setReviewRun(null);
    setReviewError(null);
  }, [resume, sectionEntries]);

  const resumeId = resume?.id;
  useEffect(() => {
    if (!accessToken || !resumeId) {
      setChecks(null);
      setChecksError(null);
      return undefined;
    }
    const controller = new AbortController();
    setChecks(null);
    setChecksError(null);
    void careerApi
      .getCoachChecks(accessToken, tenantId, resumeId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setChecks(result);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setChecksError(errorText(err, t('career.coach.checksLoadError')));
      });
    return () => controller.abort();
  }, [accessToken, tenantId, resumeId, t]);

  const selectedSectionText = sections[polishSection] ?? '';

  const runReview = async () => {
    if (!accessToken || !resume || !consent) return;
    setReviewLoading(true);
    setReviewError(null);
    try {
      const run = await careerApi.reviewResume(accessToken, tenantId, resume.id, true);
      setReviewRun(run);
    } catch (err) {
      setReviewError(errorText(err, t('career.coach.reviewErrorTitle')));
    } finally {
      setReviewLoading(false);
    }
  };

  const runPolish = async () => {
    if (!accessToken || !resume || !consent || !polishSection) return;
    setPolishLoading(true);
    setPolishError(null);
    try {
      const run = await careerApi.polishResumeSection(accessToken, tenantId, resume.id, polishSection, true);
      setPolishRun(run);
    } catch (err) {
      setPolishError(errorText(err, t('career.coach.polishErrorTitle')));
    } finally {
      setPolishLoading(false);
    }
  };

  const applyPolish = async () => {
    if (!accessToken || !resume || !polishRun || applying) return;
    setApplying(true);
    try {
      const newResume = await careerApi.applyCoachRun(accessToken, tenantId, polishRun.id);
      setPolishRun(null);
      setResume(newResume);
      void message.success(t('career.coach.applySuccess'));
    } catch (err) {
      void message.error(errorText(err, t('career.coach.applyErrorTitle')));
    } finally {
      setApplying(false);
    }
  };

  const selectSection = (value: string) => {
    setPolishSection(value);
    setPolishRun(null);
    setPolishError(null);
  };

  return (
    <div className="career-coach-page">
      <header className="career-page-head">
        <h1>{t('career.coach.title')}</h1>
        <p>{t('career.coach.description')}</p>
      </header>

      {loadError && !loaded ? (
        <CareerError message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
      ) : loading && !loaded ? (
        <CareerLoading rows={6} />
      ) : !resume ? (
        <div className="career-empty">
          <h3>{t('career.coach.noResumeTitle')}</h3>
          <p>{t('career.coach.noResumeDesc')}</p>
          <Button type="primary" onClick={() => navigate('/resume')}>
            {t('career.coach.goResume')}
          </Button>
        </div>
      ) : (
        <>
          {!recommendation ? (
            <Alert
              className="career-coach-alert"
              type="info"
              showIcon
              message={t('career.coach.noRecommendation')}
              action={
                <Button size="small" onClick={() => navigate('/recommendations')}>
                  {t('career.coach.goRecommendations')}
                </Button>
              }
            />
          ) : null}

          {recommendation?.is_stale ? (
            <Alert
              className="career-coach-alert"
              type="warning"
              showIcon
              message={t('career.coach.staleRecommendation')}
              action={
                <Button size="small" onClick={() => navigate('/recommendations')}>
                  {t('career.coach.goRecommendations')}
                </Button>
              }
            />
          ) : null}

          <CoachChecksPanel checks={checks} error={checksError} />

          <section className="career-coach-consent career-surface" aria-label={t('career.coach.consentLabel')}>
            <div>
              <span className="career-fine">{t('career.overview.resumeSnapshotTitle')}</span>
              <p className="career-coach-file">{resume.file_name}</p>
              <p className="career-fine">
                {t('career.resume.versionLabel', { version: resume.version_no })}
              </p>
            </div>
            <div className="career-coach-consent-copy">
              <Checkbox checked={consent} onChange={(event) => setConsent(event.target.checked)}>
                {t('career.coach.consentLabel')}
              </Checkbox>
              <p className="career-fine">{t('career.coach.consentHint')}</p>
            </div>
          </section>

          <div className="career-coach-tabs">
            <Segmented<CoachMode>
              value={mode}
              options={[
                { value: 'review', label: t('career.coach.tabs.review') },
                { value: 'polish', label: t('career.coach.tabs.polish') },
              ]}
              onChange={(value) => setMode(value)}
            />
          </div>

          {mode === 'review' ? (
            <section className="career-coach-panel career-surface" aria-labelledby="career-coach-review-title">
              <div className="career-coach-panel-head">
                <div>
                  <h2 id="career-coach-review-title">{t('career.coach.reviewTitle')}</h2>
                  <p className="career-fine">{t('career.coach.modelNote')}</p>
                </div>
                <Button
                  type="primary"
                  loading={reviewLoading}
                  disabled={!consent}
                  onClick={() => void runReview()}
                >
                  {reviewLoading ? t('career.coach.reviewing') : t('career.coach.reviewAction')}
                </Button>
              </div>
              {reviewError ? (
                <Alert
                  className="career-coach-alert"
                  type="error"
                  showIcon
                  message={t('career.coach.reviewErrorTitle')}
                  description={reviewError}
                />
              ) : null}
              {reviewRun ? (
                <>
                  <p className="career-fine">
                    {t('career.coach.runMeta', {
                      model: reviewRun.model_code || t('career.common.unknown'),
                      version: reviewRun.skill_version,
                    })}
                  </p>
                  <ReviewResultView output={reviewRun.output} />
                </>
              ) : null}
            </section>
          ) : (
            <section className="career-coach-panel career-surface" aria-labelledby="career-coach-polish-title">
              <div className="career-coach-panel-head">
                <div>
                  <h2 id="career-coach-polish-title">{t('career.coach.tabs.polish')}</h2>
                  <p className="career-fine">{t('career.coach.polishDraftNote')}</p>
                </div>
                <Button
                  type="primary"
                  loading={polishLoading}
                  disabled={!consent || !polishSection}
                  onClick={() => void runPolish()}
                >
                  {polishLoading ? t('career.coach.polishing') : t('career.coach.polishAction')}
                </Button>
              </div>

              <div className="career-coach-picker">
                <label htmlFor="career-coach-section" className="career-fine">
                  {t('career.coach.polishSection')}
                </label>
                <Select
                  id="career-coach-section"
                  value={polishSection || undefined}
                  options={sectionOptions}
                  placeholder={t('career.coach.polishSectionPlaceholder')}
                  onChange={selectSection}
                  style={{ width: 'min(100%, 360px)' }}
                />
              </div>

              {sectionOptions.length === 0 ? (
                <p className="career-fine">{t('career.coach.polishNoSections')}</p>
              ) : (
                <div className="career-coach-preview">
                  <span className="career-fine">{t('career.coach.polishSectionPreview')}</span>
                  <div className="career-coach-original">{selectedSectionText}</div>
                </div>
              )}

              {polishError ? (
                <Alert
                  className="career-coach-alert"
                  type="error"
                  showIcon
                  message={t('career.coach.polishErrorTitle')}
                  description={polishError}
                />
              ) : null}

              {polishRun ? (
                <PolishResultView
                  run={polishRun}
                  applying={applying}
                  onApply={() => void applyPolish()}
                />
              ) : null}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function PolishResultView({
  run,
  applying,
  onApply,
}: {
  run: CareerCoachPolishRunView;
  applying: boolean;
  onApply: () => void;
}) {
  const { t } = useTranslation();
  const output = run.output as CareerCoachPolishOutput | undefined;
  if (!output) return null;
  const changes = Array.isArray(output.changes) ? output.changes : [];
  const claims = Array.isArray(output.claims_to_confirm) ? output.claims_to_confirm : [];
  return (
    <div className="career-coach-result career-coach-polish-result">
      <div className="career-coach-result-head">
        <p className="career-fine">
          {t('career.coach.runMeta', {
            model: run.model_code || t('career.common.unknown'),
            version: run.skill_version,
          })}
        </p>
        <Popconfirm
          title={t('career.coach.applyConfirmTitle')}
          description={t('career.coach.applyConfirmDesc')}
          okText={t('career.coach.applyConfirmOk')}
          cancelText={t('career.common.cancel')}
          onConfirm={onApply}
          placement="bottomRight"
        >
          <Button type="primary" loading={applying} disabled={applying}>
            {applying ? t('career.coach.applying') : t('career.coach.applyAction')}
          </Button>
        </Popconfirm>
      </div>
      <div className="career-coach-compare">
        <section>
          <h3>{t('career.coach.polishOriginal')}</h3>
          <div className="career-coach-original">{output.original}</div>
        </section>
        <section>
          <h3>{t('career.coach.polishSuggested')}</h3>
          <div className="career-coach-suggested">{output.suggested}</div>
        </section>
      </div>
      <section>
        <h3>{t('career.coach.polishChanges')}</h3>
        <ul className="career-coach-changes">
          {changes.map((change, index) => (
            <li key={`${change.type}-${index}`}>
              <strong>{change.type}</strong>
              <span>{change.description}</span>
              <p className="career-fine">{t('career.coach.evidence', { evidence: change.evidence })}</p>
            </li>
          ))}
        </ul>
      </section>
      {claims.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          message={t('career.coach.polishClaims')}
          description={
            <>
              <p className="career-fine">{t('career.coach.polishClaimsHint')}</p>
              <ul className="career-warning-list">
                {claims.map((claim, index) => (
                  <li key={`${claim.claim}-${index}`}>
                    <strong>{claim.claim}</strong>
                    {claim.reason ? ` — ${claim.reason}` : ''}
                  </li>
                ))}
              </ul>
            </>
          }
        />
      ) : null}
    </div>
  );
}
