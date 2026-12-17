import { hubRequest, hubUploadFile, type PageResult } from '@/api/client';
import type { CareerLexicon } from '@/api/careerApi';

export interface CareerAdminSummary {
  students: number;
  resumes: number;
  assessments: number;
  recommendations: number;
  coach_runs: number;
  network_version: string;
  lexicon_version: string;
  occupation_count: number;
  edge_count: number;
  job_count: number;
  skill_count: number;
}

export interface CareerAdminNetworkVersion {
  version: string;
  active: boolean;
  created_at: string;
  input_file_name: string;
  input_row_count: number;
  lexicon_version: string;
  occupation_count: number;
  edge_count: number;
  postings_count: number;
  skilled_postings_count: number;
  skill_count: number;
  warnings: string[];
  metrics: Record<string, unknown>;
}

export interface CareerAdminNetworkVersions {
  active_version: string;
  versions: CareerAdminNetworkVersion[];
}

export interface CareerAdminImportJob {
  id: string;
  input_file_name: string;
  version: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  error_message: string;
  log_text: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface CareerAdminJobSkill {
  code: string;
  name: string;
  category: string;
  general: boolean;
}

export interface CareerAdminJob {
  job_id: string;
  title: string;
  company: string;
  recruitment_type: string;
  recruitment_types: string[];
  cities: string[];
  education_min: string;
  industry: string;
  salary_text: string;
  salary_min?: number;
  salary_max?: number;
  apply_url: string;
  occupation_id: string;
  skills: CareerAdminJobSkill[];
}

function authOpts(accessToken: string, tenantId: string, signal?: AbortSignal) {
  return { accessToken, tenantId, signal };
}

export const careerAdminApi = {
  getSummary(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerAdminSummary>(
      '/api/v1/admin/career/summary',
      authOpts(accessToken, tenantId, signal),
    );
  },

  getNetworkVersions(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerAdminNetworkVersions>(
      '/api/v1/admin/career/network-versions',
      authOpts(accessToken, tenantId, signal),
    );
  },

  getLexicon(accessToken: string, tenantId: string, signal?: AbortSignal) {
    return hubRequest<CareerLexicon>(
      '/api/v1/admin/career/lexicon',
      authOpts(accessToken, tenantId, signal),
    );
  },

  listImports(
    accessToken: string,
    tenantId: string,
    page = 1,
    pageSize = 20,
    signal?: AbortSignal,
  ) {
    return hubRequest<PageResult<CareerAdminImportJob>>(
      `/api/v1/admin/career/imports?page=${page}&page_size=${pageSize}`,
      authOpts(accessToken, tenantId, signal),
    );
  },

  startImport(
    accessToken: string,
    tenantId: string,
    file: File,
    version: string,
    signal?: AbortSignal,
  ) {
    const form = new FormData();
    form.append('file', file);
    form.append('version', version);
    return hubUploadFile<CareerAdminImportJob>('/api/v1/admin/career/imports', form, {
      accessToken,
      tenantId,
      signal,
    });
  },

  listJobs(
    accessToken: string,
    tenantId: string,
    query: { q?: string; page?: number; page_size?: number; city?: string; recruitment_type?: string; occupation_id?: string; skill?: string },
    signal?: AbortSignal,
  ) {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.city) params.set('city', query.city);
    if (query.recruitment_type) params.set('recruitment_type', query.recruitment_type);
    if (query.occupation_id) params.set('occupation_id', query.occupation_id);
    if (query.skill) params.set('skill', query.skill);
    params.set('page', String(query.page ?? 1));
    params.set('page_size', String(query.page_size ?? 10));
    return hubRequest<PageResult<CareerAdminJob>>(
      `/api/v1/admin/career/jobs?${params.toString()}`,
      authOpts(accessToken, tenantId, signal),
    );
  },

  publishNetworkVersion(
    accessToken: string,
    tenantId: string,
    version: string,
    signal?: AbortSignal,
  ) {
    return hubRequest<CareerAdminNetworkVersions>(
      `/api/v1/admin/career/network-versions/${encodeURIComponent(version)}/publish`,
      {
        ...authOpts(accessToken, tenantId, signal),
        method: 'POST',
      },
    );
  },
};
