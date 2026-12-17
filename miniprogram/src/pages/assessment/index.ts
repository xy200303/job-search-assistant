import {
  mpCareerApi,
  type MpAssessmentQuestion,
  type MpAssessmentResult,
} from '../../api/career';
import { t } from '../../i18n/index';
import { applyCareerChrome, requireMpAuth, showMpError, showMpSuccess } from '../../utils/career';

const DIMENSION_ORDER = ['R', 'I', 'A', 'S', 'E', 'C'];
const SCALE_VALUES = [1, 2, 3, 4, 5];
type AssessmentMode = 'intro' | 'test' | 'result';

interface MpScaleOption {
  value: number;
  label: string;
}

interface MpResultDimension {
  key: string;
  label: string;
  value: number;
}

interface MpResultView {
  code: string;
  dimensions: MpResultDimension[];
}

function labels() {
  return {
    title: t('career.assessment.title'),
    description: t('career.assessment.description'),
    introTitle: t('career.assessment.introTitle'),
    introBody: t('career.assessment.introBody'),
    start: t('career.assessment.start'),
    retake: t('career.assessment.retake'),
    previous: t('career.assessment.previous'),
    next: t('career.assessment.next'),
    submit: t('career.assessment.submit'),
    submitting: t('career.assessment.submitting'),
    resultTitle: t('career.assessment.resultTitle'),
    codeLabel: t('career.assessment.codeLabel'),
    note: t('career.assessment.note'),
    completedAt: t('career.assessment.completedAt'),
    viewRecommendations: t('career.assessment.viewRecommendations'),
    progressLabel: t('career.assessment.progressLabel'),
    answerAll: t('career.assessment.answerAll'),
    answerFirst: t('career.mp.assessment.answerFirst'),
    chooseOne: t('career.mp.assessment.chooseOne'),
    submitError: t('career.mp.assessment.submitError'),
    loadError: t('career.assessment.loadError'),
    loading: t('career.common.loading'),
    retry: t('career.common.retry'),
  };
}

function scaleOptions(): MpScaleOption[] {
  return SCALE_VALUES.map((value) => ({
    value,
    label: t(`career.assessment.scale.${value}`),
  }));
}

function buildResultView(result: MpAssessmentResult): MpResultView {
  return {
    code: result.holland_code,
    dimensions: DIMENSION_ORDER.map((dimension) => ({
      key: dimension,
      label: t(`career.dimensions.${dimension}`),
      value: Math.round((result.scores[dimension] ?? 0) * 100),
    })),
  };
}

Page({
  data: {
    labels: labels(),
    mode: 'intro' as AssessmentMode,
    loading: true,
    error: false,
    submitting: false,
    questions: [] as MpAssessmentQuestion[],
    totalQuestions: 0,
    scaleOptions: scaleOptions(),
    step: 0,
    answers: {} as Record<string, number>,
    currentQuestionId: '',
    currentQuestionText: '',
    currentNumber: 0,
    currentDimensionLabel: '',
    currentAnswer: 0,
    questionLabel: '',
    progressPercent: 0,
    isLast: false,
    result: null as MpResultView | null,
    resultMeta: '',
  },

  onLoad() {
    applyCareerChrome();
    void this.loadAssessment();
  },

  onShow() {
    applyCareerChrome();
  },

  async loadAssessment() {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, error: false });
    try {
      const [questionSet, latest] = await Promise.all([
        mpCareerApi.getAssessmentQuestions(auth.token, auth.tenantId),
        mpCareerApi.latestAssessment(auth.token, auth.tenantId),
      ]);
      if (!questionSet.questions.length) {
        throw new Error(labels().loadError);
      }
      this.setData({
        questions: questionSet.questions,
        totalQuestions: questionSet.questions.length,
        scaleOptions: questionSet.questions.length ? scaleOptions() : [],
        result: latest ? buildResultView(latest) : null,
        resultMeta: latest
          ? t('career.assessment.completedAt', { date: latest.completed_at.slice(0, 10) })
          : '',
        mode: latest ? 'result' : 'intro',
      });
    } catch (err) {
      this.setData({ error: true });
      showMpError(err, labels().loadError);
    } finally {
      this.setData({ loading: false });
    }
  },

  reload() {
    void this.loadAssessment();
  },

  refreshQuestion(step: number, answers: Record<string, number>) {
    const question = this.data.questions[step];
    if (!question) return;
    const total = this.data.totalQuestions;
    this.setData({
      step,
      answers,
      currentQuestionId: question.id,
      currentQuestionText: question.text,
      currentNumber: step + 1,
      currentDimensionLabel: t(`career.dimensions.${question.dimension}`),
      currentAnswer: answers[question.id] ?? 0,
      questionLabel: t('career.mp.assessment.questionProgress', { current: step + 1, total }),
      progressPercent: Math.round(((step + 1) / total) * 100),
      isLast: step === total - 1,
    });
  },

  startTest() {
    this.setData({ mode: 'test' });
    this.refreshQuestion(0, {});
  },

  onSelect(e: WechatMiniprogram.TouchEvent) {
    const value = Number(e.currentTarget.dataset.value);
    if (!value) return;
    const answers = { ...this.data.answers, [this.data.currentQuestionId]: value };
    this.setData({ answers, currentAnswer: value });
  },

  onNext() {
    if (this.data.currentAnswer <= 0) {
      wx.showToast({ title: this.data.labels.answerFirst, icon: 'none' });
      return;
    }
    if (!this.data.isLast) {
      this.refreshQuestion(this.data.step + 1, this.data.answers);
    }
  },

  onPrevious() {
    if (this.data.step > 0) {
      this.refreshQuestion(this.data.step - 1, this.data.answers);
    }
  },

  async onSubmit() {
    const auth = requireMpAuth();
    if (!auth || this.data.submitting) return;
    if (this.data.currentAnswer <= 0) {
      wx.showToast({ title: this.data.labels.answerFirst, icon: 'none' });
      return;
    }
    const allAnswered = this.data.questions.every((question) => (this.data.answers[question.id] ?? 0) > 0);
    if (!allAnswered) {
      wx.showToast({ title: this.data.labels.answerAll, icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    try {
      const latest = await mpCareerApi.submitAssessment(auth.token, auth.tenantId, this.data.answers);
      this.setData({
        result: buildResultView(latest),
        resultMeta: t('career.assessment.completedAt', {
          date: latest.completed_at.slice(0, 10),
        }),
        mode: 'result',
      });
      showMpSuccess(t('career.assessment.submitSuccess'));
    } catch (err) {
      showMpError(err, labels().submitError);
    } finally {
      this.setData({ submitting: false });
    }
  },

  onRetake() {
    this.startTest();
  },

  onGoRecommend() {
    wx.navigateTo({ url: '/pages/recommend/index' });
  },
});
