export type KnownSubjectSlug = 'math_prof' | 'physics' | 'math_base' | 'russian' | 'informatics';
export type SubjectSlug = KnownSubjectSlug | (string & {});
export type AnswerType = 'number' | 'seq_ordered' | 'seq_unordered' | 'text' | 'multi_number' | 'extended';
export type ScaleType = 'test_100' | 'grade_5';
export type DifficultyLevel = 'basic' | 'medium' | 'high';
export type SolveStatusFilter = 'all' | 'unsolved' | 'wrong' | 'solved';
export type UserSolveStatus = 'unsolved' | 'solved' | 'wrong' | null;
export type MatchStatus = 'correct' | 'partial' | 'wrong' | 'self_checked';
export type TaskModerationStatus = 'draft' | 'verified';
export type UserRole = 'student' | 'admin';
export type AttemptStatus = 'in_progress' | 'awaiting_self_check' | 'completed';

export interface KimSlotSpec {
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  max_primary_score: number;
}

export interface SubjectSpec {
  id: number;
  slug: SubjectSlug;
  title: string;
  total_kim_tasks: number;
  max_primary_score: number;
  default_duration_min: number;
  scale_type?: ScaleType;
  kim_structure: KimSlotSpec[];
  score_scale?: Record<string, number> | number[];
}

export interface TopicNode {
  id: number;
  kes_code: string;
  title: string;
  parent_id: number | null;
  children: TopicNode[];
}

export interface GradingCriterion {
  score: number;
  description: string;
}

export interface TaskAttachment {
  name: string;
  url: string;
  size_bytes?: number | null;
}

export interface TaskTopicRef {
  id: number;
  kes_code: string;
  title: string;
}

export interface TaskBankItem {
  id: number;
  fipi_id: string;
  subject_slug: SubjectSlug;
  topic?: TaskTopicRef | null;
  topic_id?: number | null;
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  max_primary_score: number;
  difficulty: DifficultyLevel;
  condition_text: string;
  images: string[];
  attachments?: TaskAttachment[];
  short_answer?: string | null;
  answer_unit?: string | null;
  solution_text?: string | null;
  grading_criteria: GradingCriterion[];
  user_solve_status?: UserSolveStatus;
  status?: TaskModerationStatus;
  created_at?: string;
}

export interface PaginatedTasksResponse {
  items: TaskBankItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface TaskCheckResponse {
  is_correct: boolean;
  match_status: MatchStatus;
  awarded_primary_score: number;
  max_primary_score: number;
  correct_answer: string | null;
  answer_unit?: string | null;
  solution_text: string | null;
}

export interface GeneratePreviewRequest {
  subject_slug: SubjectSlug;
  full_kim?: boolean;
  counts_by_kim?: Record<string, number>;
  prefer_unsolved?: boolean;
  exclude_task_ids?: number[];
}

export interface GeneratePreviewResponse {
  tasks: TaskBankItem[];
  warnings: string[];
}

export interface SwapTaskRequest {
  subject_slug: SubjectSlug;
  kim_number: number;
  exclude_task_ids: number[];
  prefer_unsolved?: boolean;
}

export interface CreateVariantRequest {
  subject_slug: SubjectSlug;
  title: string;
  task_ids: number[];
  is_full_kim: boolean;
  time_limit_min: number | null;
}

export interface CreateVariantResponse {
  id: number;
  share_code: string;
  subject_slug: SubjectSlug;
  title: string;
  is_full_kim: boolean;
  time_limit_min: number | null;
  task_count: number;
  max_primary_score: number;
  created_at: string;
}

export interface User {
  id: number;
  email: string;
  username: string;
  role: UserRole;
  has_google?: boolean;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface VariantPublicTask {
  id: number;
  order_index: number;
  fipi_id: string;
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  max_primary_score: number;
  difficulty: DifficultyLevel;
  condition_text: string;
  images: string[];
  attachments?: TaskAttachment[];
  answer_unit?: string | null;
}

export interface VariantSubmissionSummary {
  attempt_id: number;
  participant_name: string;
  is_guest: boolean;
  status: AttemptStatus;
  primary_score: number;
  max_primary_score: number;
  test_score_100: number | null;
  finished_at: string | null;
}

export interface VariantHardestTask {
  task_id: number;
  order_index: number;
  kim_number: number;
  part: number;
  max_score_rate_pct: number;
  avg_score_pct: number;
}

export interface VariantClassAnalytics {
  completed_count: number;
  avg_primary_pct: number;
  avg_test_score: number | null;
  hardest_tasks: VariantHardestTask[];
}

export interface VariantDetail {
  id: number;
  share_code: string;
  subject_slug: SubjectSlug;
  subject_title: string;
  title: string;
  author_username: string | null;
  is_author: boolean;
  is_full_kim: boolean;
  time_limit_min: number | null;
  max_primary_score: number;
  created_at: string;
  tasks: VariantPublicTask[];
  submissions: VariantSubmissionSummary[];
  class_analytics?: VariantClassAnalytics | null;
}

export interface AttemptStartResponse {
  attempt_id: number;
  attempt_token: string;
  variant_share_code: string;
  status: AttemptStatus;
  started_at: string;
  time_limit_min: number | null;
}

export interface Part2SelfCheckTask {
  task_id: number;
  kim_number: number;
  max_primary_score: number;
  condition_text: string;
  images: string[];
  user_answer: string | null;
  solution_text: string | null;
  grading_criteria: GradingCriterion[];
}

export interface AttemptReviewItem {
  task_id: number;
  order_index: number;
  fipi_id: string;
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  condition_text: string;
  images: string[];
  attachments?: TaskAttachment[];
  user_answer: string | null;
  match_status: MatchStatus;
  awarded_primary_score: number;
  max_primary_score: number;
  correct_answer: string | null;
  answer_unit?: string | null;
  solution_text: string | null;
  grading_criteria: GradingCriterion[];
}

export interface AttemptResult {
  attempt_id: number;
  variant_share_code: string;
  variant_title: string;
  subject_slug: SubjectSlug;
  participant_name: string;
  status: AttemptStatus;
  primary_score: number;
  max_primary_score: number;
  test_score_100: number | null;
  started_at: string;
  finished_at: string | null;
  items: AttemptReviewItem[];
}

export interface SubmitPart1Response {
  attempt_id: number;
  status: 'awaiting_self_check' | 'completed';
  part2_tasks: Part2SelfCheckTask[];
  result: AttemptResult | null;
}

export interface KimStatItem {
  kim_number: number;
  part: 1 | 2;
  attempted: number;
  correct: number;
  accuracy_pct: number;
}

export interface RecentAttemptSummary {
  attempt_id: number;
  variant_share_code: string;
  variant_title: string;
  subject_slug?: SubjectSlug;
  status: string;
  primary_score: number;
  max_primary_score: number;
  test_score_100: number | null;
  finished_at: string | null;
}

export interface CreatedVariantSummary {
  id: number;
  share_code: string;
  subject_slug?: SubjectSlug;
  title: string;
  is_full_kim: boolean;
  task_count?: number;
  submissions_count?: number;
  created_at: string;
}

export interface ExamSummaryStats {
  completed_attempts: number;
  unfinished_attempts: number;
  full_kim_completed: number;
  avg_test_score: number | null;
  best_test_score: number | null;
  last_test_score: number | null;
  test_score_delta: number | null;
  avg_primary_pct: number | null;
  avg_duration_min: number | null;
}

export interface ScoreHistoryPoint {
  attempt_id: number;
  variant_share_code: string;
  variant_title: string;
  is_full_kim: boolean;
  primary_score: number;
  max_primary_score: number;
  test_score_100: number | null;
  finished_at: string | null;
  duration_min: number | null;
}

export interface TopicMasteryItem {
  topic_id: number;
  kes_code: string;
  title: string;
  attempted: number;
  correct: number;
  accuracy_pct: number;
}

export interface StudentStatsResponse {
  subject_slug: SubjectSlug;
  total_solved: number;
  total_correct: number;
  accuracy_pct: number;
  by_kim: KimStatItem[];
  recent_attempts: RecentAttemptSummary[];
  my_variants: CreatedVariantSummary[];
  exam_summary?: ExamSummaryStats;
  score_history?: ScoreHistoryPoint[];
  by_topic?: TopicMasteryItem[];
}

export interface AttemptHistoryItem {
  attempt_id: number;
  variant_share_code: string;
  variant_title: string;
  subject_slug: SubjectSlug;
  is_full_kim: boolean;
  status: string;
  primary_score: number;
  max_primary_score: number;
  test_score_100: number | null;
  started_at: string;
  finished_at: string | null;
  duration_min: number | null;
}

export interface AttemptHistoryResponse {
  items: AttemptHistoryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AttemptDraftPayload {
  answers?: Record<string, string>;
  self_scores?: Record<string, number>;
}

export interface AttemptDraftSaveResponse {
  attempt_id: number;
  status: AttemptStatus | string;
  saved_at: string;
}

export interface AttemptSessionResponse {
  attempt_id: number;
  variant_share_code: string;
  status: AttemptStatus;
  started_at: string;
  time_limit_min: number | null;
  attempt_token: string | null;
  answers: Record<string, string>;
  part2_tasks: Part2SelfCheckTask[];
  self_scores: Record<string, number>;
  result: AttemptResult | null;
}

export interface AdminTaskPayload {
  fipi_id: string;
  subject_slug: SubjectSlug;
  topic_id?: number | null;
  kim_number: number;
  part?: 1 | 2;
  answer_type?: AnswerType;
  max_primary_score?: number;
  difficulty: DifficultyLevel;
  condition_text: string;
  images: string[];
  attachments?: TaskAttachment[];
  short_answer?: string | null;
  answer_unit?: string | null;
  solution_text?: string | null;
  grading_criteria: GradingCriterion[];
  status?: TaskModerationStatus;
}

export interface AuthProvidersResponse {
  google_enabled: boolean;
  smtp_enabled: boolean;
}

export interface LoginEventItem {
  id: number;
  user_id?: number | null;
  identifier_tried: string;
  event_type: string;
  success: boolean;
  failure_reason: string | null;
  ip_address: string;
  user_agent: string;
  created_at: string;
  acknowledged_at: string | null;
}

export interface SecuritySummaryResponse {
  unacknowledged_failed_count: number;
  recent_failed_events: LoginEventItem[];
  recent_events: LoginEventItem[];
  google_linked: boolean;
  locked_until: string | null;
}

export interface AcknowledgeSecurityResponse {
  ok: boolean;
  acknowledged_count: number;
}

export interface ForgotPasswordResponse {
  message: string;
}

export interface AdminLoginEventsResponse {
  items: LoginEventItem[];
  total: number;
  page: number;
  page_size: number;
  total_failed_24h: number;
  locked_users_count: number;
}

export interface AdminSecurityUserItem {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  failed_login_count: number;
  locked_until: string | null;
  google_linked: boolean;
  created_at: string;
}

export interface AdminSecurityUsersResponse {
  items: AdminSecurityUserItem[];
  total: number;
}

export interface AdminResetLinkResponse {
  reset_url: string;
  expires_at: string;
}
