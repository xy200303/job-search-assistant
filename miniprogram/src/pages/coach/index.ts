import {
  mpCareerApi,
  type MpCoachPolishRun,
  type MpCoachReviewRun,
} from '../../api/career';
import { t } from '../../i18n/index';
import {
  applyCareerChrome,
  requireMpAuth,
  showMpError,
  showMpSuccess,
} from '../../utils/career';

interface MpCoachCheck {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  url: string;
}

interface MpReviewStrengthView {
  key: string;
  title: string;
  evidence: string;
}

interface MpReviewIssueView {
  key: string;
  severityLabel: string;
  severityClass: string;
  title: string;
  detail: string;
  evidence: string;
  sourceLabel: string;
}

interface MpReviewGapView {
  key: string;
  name: string;
  importanceLabel: string;
  importanceClass: string;
  sourceLabel: string;
}

interface MpReviewDirectionView {
  key: string;
  sectionLabel: string;
  original: string;
  direction: string;
  evidence: string;
}

interface MpReviewActionView {
  key: string;
  action: string;
  rationale: string;
}

interface MpReviewView {
  summary: string;
  strengths: MpReviewStrengthView[];
  issues: MpReviewIssueView[];
  gaps: MpReviewGapView[];
  directions: MpReviewDirectionView[];
  actions: MpReviewActionView[];
  limitations: string[];
}

interface MpPolishChangeView {
  key: string;
  type: string;
  description: string;
  evidence: string;
}

interface MpPolishClaimView {
  key: string;
  claim: string;
  reason: string;
}

interface MpPolishView {
  original: string;
  suggested: string;
  changes: MpPolishChangeView[];
  claims: MpPolishClaimView[];
}

function labels() {
  return {
    title: t('career.mp.coach.title'),
    desc: t('career.mp.coach.desc'),
    checkTitle: t('career.mp.coach.checkTitle'),
    loadError: t('career.mp.coach.loadError'),
    noResume: t('career.mp.coach.noResume'),
    readyCount: t('career.mp.coach.readyCount'),
    topDirection: t('career.mp.coach.topDirection'),
    checkResumeTitle: t('career.mp.coach.checkResumeTitle'),
    checkResumeDone: t('career.mp.coach.checkResumeDone'),
    checkResumeMissing: t('career.mp.coach.checkResumeMissing'),
    checkSkillsTitle: t('career.mp.coach.checkSkillsTitle'),
    checkSkillsDone: t('career.mp.coach.checkSkillsDone'),
    checkSkillsTodo: t('career.mp.coach.checkSkillsTodo'),
    checkAssessmentTitle: t('career.mp.coach.checkAssessmentTitle'),
    checkAssessmentDone: t('career.mp.coach.checkAssessmentDone'),
    checkAssessmentTodo: t('career.mp.coach.checkAssessmentTodo'),
    checkProfileTitle: t('career.mp.coach.checkProfileTitle'),
    checkProfileDone: t('career.mp.coach.checkProfileDone'),
    checkProfileTodo: t('career.mp.coach.checkProfileTodo'),
    gapTitle: t('career.mp.coach.gapTitle'),
    gapDesc: t('career.mp.coach.gapDesc'),
    gapEmpty: t('career.mp.coach.gapEmpty'),
    aiTitle: t('career.mp.coach.aiTitle'),
    aiUnavailable: t('career.mp.coach.aiUnavailable'),
    aiStatus: t('career.mp.coach.aiStatus'),
    consentRequired: t('career.mp.coach.consentRequired'),
    staleRecommendation: t('career.coach.staleRecommendation'),
    consentLabel: t('career.coach.consentLabel'),
    reviewTab: t('career.coach.tabs.review'),
    polishTab: t('career.coach.tabs.polish'),
    reviewAction: t('career.coach.reviewAction'),
    reviewing: t('career.coach.reviewing'),
    polishAction: t('career.coach.polishAction'),
    polishing: t('career.coach.polishing'),
    reviewTitle: t('career.coach.reviewTitle'),
    summary: t('career.coach.summary'),
    strengths: t('career.coach.strengths'),
    issues: t('career.coach.issues'),
    skillGaps: t('career.coach.skillGaps'),
    rewriteDirections: t('career.coach.rewriteDirections'),
    nextActions: t('career.coach.nextActions'),
    limitations: t('career.coach.limitations'),
    noStrengths: t('career.coach.noStrengths'),
    noIssues: t('career.coach.noIssues'),
    noSkillGaps: t('career.coach.noSkillGaps'),
    noRewriteDirections: t('career.coach.noRewriteDirections'),
    noNextActions: t('career.coach.noNextActions'),
    polishSection: t('career.coach.polishSection'),
    polishNoSections: t('career.coach.polishNoSections'),
    polishTitle: t('career.coach.polishTitle'),
    polishOriginal: t('career.coach.polishOriginal'),
    polishSuggested: t('career.coach.polishSuggested'),
    polishChanges: t('career.coach.polishChanges'),
    polishClaims: t('career.coach.polishClaims'),
    polishClaimsHint: t('career.coach.polishClaimsHint'),
    polishDraftNote: t('career.coach.polishDraftNote'),
    applyAction: t('career.coach.applyAction'),
    applying: t('career.coach.applying'),
    applyConfirmTitle: t('career.coach.applyConfirmTitle'),
    applyConfirmDesc: t('career.coach.applyConfirmDesc'),
    applyConfirmOk: t('career.coach.applyConfirmOk'),
    applySuccess: t('career.coach.applySuccess'),
    cancel: t('career.common.cancel'),
    reviewErrorTitle: t('career.coach.reviewErrorTitle'),
    polishErrorTitle: t('career.coach.polishErrorTitle'),
    applyErrorTitle: t('career.coach.applyErrorTitle'),
    modelNote: t('career.coach.modelNote'),
    dataNote: t('career.overview.dataNote'),
    loading: t('career.common.loading'),
    retry: t('career.common.retry'),
  };
}

function safeArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function objectItems<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? (value as T[]).filter((item) => item !== null && typeof item === 'object')
    : [];
}

function safeSeverity(value: string): 'high' | 'medium' | 'low' {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'low';
}

function careerText(path: string, fallback: string): string {
  const value = t(path);
  return value === path ? fallback : value;
}

function sectionLabel(section: string): string {
  return careerText(`career.resume.sections.${section}`, section);
}

function sourceLabel(source: string): string {
  return careerText(`career.coach.sourceLabel.${source}`, source);
}

function reviewView(run: MpCoachReviewRun): MpReviewView {
  const output = run.output;
  return {
    summary: output.summary ?? '',
    strengths: objectItems<typeof output.strengths[number]>(output.strengths).map((item, index) => ({
      key: String(index),
      title: item.title ?? '',
      evidence: item.evidence ? t('career.coach.evidence', { evidence: item.evidence }) : '',
    })),
    issues: objectItems<typeof output.issues[number]>(output.issues).map((item, index) => {
      const severity = safeSeverity(item.severity);
      return {
        key: String(index),
        severityLabel: t(`career.coach.severity.${severity}`),
        severityClass: `is-${severity}`,
        title: item.title ?? '',
        detail: item.detail ?? '',
        evidence: item.evidence ? t('career.coach.evidence', { evidence: item.evidence }) : '',
        sourceLabel: item.source ? sourceLabel(item.source) : '',
      };
    }),
    gaps: objectItems<typeof output.skill_gaps[number]>(output.skill_gaps).map((item, index) => {
      const importance = safeSeverity(item.importance);
      return {
        key: String(index),
        name: item.name ?? '',
        importanceLabel: t(`career.coach.importance.${importance}`),
        importanceClass: `is-${importance}`,
        sourceLabel: item.source ? sourceLabel(item.source) : '',
      };
    }),
    directions: objectItems<typeof output.rewrite_suggestions[number]>(output.rewrite_suggestions).map(
      (item, index) => ({
        key: String(index),
        sectionLabel: sectionLabel(item.section ?? ''),
        original: item.original ?? '',
        direction: item.direction ?? '',
        evidence: item.evidence ? t('career.coach.evidence', { evidence: item.evidence }) : '',
      }),
    ),
    actions: objectItems<typeof output.next_actions[number]>(output.next_actions).map((item, index) => ({
      key: String(index),
      action: item.action ?? '',
      rationale: item.rationale ?? '',
    })),
    limitations: safeArray<string>(output.limitations),
  };
}

function polishView(run: MpCoachPolishRun): MpPolishView {
  const output = run.output;
  return {
    original: output.original ?? '',
    suggested: output.suggested ?? '',
    changes: objectItems<typeof output.changes[number]>(output.changes).map((item, index) => ({
      key: String(index),
      type: item.type ?? '',
      description: item.description ?? '',
      evidence: item.evidence ? t('career.coach.evidence', { evidence: item.evidence }) : '',
    })),
    claims: objectItems<typeof output.claims_to_confirm[number]>(output.claims_to_confirm).map(
      (item, index) => ({
        key: String(index),
        claim: item.claim ?? '',
        reason: item.reason ?? '',
      }),
    ),
  };
}

function orderedSectionKeys(sections: Record<string, string>): string[] {
  const preferred = ['experience', 'projects', 'summary', 'education', 'skills', 'header', 'certifications', 'other'];
  const keys: string[] = [];
  for (const key of preferred) {
    if (sections[key]?.trim()) keys.push(key);
  }
  for (const key of Object.keys(sections)) {
    if (!keys.includes(key) && sections[key]?.trim()) keys.push(key);
  }
  return keys;
}

Page({
  data: {
    labels: labels(),
    loading: true,
    error: false,
    readyText: '',
    topDirection: '',
    checks: [] as MpCoachCheck[],
    gaps: [] as string[],
    resumeMissing: false,
    staleRecommendation: false,
    resumeId: '',
    consent: false,
    aiMode: 'review',
    aiLoading: false,
    aiError: '',
    reviewView: null as MpReviewView | null,
    polishView: null as MpPolishView | null,
    polishRunId: '',
    applying: false,
    sectionKeys: [] as string[],
    sectionLabels: [] as string[],
    sectionTexts: [] as string[],
    sectionIndex: 0,
    sectionKey: '',
    sectionLabel: '',
    sectionText: '',
  },

  onLoad() {
    applyCareerChrome('career.mp.coach.title', false);
    void this.loadCheck();
  },

  async loadCheck() {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, error: false });
    try {
      const [profile, resumes, assessment, recommendation] = await Promise.all([
        mpCareerApi.getProfile(auth.token, auth.tenantId),
        mpCareerApi.listResumes(auth.token, auth.tenantId),
        mpCareerApi.latestAssessment(auth.token, auth.tenantId),
        mpCareerApi.latestRecommendation(auth.token, auth.tenantId),
      ]);
      const current = resumes.find((resume) => resume.is_current) ?? resumes[0] ?? null;
      let unconfirmedCount = 0;
      let skillCount = 0;
      let sections: Record<string, string> = {};
      if (current) {
        const detail = await mpCareerApi.getResume(auth.token, auth.tenantId, current.id);
        unconfirmedCount = detail.skills.filter((skill) => !skill.confirmed).length;
        skillCount = detail.skills.length;
        sections = detail.structured.sections ?? {};
      }
      const sectionKeys = orderedSectionKeys(sections);
      const sectionLabels = sectionKeys.map((key) => sectionLabel(key));
      const sectionTexts = sectionKeys.map((key) => sections[key] ?? '');
      const sectionKey = sectionKeys[0] ?? '';
      const profileReady = Boolean(
        profile.education ||
          profile.graduation_year ||
          profile.target_job_types.length ||
          profile.preferred_cities.length,
      );
      const checks: MpCoachCheck[] = [
        {
          key: 'resume',
          title: t('career.mp.coach.checkResumeTitle'),
          detail: current
            ? t('career.mp.coach.checkResumeDone', { skills: skillCount })
            : t('career.mp.coach.checkResumeMissing'),
          done: Boolean(current),
          url: '/pages/resume/index',
        },
      ];
      if (current) {
        checks.push({
          key: 'skills',
          title: t('career.mp.coach.checkSkillsTitle'),
          detail:
            unconfirmedCount > 0
              ? t('career.mp.coach.checkSkillsTodo', { count: unconfirmedCount })
              : t('career.mp.coach.checkSkillsDone'),
          done: unconfirmedCount === 0,
          url: '/pages/resume/index',
        });
      }
      checks.push(
        {
          key: 'assessment',
          title: t('career.mp.coach.checkAssessmentTitle'),
          detail: assessment
            ? t('career.mp.coach.checkAssessmentDone')
            : t('career.mp.coach.checkAssessmentTodo'),
          done: Boolean(assessment),
          url: '/pages/assessment/index',
        },
        {
          key: 'profile',
          title: t('career.mp.coach.checkProfileTitle'),
          detail: profileReady
            ? t('career.mp.coach.checkProfileDone')
            : t('career.mp.coach.checkProfileTodo'),
          done: profileReady,
          url: '/pages/me/index',
        },
      );
      const staleRecommendation = Boolean(recommendation?.is_stale);
      const top = !staleRecommendation ? recommendation?.occupations[0] ?? null : null;
      const gaps = top ? top.missing_skills.slice(0, 5).map((skill) => skill.name) : [];
      this.setData({
        checks,
        gaps,
        topDirection: top?.name ?? '',
        readyText: t('career.mp.coach.readyCount', {
          done: checks.filter((check) => check.done).length,
          total: checks.length,
        }),
        resumeMissing: !current,
        staleRecommendation,
        resumeId: current?.id ?? '',
        sectionKeys,
        sectionLabels,
        sectionTexts,
        sectionIndex: 0,
        sectionKey,
        sectionLabel: sectionLabels[0] ?? '',
        sectionText: sectionKey ? sections[sectionKey] : '',
      });
    } catch (err) {
      this.setData({ error: true });
      showMpError(err, labels().loadError);
    } finally {
      this.setData({ loading: false });
    }
  },

  onConsentTap() {
    this.setData({ consent: !this.data.consent, aiError: '' });
  },

  onAiModeTap(e: WechatMiniprogram.TouchEvent) {
    const mode = String(e.currentTarget.dataset.mode ?? 'review');
    if (mode !== 'review' && mode !== 'polish') return;
    this.setData({ aiMode: mode, aiError: '' });
  },

  onSectionChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value ?? 0);
    const sectionKey = this.data.sectionKeys[index] ?? '';
    this.setData({
      sectionIndex: Number.isFinite(index) ? index : 0,
      sectionKey,
      sectionLabel: this.data.sectionLabels[index] ?? '',
      sectionText: sectionKey ? this.data.sectionTexts[index] ?? '' : '',
      polishView: null,
      polishRunId: '',
      aiError: '',
    });
  },

  async onAiReview() {
    const auth = requireMpAuth();
    if (!auth) return;
    const currentLabels = labels();
    if (!this.data.consent) {
      wx.showToast({ title: currentLabels.consentRequired, icon: 'none' });
      return;
    }
    if (!this.data.resumeId || this.data.aiLoading) return;
    this.setData({ aiLoading: true, aiError: '', reviewView: null });
    try {
      const run = await mpCareerApi.reviewResume(
        auth.token,
        auth.tenantId,
        this.data.resumeId,
        true,
      );
      this.setData({ reviewView: reviewView(run) });
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : currentLabels.reviewErrorTitle;
      this.setData({ aiError: message });
      showMpError(err, currentLabels.reviewErrorTitle);
    } finally {
      this.setData({ aiLoading: false });
    }
  },

  async onAiPolish() {
    const auth = requireMpAuth();
    if (!auth) return;
    const currentLabels = labels();
    if (!this.data.consent) {
      wx.showToast({ title: currentLabels.consentRequired, icon: 'none' });
      return;
    }
    if (!this.data.resumeId || !this.data.sectionKey || this.data.aiLoading) return;
    this.setData({ aiLoading: true, aiError: '', polishView: null, polishRunId: '' });
    try {
      const run = await mpCareerApi.polishResumeSection(
        auth.token,
        auth.tenantId,
        this.data.resumeId,
        this.data.sectionKey,
        true,
      );
      this.setData({ polishView: polishView(run), polishRunId: run.id });
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : currentLabels.polishErrorTitle;
      this.setData({ aiError: message });
      showMpError(err, currentLabels.polishErrorTitle);
    } finally {
      this.setData({ aiLoading: false });
    }
  },

  onApplyPolish() {
    if (!this.data.polishRunId || this.data.applying) return;
    const currentLabels = labels();
    wx.showModal({
      title: currentLabels.applyConfirmTitle,
      content: currentLabels.applyConfirmDesc,
      confirmText: currentLabels.applyConfirmOk,
      cancelText: currentLabels.cancel,
      success: (result) => {
        if (result.confirm) void this.applyPolish();
      },
    });
  },

  async applyPolish() {
    const auth = requireMpAuth();
    if (!auth || !this.data.polishRunId || this.data.applying) return;
    const currentLabels = labels();
    this.setData({ applying: true, aiError: '' });
    try {
      await mpCareerApi.applyCoachRun(auth.token, auth.tenantId, this.data.polishRunId);
      this.setData({ reviewView: null, polishView: null, polishRunId: '' });
      showMpSuccess(currentLabels.applySuccess);
      await this.loadCheck();
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : currentLabels.applyErrorTitle;
      this.setData({ aiError: message });
      showMpError(err, currentLabels.applyErrorTitle);
    } finally {
      this.setData({ applying: false });
    }
  },

  reload() {
    void this.loadCheck();
  },

  onGo(e: WechatMiniprogram.TouchEvent) {
    const url = String(e.currentTarget.dataset.url ?? '');
    if (url === '/pages/assessment/index' || url === '/pages/recommend/index') wx.navigateTo({ url });
    else if (url) wx.switchTab({ url });
  },
});
