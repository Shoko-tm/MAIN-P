import type {
  AcknowledgeSecurityResponse,
  AdminLoginEventsResponse,
  AdminResetLinkResponse,
  AdminSecurityUsersResponse,
  AdminTaskPayload,
  AttemptDraftPayload,
  AttemptDraftSaveResponse,
  AttemptHistoryResponse,
  AttemptResult,
  AttemptSessionResponse,
  AttemptStartResponse,
  AuthProvidersResponse,
  AuthResponse,
  CreateVariantRequest,
  CreateVariantResponse,
  ForgotPasswordResponse,
  GeneratePreviewRequest,
  GeneratePreviewResponse,
  PaginatedTasksResponse,
  SecuritySummaryResponse,
  StudentStatsResponse,
  SubjectSlug,
  SubjectSpec,
  SubmitPart1Response,
  SwapTaskRequest,
  TaskBankItem,
  TaskCheckResponse,
  TaskModerationStatus,
  TopicNode,
  User,
  VariantDetail,
} from '../types/api';

export const ACCESS_TOKEN_KEY = 'ege_access_token';

export class ApiError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(ACCESS_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getStoredToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers,
  });

  if (!response.ok) {
    let detail = `Ошибка запроса (${response.status})`;
    try {
      const errJson = (await response.json()) as { detail?: unknown };
      if (typeof errJson.detail === 'string') {
        detail = errJson.detail;
      } else if (Array.isArray(errJson.detail)) {
        detail = errJson.detail
          .map((item) =>
            typeof item === 'object' && item !== null && 'msg' in item
              ? String((item as { msg: unknown }).msg)
              : String(item),
          )
          .join('; ');
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(detail, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).length > 0) {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export interface TasksQueryParams {
  subject: SubjectSlug;
  kim_numbers?: number[];
  topic_id?: number | null;
  difficulty?: string[];
  solve_status?: string;
  q?: string;
  page?: number;
  page_size?: number;
}

export const api = {
  getSubjects: () => requestJson<SubjectSpec[]>('/api/v1/subjects'),

  getTopics: (slug: SubjectSlug) => requestJson<TopicNode[]>(`/api/v1/subjects/${slug}/topics`),

  register: (payload: { email: string; username: string; password: string }) =>
    requestJson<AuthResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { login: string; password: string }) =>
    requestJson<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
    }),

  getMe: () => requestJson<User>('/api/v1/auth/me'),

  getTasks: (params: TasksQueryParams, signal?: AbortSignal) => {
    const query = buildQuery({
      subject: params.subject,
      kim_numbers: params.kim_numbers && params.kim_numbers.length > 0 ? params.kim_numbers.join(',') : undefined,
      topic_id: params.topic_id ?? undefined,
      difficulty: params.difficulty && params.difficulty.length > 0 ? params.difficulty.join(',') : undefined,
      solve_status: params.solve_status && params.solve_status !== 'all' ? params.solve_status : undefined,
      q: params.q?.trim() || undefined,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestJson<PaginatedTasksResponse>(`/api/v1/tasks${query}`, { signal });
  },

  checkTask: (taskId: number, answer: string) =>
    requestJson<TaskCheckResponse>(`/api/v1/tasks/${taskId}/check`, {
      method: 'POST',
      body: JSON.stringify({ answer }),
    }),

  generatePreview: (payload: GeneratePreviewRequest) =>
    requestJson<GeneratePreviewResponse>('/api/v1/variants/generate-preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  swapTask: (payload: SwapTaskRequest) =>
    requestJson<TaskBankItem>('/api/v1/variants/swap-task', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createVariant: (payload: CreateVariantRequest) =>
    requestJson<CreateVariantResponse>('/api/v1/variants', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getVariant: (shareCode: string) =>
    requestJson<VariantDetail>(`/api/v1/variants/${encodeURIComponent(shareCode)}`),

  startAttempt: (shareCode: string, guestName?: string) =>
    requestJson<AttemptStartResponse>(`/api/v1/variants/${encodeURIComponent(shareCode)}/attempts`, {
      method: 'POST',
      body: JSON.stringify(guestName && guestName.trim() ? { guest_name: guestName.trim() } : {}),
    }),

  submitPart1: (attemptId: number, answers: Record<string, string>, attemptToken?: string) =>
    requestJson<SubmitPart1Response>(`/api/v1/attempts/${attemptId}/submit-part1`, {
      method: 'POST',
      headers: attemptToken ? { 'X-Attempt-Token': attemptToken } : undefined,
      body: JSON.stringify({ answers }),
    }),

  finalizeAttempt: (attemptId: number, selfScores: Record<string, number>, attemptToken?: string) =>
    requestJson<AttemptResult>(`/api/v1/attempts/${attemptId}/finalize`, {
      method: 'POST',
      headers: attemptToken ? { 'X-Attempt-Token': attemptToken } : undefined,
      body: JSON.stringify({ self_scores: selfScores }),
    }),

  getAttempt: (attemptId: number, attemptToken?: string) =>
    requestJson<AttemptResult>(`/api/v1/attempts/${attemptId}`, {
      headers: attemptToken ? { 'X-Attempt-Token': attemptToken } : undefined,
    }),

  saveAttemptDraft: (attemptId: number, payload: AttemptDraftPayload, attemptToken?: string) =>
    requestJson<AttemptDraftSaveResponse>(`/api/v1/attempts/${attemptId}/draft`, {
      method: 'POST',
      headers: attemptToken ? { 'X-Attempt-Token': attemptToken } : undefined,
      body: JSON.stringify(payload),
    }),

  getAttemptSession: (attemptId: number, attemptToken?: string) =>
    requestJson<AttemptSessionResponse>(`/api/v1/attempts/${attemptId}/session`, {
      headers: attemptToken ? { 'X-Attempt-Token': attemptToken } : undefined,
    }),

  getAttemptHistory: (params: {
    subject?: SubjectSlug;
    status?: 'all' | 'completed' | 'unfinished';
    page?: number;
    page_size?: number;
  }) => {
    const query = buildQuery({
      subject: params.subject,
      status: params.status ?? 'all',
      page: params.page ?? 1,
      page_size: params.page_size ?? 10,
    });
    return requestJson<AttemptHistoryResponse>(`/api/v1/attempts/me${query}`);
  },

  getMyStats: (subject: SubjectSlug) =>
    requestJson<StudentStatsResponse>(`/api/v1/stats/me${buildQuery({ subject })}`),

  getAdminTasks: (params: {
    subject?: SubjectSlug | '';
    status?: TaskModerationStatus | '';
    kim_number?: number | '';
    q?: string;
    page?: number;
    page_size?: number;
  }) => {
    const query = buildQuery({
      subject: params.subject || undefined,
      status: params.status || undefined,
      kim_number: params.kim_number || undefined,
      q: params.q?.trim() || undefined,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestJson<PaginatedTasksResponse | TaskBankItem[]>(`/api/v1/admin/tasks${query}`);
  },

  createAdminTask: (payload: AdminTaskPayload) =>
    requestJson<TaskBankItem>('/api/v1/admin/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdminTask: (taskId: number, payload: Partial<AdminTaskPayload>) =>
    requestJson<TaskBankItem>(`/api/v1/admin/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  verifyAdminTask: (taskId: number) =>
    requestJson<TaskBankItem>(`/api/v1/admin/tasks/${taskId}/verify`, {
      method: 'POST',
    }),

  deleteAdminTask: (taskId: number) =>
    requestJson<{ ok?: boolean } | void>(`/api/v1/admin/tasks/${taskId}`, {
      method: 'DELETE',
    }),

  getAuthProviders: () => requestJson<AuthProvidersResponse>('/api/v1/auth/providers'),

  getSecuritySummary: () => requestJson<SecuritySummaryResponse>('/api/v1/auth/security/summary'),

  acknowledgeSecurityAlerts: () =>
    requestJson<AcknowledgeSecurityResponse>('/api/v1/auth/security/acknowledge', {
      method: 'POST',
    }),

  changePassword: (payload: { current_password: string; new_password: string }) =>
    requestJson<AuthResponse>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  forgotPassword: (email: string) =>
    requestJson<ForgotPasswordResponse>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (payload: { token: string; new_password: string }) =>
    requestJson<{ ok: boolean }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAdminLoginEvents: (params: {
    success?: boolean | null;
    q?: string;
    page?: number;
    page_size?: number;
  }) => {
    const query = buildQuery({
      success: params.success === undefined || params.success === null ? undefined : String(params.success),
      q: params.q?.trim() || undefined,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestJson<AdminLoginEventsResponse>(`/api/v1/admin/security/login-events${query}`);
  },

  getAdminSecurityUsers: (q?: string) => {
    const query = buildQuery({ q: q?.trim() || undefined });
    return requestJson<AdminSecurityUsersResponse>(`/api/v1/admin/security/users${query}`);
  },

  unlockAdminUser: (userId: number) =>
    requestJson<{ ok: boolean }>(`/api/v1/admin/security/users/${userId}/unlock`, {
      method: 'POST',
    }),

  createAdminResetLink: (userId: number) =>
    requestJson<AdminResetLinkResponse>(`/api/v1/admin/security/users/${userId}/reset-link`, {
      method: 'POST',
    }),
};
