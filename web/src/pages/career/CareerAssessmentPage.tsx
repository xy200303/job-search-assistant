import { App as AntdApp, Button } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  careerApi,
  type CareerAssessmentQuestions,
  type CareerAssessmentResult,
} from '@/api/careerApi';
import { EChart } from '@/components/charts/EChart';
import { useAuthStore } from '@/stores/useAuthStore';
import type { ChartCssPalette } from '@/theme/antdTheme';
import { CareerError, CareerLoading } from './CareerShared';
import { formatCareerDate, withAlpha } from './careerUtils';

const DIMENSION_ORDER = ['R', 'I', 'A', 'S', 'E', 'C'];
const SCALE_VALUES = [1, 2, 3, 4, 5];
type AssessmentMode = 'intro' | 'test' | 'result';

export default function CareerAssessmentPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const locale = useAuthStore((s) => s.locale);
  const [questions, setQuestions] = useState<CareerAssessmentQuestions | null>(null);
  const [result, setResult] = useState<CareerAssessmentResult | null>(null);
  const [mode, setMode] = useState<AssessmentMode>('intro');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void Promise.all([
      careerApi.getAssessmentQuestions(accessToken, tenantId, controller.signal),
      careerApi.latestAssessment(accessToken, tenantId, controller.signal),
    ])
      .then(([questionSet, latest]) => {
        if (controller.signal.aborted) return;
        setQuestions(questionSet);
        setResult(latest);
        setMode(latest ? 'result' : 'intro');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : t('career.assessment.loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, reloadKey, t]);

  const dimensionOrder = useMemo(() => {
    if (!questions) return DIMENSION_ORDER;
    const found = Array.from(new Set(questions.questions.map((question) => question.dimension)));
    return [...DIMENSION_ORDER.filter((dimension) => found.includes(dimension)), ...found.filter((dimension) => !DIMENSION_ORDER.includes(dimension))];
  }, [questions]);

  const resultOptionBuilder = useMemo(
    () =>
      (palette: ChartCssPalette): EChartsOption => {
        if (!result) return {};
        const dimensions = DIMENSION_ORDER.filter((dimension) => dimension in result.scores);
        const values = dimensions.map((dimension) => Math.round((result.scores[dimension] ?? 0) * 100));
        const option = {
          animationDuration: 450,
          tooltip: { trigger: 'item' },
          radar: {
            center: ['50%', '53%'],
            radius: '64%',
            splitNumber: 4,
            indicator: dimensions.map((dimension) => ({
              name: t(`career.dimensions.${dimension}`),
              max: 100,
            })),
            axisName: { color: palette.textSecondary, fontSize: 12 },
            splitLine: { lineStyle: { color: palette.border } },
            splitArea: { show: false },
            axisLine: { lineStyle: { color: palette.border } },
          },
          series: [
            {
              type: 'radar',
              data: [
                {
                  name: result.holland_code,
                  value: values,
                  symbol: 'circle',
                  symbolSize: 6,
                  lineStyle: { color: palette.primary, width: 2 },
                  itemStyle: { color: palette.primary },
                  areaStyle: { color: withAlpha(palette.primary, 0.2) },
                },
              ],
            },
          ],
        };
        return option as unknown as EChartsOption;
      },
    [result, t],
  );

  if (error && !questions) {
    return (
      <div className="career-assessment-page">
        <header className="career-page-head">
          <h1>{t('career.assessment.title')}</h1>
          <p>{t('career.assessment.description')}</p>
        </header>
        <CareerError message={error} onRetry={() => setReloadKey((key) => key + 1)} />
      </div>
    );
  }

  if (loading && !questions) {
    return (
      <div className="career-assessment-page">
        <header className="career-page-head">
          <h1>{t('career.assessment.title')}</h1>
          <p>{t('career.assessment.description')}</p>
        </header>
        <CareerLoading rows={8} />
      </div>
    );
  }

  if (!questions) return null;

  const currentDimension = dimensionOrder[step];
  const currentLabel = t(`career.dimensions.${currentDimension}`);
  const stepQuestions = questions.questions.filter((question) => question.dimension === currentDimension);
  const stepComplete = stepQuestions.every((question) => (answers[question.id] ?? 0) >= 1);
  const allAnswered = questions.questions.every((question) => (answers[question.id] ?? 0) >= 1);
  const questionNumber = new Map(questions.questions.map((question, index) => [question.id, index + 1]));

  const startTest = () => {
    setAnswers({});
    setStep(0);
    setMode('test');
  };

  const submitAssessment = async () => {
    if (!accessToken || !allAnswered) {
      void message.warning(t('career.assessment.answerAll'));
      return;
    }
    setSubmitting(true);
    try {
      const submitted = await careerApi.submitAssessment(accessToken, tenantId, answers);
      setResult(submitted);
      setMode('result');
      void message.success(t('career.assessment.submitSuccess'));
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('career.assessment.loadError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="career-assessment-page">
      <header className="career-page-head">
        <h1>{t('career.assessment.title')}</h1>
        <p>{t('career.assessment.description')}</p>
      </header>

      {mode === 'intro' ? (
        <section className="career-assessment-intro career-surface-soft" aria-labelledby="career-assessment-intro-title">
          <h2 id="career-assessment-intro-title">{t('career.assessment.introTitle')}</h2>
          <p>{t('career.assessment.introBody')}</p>
          <Button type="primary" size="large" onClick={startTest}>
            {t('career.assessment.start')}
          </Button>
        </section>
      ) : null}

      {mode === 'test' ? (
        <section className="career-assessment-test career-surface" aria-labelledby="career-assessment-dimension-title">
          <div className="career-assessment-progress">
            <div className="career-assessment-step-row">
              <span className="career-eyeline">{t('career.assessment.progressLabel')}</span>
              <span className="career-fine">
                {t('career.assessment.step', { current: step + 1, total: dimensionOrder.length })}
              </span>
            </div>
            <div className="career-assessment-step-track" aria-hidden="true">
              <span style={{ width: `${((step + 1) / dimensionOrder.length) * 100}%` }} />
            </div>
          </div>

          <div className="career-assessment-test-head">
            <h2 id="career-assessment-dimension-title">{currentLabel}</h2>
            <p className="career-fine">
              {t('career.assessment.dimensionProgress', {
                done: Object.keys(answers).length,
                total: questions.questions.length,
              })}
            </p>
          </div>

          <div className="career-assessment-questions">
            {stepQuestions.map((question) => (
              <fieldset className="career-assessment-question" key={question.id}>
                <legend>
                  <span className="career-assessment-question-number" aria-hidden="true">
                    {String(questionNumber.get(question.id) ?? 0).padStart(2, '0')}
                  </span>
                  <span>{question.text}</span>
                </legend>
                <div className="career-scale">
                  {SCALE_VALUES.map((value) => (
                    <label
                      key={value}
                      className={`career-scale-option${answers[question.id] === value ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name={question.id}
                        value={value}
                        checked={answers[question.id] === value}
                        onChange={() => setAnswers((current) => ({ ...current, [question.id]: value }))}
                      />
                      <span className="career-scale-number" aria-hidden="true">{value}</span>
                      <span className="career-scale-label">{t(`career.assessment.scale.${value}`)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="career-assessment-actions">
            <Button disabled={step === 0} onClick={() => setStep((current) => Math.max(0, current - 1))}>
              {t('career.assessment.previous')}
            </Button>
            <div className="career-assessment-action-main">
              {!stepComplete ? (
                <span className="career-fine" role="status">{t('career.assessment.answerAll')}</span>
              ) : null}
              {step < dimensionOrder.length - 1 ? (
                <Button
                  type="primary"
                  disabled={!stepComplete}
                  onClick={() => setStep((current) => Math.min(dimensionOrder.length - 1, current + 1))}
                >
                  {t('career.assessment.next')}
                </Button>
              ) : (
                <Button
                  type="primary"
                  loading={submitting}
                  disabled={!allAnswered}
                  onClick={() => void submitAssessment()}
                >
                  {submitting ? t('career.assessment.submitting') : t('career.assessment.submit')}
                </Button>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {mode === 'result' && result ? (
        <section className="career-assessment-result career-surface" aria-labelledby="career-assessment-result-title">
          <div className="career-result-copy">
            <h2 id="career-assessment-result-title">{t('career.assessment.resultTitle')}</h2>
            <div className="career-result-code">
              <span className="career-fine">{t('career.assessment.codeLabel')}</span>
              <strong>{result.holland_code}</strong>
            </div>
            <div className="career-result-dimensions">
              {DIMENSION_ORDER.map((dimension) => (
                <div key={dimension} className="career-result-dimension">
                  <span>{t(`career.dimensions.${dimension}`)}</span>
                  <strong>{Math.round((result.scores[dimension] ?? 0) * 100)}</strong>
                </div>
              ))}
            </div>
            <p className="career-fine">
              {t('career.assessment.completedAt', {
                date: formatCareerDate(result.completed_at, locale),
              })}
            </p>
            <div className="career-button-row">
              <Button type="primary" onClick={() => navigate('/recommendations')}>
                {t('career.assessment.viewRecommendations')}
              </Button>
              <Button onClick={startTest}>{t('career.assessment.retake')}</Button>
            </div>
            <p className="career-fine">{t('career.assessment.note')}</p>
          </div>
          <div className="career-result-chart">
            <EChart buildOption={resultOptionBuilder} height={320} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
