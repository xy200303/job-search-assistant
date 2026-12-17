import { DownOutlined, UpOutlined } from '@ant-design/icons';
import { Alert, App as AntdApp, Button } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { careerApi, type CareerOccupationRecommendation, type CareerRecommendation } from '@/api/careerApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { CareerError, CareerLoading, ScoreMeter } from './CareerShared';
import { formatCareerDate } from './careerUtils';

function joinText(values: string[], fallback: string): string {
  return values.length > 0 ? values.join(' / ') : fallback;
}

function OccupationCard({
  occupation,
  rank,
  expanded,
  onToggle,
}: {
  occupation: CareerOccupationRecommendation;
  rank: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const jobsId = `career-rec-jobs-${occupation.occupation_id}`;
  const scores = [
    occupation.skill_score !== undefined
      ? { key: 'skill', label: t('career.recommendations.skillCoverage'), value: occupation.skill_score }
      : null,
    occupation.interest_score !== undefined
      ? { key: 'interest', label: t('career.recommendations.interestMatch'), value: occupation.interest_score }
      : null,
    occupation.preference_score !== undefined
      ? { key: 'preference', label: t('career.recommendations.preferenceFit'), value: occupation.preference_score }
      : null,
    occupation.popularity_score !== undefined
      ? { key: 'popularity', label: t('career.recommendations.popularity'), value: occupation.popularity_score }
      : null,
  ].filter((item): item is { key: string; label: string; value: number } => item !== null);

  return (
    <article className="career-rec-card career-surface">
      <div className="career-rec-head">
        <span className="career-rec-rank" aria-hidden="true">{String(rank).padStart(2, '0')}</span>
        <div className="career-rec-title">
          <h2>{occupation.name}</h2>
          <p className="career-fine">
            {t('career.recommendations.jobsCount', { count: occupation.job_count })}
            {' · '}
            {t('career.recommendations.postingsCount', { count: occupation.posting_count })}
          </p>
        </div>
        <div className="career-rec-score">
          <span className="career-fine">{t('career.overview.featuredMatchLabel')}</span>
          <strong>{Math.round(occupation.score)}</strong>
        </div>
      </div>

      <div className="career-rec-body">
        <div className="career-rec-breakdown" aria-label={t('career.recommendations.mode.full')}>
          {scores.map((score) => (
            <ScoreMeter key={score.key} label={score.label} value={score.value} />
          ))}
        </div>

        <div className="career-rec-evidence">
          <div>
            <span className="career-fine">{t('career.recommendations.matchedSkills')}</span>
            {occupation.matched_skills.length > 0 ? (
              <div className="career-chip-row">
                {occupation.matched_skills.map((skill) => (
                  <span key={skill.code} className="career-chip is-success">
                    {skill.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="career-fine">{t('career.recommendations.noMatchedSkills')}</p>
            )}
          </div>
          <div>
            <span className="career-fine">{t('career.recommendations.missingSkills')}</span>
            {occupation.missing_skills.length > 0 ? (
              <div className="career-chip-row">
                {occupation.missing_skills.map((skill) => (
                  <span key={skill.code} className="career-chip is-warning">
                    {skill.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="career-fine">{t('career.recommendations.noMissingSkills')}</p>
            )}
          </div>
        </div>

        {occupation.job_count === 0 ? (
          <p className="career-rec-hint">{t('career.recommendations.noJobs')}</p>
        ) : (
          <>
            <button
              type="button"
              className="career-rec-toggle"
              aria-expanded={expanded}
              aria-controls={jobsId}
              onClick={onToggle}
            >
              {expanded ? t('career.recommendations.hideJobs') : t('career.recommendations.showJobs')}
              {expanded ? <UpOutlined aria-hidden="true" /> : <DownOutlined aria-hidden="true" />}
            </button>
            <div id={jobsId} className="career-rec-jobs" hidden={!expanded}>
              {occupation.jobs.length > 0 ? (
                <ul className="career-rec-job-list">
                  {occupation.jobs.map((job) => (
                    <li key={job.job_id} className="career-rec-job">
                      <div className="career-rec-job-head">
                        <div>
                          <h3>{job.title}</h3>
                          <p className="career-fine">{job.company || t('career.common.unknown')}</p>
                        </div>
                        <span className="career-chip is-primary">
                          {t('career.recommendations.jobScore', { score: Math.round(job.score) })}
                        </span>
                      </div>
                      <p className="career-rec-job-meta">
                        {joinText(job.recruitment_types, job.recruitment_type || t('career.common.unknown'))}
                        {' · '}
                        {joinText(job.cities, t('career.common.unknown'))}
                        {' · '}
                        {job.education_min || t('career.common.unknown')}
                        {' · '}
                        {job.salary_text || t('career.recommendations.salaryUnknown')}
                      </p>
                      {job.skills.length > 0 ? (
                        <div className="career-chip-row">
                          {job.skills.slice(0, 7).map((skill) => (
                            <span
                              key={skill.code}
                              className={`career-chip${skill.matched ? ' is-success' : ''}`}
                            >
                              {skill.name}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {job.apply_url ? (
                        <a
                          className="career-inline-link career-rec-apply"
                          href={job.apply_url}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          {t('career.recommendations.apply')}
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="career-fine">{t('career.recommendations.noJobs')}</p>
              )}
            </div>
          </>
        )}
      </div>
    </article>
  );
}

export default function CareerRecommendationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const locale = useAuthStore((s) => s.locale);
  const [recommendation, setRecommendation] = useState<CareerRecommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void careerApi
      .latestRecommendation(accessToken, tenantId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setRecommendation(result);
        setExpanded(new Set(result?.occupations[0] ? [result.occupations[0].occupation_id] : []));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : t('career.recommendations.loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, reloadKey, t]);

  const handleGenerate = async () => {
    if (!accessToken) return;
    setGenerating(true);
    setGenerateError(null);
    try {
      const result = await careerApi.createRecommendation(accessToken, tenantId);
      setRecommendation(result);
      setExpanded(new Set(result.occupations[0] ? [result.occupations[0].occupation_id] : []));
      void message.success(t('career.recommendations.generateSuccess'));
    } catch (err: unknown) {
      setGenerateError(err instanceof Error ? err.message : t('career.recommendations.loadError'));
    } finally {
      setGenerating(false);
    }
  };

  const weights = useMemo(() => {
    if (!recommendation) return [];
    return ['skill', 'interest', 'preference', 'popularity']
      .filter((key) => (recommendation.weights[key] ?? 0) > 0)
      .map((key) => ({
        key,
        label: t(`career.recommendations.weight.${key}`),
        value: Math.round((recommendation.weights[key] ?? 0) * 100),
      }));
  }, [recommendation, t]);

  if (loading && !recommendation && !error) return <CareerLoading rows={8} />;
  if (error && !recommendation) {
    return <CareerError message={error} onRetry={() => setReloadKey((key) => key + 1)} />;
  }

  return (
    <div className="career-recommendations-page">
      <header className="career-page-head career-page-head-inline">
        <div>
          <h1>{t('career.recommendations.title')}</h1>
          <p>{t('career.recommendations.description')}</p>
        </div>
        <div className="career-page-actions">
          <Button onClick={() => navigate('/resume')}>
            {t('career.recommendations.tuneProfile')}
          </Button>
          <Button type="primary" loading={generating} onClick={() => void handleGenerate()}>
            {recommendation ? t('career.recommendations.recalculate') : t('career.recommendations.generate')}
          </Button>
        </div>
      </header>

      {generateError ? (
        <Alert
          className="career-rec-alert"
          type="error"
          showIcon
          message={t('career.recommendations.loadError')}
          description={generateError}
        />
      ) : null}

      {!recommendation || recommendation.occupations.length === 0 ? (
        <div className="career-empty">
          <h3>{t('career.recommendations.emptyTitle')}</h3>
          <p>{t('career.recommendations.emptyDesc')}</p>
          <div className="career-button-row">
            <Button type="primary" loading={generating} onClick={() => void handleGenerate()}>
              {t('career.recommendations.generate')}
            </Button>
            <Button onClick={() => navigate('/resume')}>{t('career.nav.resume')}</Button>
          </div>
        </div>
      ) : (
        <>
          <section className="career-rec-toolbar career-surface-soft" aria-label={t('career.recommendations.mode.' + recommendation.mode)}>
            <div className="career-rec-toolbar-main">
              <p className="career-rec-mode">{t(`career.recommendations.mode.${recommendation.mode}`)}</p>
              <p className="career-fine">
                {t('career.recommendations.generatedAt', {
                  date: formatCareerDate(recommendation.created_at, locale),
                })}
                {' · '}
                {t('career.network.version', { version: recommendation.network_version })}
              </p>
            </div>
            {weights.length > 0 ? (
              <div className="career-rec-weights">
                <span className="career-fine">{t('career.recommendations.weightsTitle')}</span>
                <div className="career-chip-row">
                  {weights.map((weight) => (
                    <span key={weight.key} className="career-chip">
                      {weight.label} {weight.value}%
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          {recommendation.is_stale ? (
            <Alert
              className="career-rec-alert"
              type="warning"
              showIcon
              message={t('career.recommendations.staleTitle')}
              description={t('career.recommendations.staleDesc')}
            />
          ) : null}

          {recommendation.warnings.length > 0 ? (
            <Alert
              className="career-rec-alert"
              type="warning"
              showIcon
              message={t('career.recommendations.warningsTitle')}
              description={
                <ul className="career-warning-list">
                  {recommendation.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              }
            />
          ) : null}

          <div className="career-rec-list">
            {recommendation.occupations.map((occupation, index) => (
              <OccupationCard
                key={occupation.occupation_id}
                occupation={occupation}
                rank={index + 1}
                expanded={expanded.has(occupation.occupation_id)}
                onToggle={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (next.has(occupation.occupation_id)) next.delete(occupation.occupation_id);
                    else next.add(occupation.occupation_id);
                    return next;
                  })
                }
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
