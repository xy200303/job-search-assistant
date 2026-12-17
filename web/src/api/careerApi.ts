import { type RealtimeConfirmPrompt, type RealtimeAskPrompt, HubApiError, hubDownload, hubEventStream, hubRequest, hubUploadFile } from '@/api/client';
import i18n from '@/i18n';

export interface ResumeExperience {
  name: string;
  role: string;
  period: string;
  description: string;
  link: string;
}

export interface ResumeDetails {
  name: string;
  email: string;
  phone: string;
  city: string;
  target: string;
  summary: string;
  skills: string;
  awards: string;
  work?: ResumeExperience[];
  projects?: ResumeExperience[];
  social?: { platform: string; account: string }[];
}

export interface CareerProfile {
  revision: number;
  details: ResumeDetails;
  has_photo: boolean;
  education: string;
  school: string;
  major: string;
  graduation_year: string;
  target_job_types: string[];
  preferred_cities: string[];
  target_occupation_id: string;
}

export interface CareerResumeSkill {
  code: string;
  name: string;
  category: string;
  general: boolean;
  evidence?: string;
  mastery: number;
  confirmed: boolean;
  source: string;
}

export interface CareerResumeSummary {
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

export interface CareerResumeDeleteResult {
  deleted: boolean;
  deleted_versions: number;
  file_cleanup_failed?: number;
}

export interface CareerResume extends CareerResumeSummary {
  text: string;
  structured: {
    draft?: Pick<CareerProfile, 'education' | 'school' | 'major' | 'graduation_year' | 'details'>;
    contact?: {
      phone?: string;
      email?: string;
      education_levels?: string[];
      header_lines?: string[];
    };
    sections?: Record<string, string>;
  };
  skills: CareerResumeSkill[];
  warnings: string[];
}

export interface CareerResumeSkillUpdate {
  code: string;
  mastery?: number;
  confirmed?: boolean;
}

export interface CareerLexiconSkill {
  code: string;
  name: string;
  category: string;
  general: boolean;
}

export interface CareerLexicon {
  version: string;
  skills: CareerLexiconSkill[];
}

export interface CareerAssessmentQuestion {
  id: string;
  dimension: string;
  text: string;
}

export interface CareerAssessmentQuestions {
  instrument_version: string;
  title: string;
  note: string;
  dimensions: Record<string, string>;
  scale: Array<{ value: number; label: string }>;
  questions: CareerAssessmentQuestion[];
}

export interface CareerAssessmentResult {
  id: string;
  instrument_version: string;
  scores: Record<string, number>;
  holland_code: string;
  dimension_labels: Record<string, string>;
  completed_at: string;
}

export interface CareerSkillRequirement {
  code: string;
  name: string;
  category: string;
  rate: number;
  user_mastery?: number;
}

export interface CareerJobSkill {
  code: string;
  name: string;
  category: string;
  matched: boolean;
}

export interface CareerRecommendedJob {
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
  skills: CareerJobSkill[];
  score: number;
}

export interface CareerOccupationRecommendation {
  occupation_id: string;
  name: string;
  score: number;
  skill_score?: number;
  interest_score?: number;
  preference_score?: number;
  popularity_score?: number;
  posting_count: number;
  job_count: number;
  matched_skills: CareerSkillRequirement[];
  missing_skills: CareerSkillRequirement[];
  jobs: CareerRecommendedJob[];
}

export interface CareerRecommendation {
  id: string;
  created_at: string;
  network_version: string;
  score_config_version: string;
  resume_id?: string;
  assessment_id?: string;
  is_stale: boolean;
  mode: 'full' | 'skills_only' | 'interest_only' | 'cold_start';
  weights: Record<string, number>;
  occupations: CareerOccupationRecommendation[];
  warnings: string[];
}

export interface CareerNetworkNode {
  id: string;
  name: string;
  posting_count: number;
  degree: number;
  top_skills: Array<{ code: string; name: string; rate: number }>;
  education?: { label: string; rank: number | null };
  company_type?: { label: string; rank: number | null };
  salary_band_monthly?: { lower: number; upper: number };
}

export interface CareerNetworkEdge {
  source: string;
  target: string;
  weight: number;
  skill_similarity: number;
  category_similarity: number;
}

export interface CareerNetwork {
  version: string;
  nodes: CareerNetworkNode[];
  edges: CareerNetworkEdge[];
}

export interface CareerCoachStrength {
  title: string;
  evidence: string;
}

export interface CareerCoachIssue {
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  evidence: string;
  source: 'resume' | 'match' | 'profile';
}

export interface CareerCoachSkillGap {
  name: string;
  importance: 'high' | 'medium' | 'low';
  source: string;
}

export interface CareerCoachRewriteSuggestion {
  section: string;
  original: string;
  direction: string;
  evidence: string;
}

export interface CareerCoachNextAction {
  action: string;
  rationale: string;
}

export interface CareerCoachReviewOutput {
  summary: string;
  strengths: CareerCoachStrength[];
  issues: CareerCoachIssue[];
  skill_gaps: CareerCoachSkillGap[];
  rewrite_suggestions: CareerCoachRewriteSuggestion[];
  next_actions: CareerCoachNextAction[];
  limitations: string[];
}

export interface CareerCoachPolishChange {
  type: string;
  description: string;
  evidence: string;
}

export interface CareerCoachClaim {
  claim: string;
  reason: string;
}

export interface CareerCoachPolishOutput {
  section: string;
  original: string;
  suggested: string;
  changes: CareerCoachPolishChange[];
  claims_to_confirm: CareerCoachClaim[];
}

export interface CareerCoachRun<T> {
  id: string;
  created_at: string;
  resume_id: string;
  resume_version: number;
  task: 'review' | 'polish';
  model_code: string;
  skill_version: string;
  output: T;
}

export interface CareerCoachRuleCheck {
  code: string;
  severity: 'high' | 'medium' | 'low';
  evidence?: string;
  data?: Record<string, unknown>;
}

export interface CareerCoachChecks {
  resume_id: string;
  resume_version: number;
  checks: CareerCoachRuleCheck[];
}

export type CareerCoachReviewRunView = CareerCoachRun<CareerCoachReviewOutput>;
export type CareerCoachPolishRunView = CareerCoachRun<CareerCoachPolishOutput>;

function authOpts(accessToken: string, tenantId: string, signal?: AbortSignal) {
  return { accessToken, tenantId, signal };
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

export type ChatMode = 'workspace_edit' | 'confirm' | 'readonly';
export type ChatFile = { file_id?: string; path?: string; name: string; ext: string; size_label: string; signed_url: string };
export type ChatStep = { exit_code?: number; code: string; failed: boolean; duration_ms: number };
export type ChatAction = { type: 'confirm'; confirm: RealtimeConfirmPrompt } | { type: 'ask'; ask: RealtimeAskPrompt };

export interface CareerChat extends ChatSummary {
  messages: { role: 'user' | 'assistant'; content: string; job_search?: ChatJobSearch; tool_only?: boolean; steps?: ChatStep[]; files?: ChatFile[] }[];
}

type ChatUpdate = ChatAction | { type: 'step_start' | 'step_result'; step: ChatStep } | { type: 'delta'; text: string }
  | { type: 'tool_start'; tool: 'search_jobs'; query: string }
  | { type: 'tool_result'; tool: 'search_jobs'; search: ChatJobSearch };
type ChatEvent = ChatUpdate | { type: 'start' } | { type: 'done'; chat: CareerChat }
  | { type: 'error'; code: number; err_key: string; params?: Record<string, unknown> };

export const careerApi = {
  uploadChatFile(token: string, tenant: string, file: File) {
    const form = new FormData();
    form.append('file', file);
    return hubUploadFile<ChatFile>('/api/v1/career/chats/files', form, { accessToken: token, tenantId: tenant });
  },
  resolveAction(token: string, tenant: string, id: string, body: Record<string, unknown>) {
    return hubRequest('/api/v1/career/chats/actions/' + encodeURIComponent(id) + '/resolve', { ...authOpts(token, tenant), method: 'POST', body });
  },
  chats(token: string, tenant: string, page = 1) {
    return hubRequest<ChatSummary[]>(`/api/v1/career/chats?page=${page}`, authOpts(token, tenant));
  },
  openChat(token: string, tenant: string, id: string) {
    return hubRequest<CareerChat>(`/api/v1/career/chats/${encodeURIComponent(id)}`, authOpts(token, tenant));
  },
  async sendChat(token: string, tenant: string, input: { id?: string; revision: number; text: string; consent: boolean; paths?: string[]; perm_mode?: ChatMode },
    signal: AbortSignal, update: (event: ChatUpdate) => void): Promise<CareerChat> {
    let saved: CareerChat | undefined;
    await hubEventStream<ChatEvent>('/api/v1/career/chats', {
      accessToken: token, tenantId: tenant, body: { ...input, interactive: true }, signal,
      onFrame(event) {
        if (event.type === 'error') throw new HubApiError(event.code, event.err_key, i18n.t('career.dialogue.error'), event.params);
        if (event.type === 'done') saved = event.chat;
        else if (event.type !== 'start') update(event);
      },
    });
    if (!saved?.id || (input.id && input.id !== saved.id) || saved.messages.at(-1)?.role !== 'assistant') {
      throw new HubApiError(0, 'err.network', 'Network error');
    }
    return saved;
  },
  renameChat(token: string, tenant: string, id: string, title: string) {
    return hubRequest<CareerChat>(`/api/v1/career/chats/${encodeURIComponent(id)}`, {
      ...authOpts(token, tenant), method: 'PUT', body: { title },
    });
  },
  deleteChat(token: string, tenant: string, id: string) {
    return hubRequest<{ id: string }>(`/api/v1/career/chats/${encodeURIComponent(id)}`, {
      ...authOpts(token, tenant), method: 'DELETE',
    });
  },
  async getProfile(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerProfile>('/api/v1/career/profile', authOpts(accessToken, tenantId, signal));
  },

  profilePhoto(accessToken: string, tenantId: string, signal: AbortSignal) {
    return hubDownload('/api/v1/career/profile/photo', { accessToken, tenantId, signal, accept: 'image/jpeg' });
  },

  async updateProfile(
    accessToken: string,
    tenantId: string,
    input: CareerProfile & { photo?: string },
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerProfile>('/api/v1/career/profile', {
      ...authOpts(accessToken, tenantId, signal),
      method: 'PUT',
      body: input,
    });
  },

  async listResumes(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerResumeSummary[]>(
      '/api/v1/career/resumes',
      authOpts(accessToken, tenantId, signal),
    );
  },

  async getResume(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerResume>(
      `/api/v1/career/resumes/${resumeId}`,
      authOpts(accessToken, tenantId, signal),
    );
  },

  extractDraft(token: string, tenant: string, id: string) {
    return hubRequest<NonNullable<CareerResume['structured']['draft']>>(`/api/v1/career/resumes/${encodeURIComponent(id)}/extract`, {
      ...authOpts(token, tenant), method: 'POST', body: { consent: true },
    });
  },

  async uploadResumeFile(
    accessToken: string,
    tenantId: string,
    file: File,
    signal?: AbortSignal,
  ) {
    const form = new FormData();
    form.append('file', file);
    return hubUploadFile<CareerResume>('/api/v1/career/resumes', form, {
      accessToken,
      tenantId,
      signal,
    });
  },

  async uploadResumeText(
    accessToken: string,
    tenantId: string,
    text: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerResume>('/api/v1/career/resumes', {
      ...authOpts(accessToken, tenantId, signal),
      method: 'POST',
      body: { text },
    });
  },

  async updateResumeSkills(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    skills: CareerResumeSkillUpdate[],
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerResume>(
      `/api/v1/career/resumes/${resumeId}/skills`,
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'PUT',
        body: { skills },
      },
    );
  },

  async activateResume(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerResume>(
      `/api/v1/career/resumes/${encodeURIComponent(resumeId)}/activate`,
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'POST',
      },
    );
  },

  async deleteResume(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerResumeDeleteResult>(
      `/api/v1/career/resumes/${encodeURIComponent(resumeId)}`,
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'DELETE',
      },
    );
  },

  async exportResume(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    signal?: AbortSignal,
  ) {
    return hubDownload(
      `/api/v1/career/resumes/${encodeURIComponent(resumeId)}/export.docx`,
      {
        accessToken,
        tenantId,
        signal,
        accept: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    );
  },

  async getLexicon(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerLexicon>(
      '/api/v1/career/lexicon',
      authOpts(accessToken, tenantId, signal),
    );
  },

  async getAssessmentQuestions(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerAssessmentQuestions>(
      '/api/v1/career/assessments/questions',
      authOpts(accessToken, tenantId, signal),
    );
  },

  async latestAssessment(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerAssessmentResult | null>(
      '/api/v1/career/assessments/latest',
      authOpts(accessToken, tenantId, signal),
    );
  },

  async submitAssessment(
    accessToken: string,
    tenantId: string,
    answers: Record<string, number>,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerAssessmentResult>('/api/v1/career/assessments', {
      ...authOpts(accessToken, tenantId, signal),
      method: 'POST',
      body: { answers },
    });
  },

  async latestRecommendation(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerRecommendation | null>(
      '/api/v1/career/recommendations/latest',
      authOpts(accessToken, tenantId, signal),
    );
  },

  async createRecommendation(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerRecommendation>('/api/v1/career/recommendations', {
      ...authOpts(accessToken, tenantId, signal),
      method: 'POST',
      body: {},
    });
  },

  async getNetwork(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerNetwork>(
      '/api/v1/career/network',
      authOpts(accessToken, tenantId, signal),
    );
  },

  async reviewResume(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    consent: boolean,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerCoachRun<CareerCoachReviewOutput>>(
      '/api/v1/career/coach/review',
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'POST',
        body: { resume_id: resumeId, consent },
      },
    );
  },

  async polishResumeSection(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    section: string,
    consent: boolean,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerCoachRun<CareerCoachPolishOutput>>(
      '/api/v1/career/coach/polish',
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'POST',
        body: { resume_id: resumeId, section, consent },
      },
    );
  },

  async applyCoachRun(
    accessToken: string,
    tenantId: string,
    runId: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerResume>(
      `/api/v1/career/coach/runs/${runId}/apply`,
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'POST',
      },
    );
  },

  async getCoachChecks(
    accessToken: string,
    tenantId: string,
    resumeId: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerCoachChecks>(
      `/api/v1/career/coach/checks?resume_id=${encodeURIComponent(resumeId)}`,
      authOpts(accessToken, tenantId, signal),
    );
  },
};
