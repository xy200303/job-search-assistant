import { MpApiError, mpDownloadFile, mpEventStream, mpRequest, mpUploadFile } from './client';
import { t } from '../i18n/index';

export interface MpCareerProfile {
  revision: number;
  details: Record<string, unknown>;
  education: string;
  school: string;
  major: string;
  graduation_year: string;
  target_job_types: string[];
  preferred_cities: string[];
  target_occupation_id: string;
}

export interface MpResumeSkill {
  code: string;
  name: string;
  category: string;
  general: boolean;
  evidence?: string;
  mastery: number;
  confirmed: boolean;
  source: string;
}

export interface MpResumeSummary {
  id: string;
  file_name: string;
  source_kind: string;
  status: string;
  version_no: number;
  is_current: boolean;
  has_file: boolean;
  skill_count: number;
  created_at: string;
  updated_at: string;
}

export interface MpCareerResume extends MpResumeSummary {
  text: string;
  structured: {
    contact?: Record<string, unknown>;
    sections?: Record<string, string>;
  };
  skills: MpResumeSkill[];
  warnings: string[];
}

export interface MpCareerResumeDeleteResult {
  deleted: boolean;
  deleted_versions: number;
  file_cleanup_failed?: number;
}

export interface MpAssessmentQuestion {
  id: string;
  dimension: string;
  text: string;
}

export interface MpAssessmentQuestions {
  instrument_version: string;
  title: string;
  note: string;
  dimensions: Record<string, string>;
  scale: Array<{ value: number; label: string }>;
  questions: MpAssessmentQuestion[];
}

export interface MpAssessmentResult {
  id: string;
  instrument_version: string;
  scores: Record<string, number>;
  holland_code: string;
  dimension_labels: Record<string, string>;
  completed_at: string;
}

export interface MpSkillRequirement {
  code: string;
  name: string;
  category: string;
  rate: number;
  user_mastery?: number;
}

export interface MpJobSkill {
  code: string;
  name: string;
  category: string;
  matched: boolean;
}

export interface MpRecommendedJob {
  job_id: string;
  title: string;
  company: string;
  recruitment_type: string;
  recruitment_types: string[];
  cities: string[];
  education_min: string;
  salary_text: string;
  salary_min?: number;
  salary_max?: number;
  apply_url: string;
  skills: MpJobSkill[];
  score: number;
}

export interface MpOccupationRecommendation {
  occupation_id: string;
  name: string;
  score: number;
  skill_score?: number;
  interest_score?: number;
  preference_score?: number;
  popularity_score?: number;
  posting_count: number;
  job_count: number;
  matched_skills: MpSkillRequirement[];
  missing_skills: MpSkillRequirement[];
  jobs: MpRecommendedJob[];
}

export interface MpCareerRecommendation {
  id: string;
  created_at: string;
  network_version: string;
  score_config_version: string;
  resume_id?: string;
  assessment_id?: string;
  is_stale: boolean;
  mode: 'full' | 'skills_only' | 'interest_only' | 'cold_start';
  weights: Record<string, number>;
  occupations: MpOccupationRecommendation[];
  warnings: string[];
}

export interface MpCoachStrength {
  title: string;
  evidence: string;
}

export interface MpCoachIssue {
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  evidence: string;
  source: 'resume' | 'match' | 'profile';
}

export interface MpCoachSkillGap {
  name: string;
  importance: 'high' | 'medium' | 'low';
  source: string;
}

export interface MpCoachRewriteSuggestion {
  section: string;
  original: string;
  direction: string;
  evidence: string;
}

export interface MpCoachNextAction {
  action: string;
  rationale: string;
}

export interface MpCoachReviewOutput {
  summary: string;
  strengths: MpCoachStrength[];
  issues: MpCoachIssue[];
  skill_gaps: MpCoachSkillGap[];
  rewrite_suggestions: MpCoachRewriteSuggestion[];
  next_actions: MpCoachNextAction[];
  limitations: string[];
}

export interface MpCoachPolishChange {
  type: string;
  description: string;
  evidence: string;
}

export interface MpCoachClaim {
  claim: string;
  reason: string;
}

export interface MpCoachPolishOutput {
  section: string;
  original: string;
  suggested: string;
  changes: MpCoachPolishChange[];
  claims_to_confirm: MpCoachClaim[];
}

export interface MpCoachRun<T> {
  id: string;
  created_at: string;
  resume_id: string;
  resume_version: number;
  task: 'review' | 'polish';
  model_code: string;
  skill_version: string;
  output: T;
}

export type MpCoachReviewRun = MpCoachRun<MpCoachReviewOutput>;
export type MpCoachPolishRun = MpCoachRun<MpCoachPolishOutput>;

function authOpts(token: string, tenantId: string) {
  return { token, tenantId };
}

export interface ChatSummary {
  id: string;
  title: string;
  revision: number;
  updated_at: string;
}

export interface ChatJobSearch {
  duration_ms?: number;
  version: string;
  query: string;
  has_more: boolean;
  results: {
    id: string;
    title: string;
    company: string;
    salary: string;
    cities: string;
    education: string;
    industry: string;
  }[];
}

type RealtimeConfirmPrompt = { ticket_id: string; target_name: string; arguments: Record<string, unknown> };
type RealtimeAskPrompt = { ask_id: string; questions: { id: string; question: string; multi_select?: boolean; options: { label: string; value: string }[] }[] };
export type ChatMode = 'workspace_edit' | 'confirm' | 'readonly';
export type ChatFile = { file_id?: string; path?: string; name: string; ext: string; size_label: string; signed_url: string };
export type ChatStep = { exit_code?: number; code: string; failed: boolean; duration_ms: number };
export type ChatAction = { type: 'confirm'; confirm: RealtimeConfirmPrompt } | { type: 'ask'; ask: RealtimeAskPrompt };

export interface CareerChat extends ChatSummary {
  messages: { role: 'user' | 'assistant'; content: string; job_search?: ChatJobSearch; tool_only?: boolean; steps?: ChatStep[]; files?: ChatFile[] }[];
}

type ChatUpdate = ChatAction | { type: 'step_start' | 'step_result'; step: ChatStep } | { type: 'delta'; text: string } | { type: 'tool_start'; query: string }
  | { type: 'tool_result'; search: ChatJobSearch };
type ChatEvent = ChatUpdate | { type: 'start' } | { type: 'done'; chat: CareerChat }
  | { type: 'error'; err_key: string; params?: Record<string, string | number> };

export const mpCareerApi = {
  network(token: string, tenantId: string) {
    return mpRequest<{
      version: string;
      nodes: { id: string; name: string }[];
      edges: { source: string; target: string; weight: number }[];
    }>('/api/v1/career/network', authOpts(token, tenantId));
  },
  uploadChatFile(token: string, tenant: string, file: string) {
    return mpUploadFile<ChatFile>('/api/v1/career/chats/files', file, token, tenant);
  },
  resolveAction(token: string, tenant: string, id: string, data: Record<string, unknown>) {
    return mpRequest('/api/v1/career/chats/actions/' + encodeURIComponent(id) + '/resolve', { ...authOpts(token, tenant), method: 'POST', data });
  },
  chats(token: string, tenant: string, page = 1) {
    return mpRequest<ChatSummary[]>(`/api/v1/career/chats?page=${page}`, authOpts(token, tenant));
  },
  openChat(token: string, tenant: string, id: string) {
    return mpRequest<CareerChat>(`/api/v1/career/chats/${encodeURIComponent(id)}`, authOpts(token, tenant));
  },
  sendChat(token: string, tenant: string, input: { id?: string; revision: number; text: string; consent: boolean; paths?: string[]; perm_mode?: ChatMode },
    update: (event: ChatUpdate) => void) {
    return new Promise<CareerChat>((resolve, reject) => {
      let saved: CareerChat | undefined;
      mpEventStream<ChatEvent>('/api/v1/career/chats', token, tenant, { ...input, interactive: true }, event => {
        if (event.type === 'error') {
          const message = t(event.err_key, event.params);
          throw new MpApiError(event.err_key, message === event.err_key ? t('career.dialogue.error') : message);
        }
        if (event.type === 'done') saved = event.chat;
        else if (event.type !== 'start') update(event);
      }, () => {
        if (!saved?.id || (input.id && input.id !== saved.id) || saved.messages[saved.messages.length - 1]?.role !== 'assistant') {
          reject(new Error(t('err.network')));
        } else resolve(saved);
      }, reject);
    });
  },
  renameChat(token: string, tenant: string, id: string, title: string) {
    return mpRequest<CareerChat>(`/api/v1/career/chats/${encodeURIComponent(id)}`, {
      ...authOpts(token, tenant), method: 'PUT', data: { title },
    });
  },
  deleteChat(token: string, tenant: string, id: string) {
    return mpRequest<{ id: string }>(`/api/v1/career/chats/${encodeURIComponent(id)}`, {
      ...authOpts(token, tenant), method: 'DELETE',
    });
  },
  getProfile(token: string, tenantId: string) {
    return mpRequest<MpCareerProfile>('/api/v1/career/profile', authOpts(token, tenantId));
  },

  updateProfile(token: string, tenantId: string, input: MpCareerProfile) {
    return mpRequest<MpCareerProfile>('/api/v1/career/profile', {
      ...authOpts(token, tenantId),
      method: 'PUT',
      data: input as unknown as Record<string, unknown>,
    });
  },

  listResumes(token: string, tenantId: string) {
    return mpRequest<MpResumeSummary[]>('/api/v1/career/resumes', authOpts(token, tenantId));
  },

  getResume(token: string, tenantId: string, resumeId: string) {
    return mpRequest<MpCareerResume>(
      `/api/v1/career/resumes/${resumeId}`,
      authOpts(token, tenantId),
    );
  },

  uploadResumeFile(token: string, tenantId: string, filePath: string) {
    return mpUploadFile<MpCareerResume>('/api/v1/career/resumes', filePath, token, tenantId);
  },

  uploadResumeText(token: string, tenantId: string, text: string) {
    return mpRequest<MpCareerResume>('/api/v1/career/resumes', {
      ...authOpts(token, tenantId),
      method: 'POST',
      data: { text },
    });
  },

  updateResumeSkills(
    token: string,
    tenantId: string,
    resumeId: string,
    skills: Array<{ code: string; confirmed?: boolean; mastery?: number }>,
  ) {
    return mpRequest<MpCareerResume>(`/api/v1/career/resumes/${resumeId}/skills`, {
      ...authOpts(token, tenantId),
      method: 'PUT',
      data: { skills },
    });
  },

  activateResume(token: string, tenantId: string, resumeId: string) {
    return mpRequest<MpCareerResume>(
      `/api/v1/career/resumes/${encodeURIComponent(resumeId)}/activate`,
      {
        ...authOpts(token, tenantId),
        method: 'POST',
        data: {},
      },
    );
  },

  deleteResume(token: string, tenantId: string, resumeId: string) {
    return mpRequest<MpCareerResumeDeleteResult>(
      `/api/v1/career/resumes/${encodeURIComponent(resumeId)}`,
      {
        ...authOpts(token, tenantId),
        method: 'DELETE',
      },
    );
  },

  exportResumeDocx(token: string, tenantId: string, resumeId: string) {
    return mpDownloadFile(
      `/api/v1/career/resumes/${encodeURIComponent(resumeId)}/export.docx`,
      token,
      tenantId,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
  },

  getAssessmentQuestions(token: string, tenantId: string) {
    return mpRequest<MpAssessmentQuestions>(
      '/api/v1/career/assessments/questions',
      authOpts(token, tenantId),
    );
  },

  latestAssessment(token: string, tenantId: string) {
    return mpRequest<MpAssessmentResult | null>(
      '/api/v1/career/assessments/latest',
      authOpts(token, tenantId),
    );
  },

  submitAssessment(token: string, tenantId: string, answers: Record<string, number>) {
    return mpRequest<MpAssessmentResult>('/api/v1/career/assessments', {
      ...authOpts(token, tenantId),
      method: 'POST',
      data: { answers },
    });
  },

  latestRecommendation(token: string, tenantId: string) {
    return mpRequest<MpCareerRecommendation | null>(
      '/api/v1/career/recommendations/latest',
      authOpts(token, tenantId),
    );
  },

  createRecommendation(token: string, tenantId: string) {
    return mpRequest<MpCareerRecommendation>('/api/v1/career/recommendations', {
      ...authOpts(token, tenantId),
      method: 'POST',
      data: {},
    });
  },

  reviewResume(token: string, tenantId: string, resumeId: string, consent: boolean) {
    return mpRequest<MpCoachReviewRun>('/api/v1/career/coach/review', {
      ...authOpts(token, tenantId),
      method: 'POST',
      data: { resume_id: resumeId, consent },
    });
  },

  polishResumeSection(
    token: string,
    tenantId: string,
    resumeId: string,
    section: string,
    consent: boolean,
  ) {
    return mpRequest<MpCoachPolishRun>('/api/v1/career/coach/polish', {
      ...authOpts(token, tenantId),
      method: 'POST',
      data: { resume_id: resumeId, section, consent },
    });
  },

  applyCoachRun(token: string, tenantId: string, runId: string) {
    return mpRequest<MpCareerResume>(`/api/v1/career/coach/runs/${runId}/apply`, {
      ...authOpts(token, tenantId),
      method: 'POST',
      data: {},
    });
  },
};
