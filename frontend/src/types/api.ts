export type SubjectSlug = 'math_prof' | 'physics';
export type AnswerType = 'number' | 'seq_ordered' | 'seq_unordered' | 'extended';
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

export interface StudentStatsResponse {
  subject_slug: SubjectSlug;
  total_solved: number;
  total_correct: number;
  accuracy_pct: number;
  by_kim: KimStatItem[];
  recent_attempts: RecentAttemptSummary[];
  my_variants: CreatedVariantSummary[];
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
  short_answer?: string | null;
  answer_unit?: string | null;
  solution_text?: string | null;
  grading_criteria: GradingCriterion[];
  status?: TaskModerationStatus;
}
