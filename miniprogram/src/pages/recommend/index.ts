import {
  mpCareerApi,
  type MpCareerRecommendation,
  type MpOccupationRecommendation,
} from '../../api/career';
import { t } from '../../i18n/index';
import {
  applyCareerChrome,
  formatMpCount,
  requireMpAuth,
  showMpError,
  showMpSuccess,
} from '../../utils/career';

interface MpScorePart {
  key: string;
  label: string;
  value: number;
}

interface MpJobSkillView {
  code: string;
  name: string;
  matched: boolean;
}

interface MpJobView {
  jobId: string;
  title: string;
  company: string;
  meta: string;
  scoreLabel: string;
  applyUrl: string;
  skills: MpJobSkillView[];
}

interface MpOccupationView {
  id: string;
  rank: string;
  name: string;
  score: string;
  jobsLabel: string;
  postingsLabel: string;
  scoreParts: MpScorePart[];
  matched: string[];
  missing: string[];
  expanded: boolean;
  jobs: MpJobView[];
  hasJobs: boolean;
}

interface MpWeightView {
  key: string;
  label: string;
  value: number;
}

function labels() {
  return {
    title: t('career.recommendations.title'),
    description: t('career.recommendations.description'),
    generate: t('career.recommendations.generate'),
    recalculate: t('career.recommendations.recalculate'),
    generating: t('career.recommendations.generating'),
    tuneProfile: t('career.recommendations.tuneProfile'),
    emptyTitle: t('career.recommendations.emptyTitle'),
    emptyDesc: t('career.recommendations.emptyDesc'),
    matchLabel: t('career.overview.featuredMatchLabel'),
    matchedSkills: t('career.recommendations.matchedSkills'),
    missingSkills: t('career.recommendations.missingSkills'),
    noMatchedSkills: t('career.recommendations.noMatchedSkills'),
    noMissingSkills: t('career.recommendations.noMissingSkills'),
    showJobs: t('career.recommendations.showJobs'),
    hideJobs: t('career.recommendations.hideJobs'),
    noJobs: t('career.recommendations.noJobs'),
    weightsTitle: t('career.recommendations.weightsTitle'),
    warningsTitle: t('career.recommendations.warningsTitle'),
    staleTitle: t('career.recommendations.staleTitle'),
    staleDesc: t('career.recommendations.staleDesc'),
    copyLink: t('career.mp.recommend.copyLink'),
    copySuccess: t('career.mp.recommend.copySuccess'),
    loadError: t('career.recommendations.loadError'),
    generateError: t('career.mp.recommend.generateError'),
    generateSuccess: t('career.recommendations.generateSuccess'),
    loading: t('career.common.loading'),
    retry: t('career.common.retry'),
    unknown: t('career.common.unknown'),
    salaryUnknown: t('career.recommendations.salaryUnknown'),
  };
}

function joinText(values: string[], fallback: string): string {
  return values.length ? values.join(' / ') : fallback;
}

function mapOccupation(
  occupation: MpOccupationRecommendation,
  index: number,
  unknown: string,
  salaryUnknown: string,
): MpOccupationView {
  const scoreParts: MpScorePart[] = [];
  if (occupation.skill_score !== undefined) {
    scoreParts.push({ key: 'skill', label: t('career.recommendations.skillCoverage'), value: Math.round(occupation.skill_score) });
  }
  if (occupation.interest_score !== undefined) {
    scoreParts.push({ key: 'interest', label: t('career.recommendations.interestMatch'), value: Math.round(occupation.interest_score) });
  }
  if (occupation.preference_score !== undefined) {
    scoreParts.push({ key: 'preference', label: t('career.recommendations.preferenceFit'), value: Math.round(occupation.preference_score) });
  }
  if (occupation.popularity_score !== undefined) {
    scoreParts.push({ key: 'popularity', label: t('career.recommendations.popularity'), value: Math.round(occupation.popularity_score) });
  }
  const jobs: MpJobView[] = occupation.jobs.map((job) => ({
    jobId: job.job_id,
    title: job.title,
    company: job.company || unknown,
    meta: [
      joinText(job.recruitment_types, job.recruitment_type || unknown),
      joinText(job.cities, unknown),
      job.education_min || unknown,
      job.salary_text || salaryUnknown,
    ].join(' · '),
    scoreLabel: t('career.recommendations.jobScore', { score: Math.round(job.score) }),
    applyUrl: job.apply_url,
    skills: job.skills.slice(0, 7).map((skill) => ({
      code: skill.code,
      name: skill.name,
      matched: skill.matched,
    })),
  }));
  return {
    id: occupation.occupation_id,
    rank: String(index + 1).padStart(2, '0'),
    name: occupation.name,
    score: String(Math.round(occupation.score)),
    jobsLabel: t('career.recommendations.jobsCount', { count: formatMpCount(occupation.job_count) }),
    postingsLabel: t('career.recommendations.postingsCount', { count: formatMpCount(occupation.posting_count) }),
    scoreParts,
    matched: occupation.matched_skills.slice(0, 5).map((skill) => skill.name),
    missing: occupation.missing_skills.slice(0, 5).map((skill) => skill.name),
    expanded: index === 0,
    jobs,
    hasJobs: jobs.length > 0,
  };
}

Page({
  data: {
    labels: labels(),
    loading: true,
    loaded: false,
    error: false,
    generating: false,
    errorMessage: '',
    hasRecommendation: false,
    occupations: [] as MpOccupationView[],
    modeLabel: '',
    generatedLabel: '',
    networkLabel: '',
    weights: [] as MpWeightView[],
    warnings: [] as string[],
    stale: false,
  },

  onShow() {
    applyCareerChrome();
    void this.loadLatest();
  },

  async loadLatest() {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, error: false });
    try {
      const recommendation = await mpCareerApi.latestRecommendation(auth.token, auth.tenantId);
      this.applyRecommendation(recommendation);
      this.setData({ loaded: true });
    } catch (err) {
      this.setData({ error: true, loaded: this.data.occupations.length > 0 });
      if (!this.data.occupations.length) {
        showMpError(err, labels().loadError);
      }
    } finally {
      this.setData({ loading: false });
    }
  },

  applyRecommendation(recommendation: MpCareerRecommendation | null) {
    if (!recommendation) {
      this.setData({
        hasRecommendation: false,
        occupations: [],
        modeLabel: '',
        generatedLabel: '',
        networkLabel: '',
        weights: [],
        warnings: [],
        stale: false,
        errorMessage: '',
      });
      return;
    }
    const currentLabels = labels();
    const weights: MpWeightView[] = (['skill', 'interest', 'preference', 'popularity'] as const)
      .filter((key) => (recommendation.weights[key] ?? 0) > 0)
      .map((key) => ({
        key,
        label: t(`career.recommendations.weight.${key}`),
        value: Math.round((recommendation.weights[key] ?? 0) * 100),
      }));
    this.setData({
      hasRecommendation: true,
      occupations: recommendation.occupations.map((occupation, index) =>
        mapOccupation(occupation, index, currentLabels.unknown, currentLabels.salaryUnknown),
      ),
      modeLabel: t(`career.recommendations.mode.${recommendation.mode}`),
      generatedLabel: t('career.recommendations.generatedAt', {
        date: recommendation.created_at.slice(0, 10),
      }),
      networkLabel: t('career.network.version', { version: recommendation.network_version }),
      weights,
      warnings: recommendation.warnings,
      stale: Boolean(recommendation.is_stale),
      errorMessage: '',
    });
  },

  reload() {
    void this.loadLatest();
  },

  async onGenerate() {
    const auth = requireMpAuth();
    if (!auth || this.data.generating) return;
    this.setData({ generating: true, errorMessage: '' });
    try {
      const recommendation = await mpCareerApi.createRecommendation(auth.token, auth.tenantId);
      this.applyRecommendation(recommendation);
      this.setData({ loaded: true, error: false });
      showMpSuccess(labels().generateSuccess);
    } catch (err) {
      const message = err instanceof Error ? err.message : labels().generateError;
      this.setData({ errorMessage: message });
      showMpError(err, labels().generateError);
    } finally {
      this.setData({ generating: false });
    }
  },

  onGoProfile() {
    wx.switchTab({ url: '/pages/me/index' });
  },

  onToggle(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.index);
    const current = this.data.occupations[index];
    if (!current) return;
    this.setData({ [`occupations[${index}].expanded`]: !current.expanded });
  },

  onCopyLink(e: WechatMiniprogram.TouchEvent) {
    const url = String(e.currentTarget.dataset.url ?? '');
    if (!url) return;
    wx.setClipboardData({
      data: url,
      success: () => {
        wx.showToast({ title: labels().copySuccess, icon: 'success' });
      },
    });
  },
});
