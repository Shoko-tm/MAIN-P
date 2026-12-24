# Spec 08 — Frontend: Exam Runner, Self-Check Protocol, Auth, Student Profile & Admin Moderation

## 1. Goal

Complete the end-to-end learning, examination, analytics, and content moderation workflows of the EGE-2026 platform in `frontend/`:

1. **Exam Runner & Results Protocol (`/v/:code`):**
   - Variant landing view showing subject, title, author, task count, max primary score, time limit, guest name input (when unauthenticated), collapsible participant leaderboard (`submissions`), and `Начать вариант` button.
   - Active exam runner (`in_progress`): live countdown timer (when `time_limit_min` is set), `localStorage` draft autosave per `attempt_id`, clickable KIM number navigation matrix, Part 1 inputs, Part 2 draft reminder (`Решите на черновике — после завершения откроются критерии ФИПИ для самопроверки`), and `Завершить и проверить`.
   - Part 2 FIPI Self-Check step (`awaiting_self_check`): displays official `solution_text` and `grading_criteria` table for every Part 2 task alongside interactive `0 .. max_primary_score` score selectors and `Завершить самопроверку и рассчитать балл`.
   - Completed Protocol (`completed`): primary score (`X / Y`), prominent **100-point EGE Test Score badge** when `test_score_100 !== null`, color-coded KIM map (green `correct`, amber `partial`, red `wrong`, blue `self_checked`), and full task-by-task review with correct answers, user answers, solutions, and grading criteria.
2. **Authentication (`/login`, `/register`) & Persistent Session Context:**
   - JWT Bearer authentication backed by `localStorage` (`ege_access_token`), automatic session hydration via `GET /api/v1/auth/me`, header navigation state, and clean logout (`POST /api/v1/auth/logout`).
3. **Student Analytics Profile (`/profile`):**
   - Subject-filterable personal dashboard (`GET /api/v1/stats/me?subject=...`) showing overall solved count, accuracy %, per-KIM mastery progress bars (`№1..N`) highlighting weak KIM numbers (`accuracy_pct < 60%` or attempted with low accuracy / unmastered), 1-click **`Тренировать слабые номера`** button jumping directly to `/builder` (or `/bank`) pre-configured with those weak KIM numbers, completed recent-attempts history links (completed-only per Spec 11), a link to the full `/progress` history/analytics page, and created variants list with participant submission counts and `/v/:code` links.
4. **Admin Moderation Panel (`/admin`):**
   - Role-guarded (`user.role === 'admin'`) interface for reviewing scraped/LLM-labeled `draft` tasks and `verified` tasks (`GET /api/v1/admin/tasks`), 1-click `Подтвердить` (`POST /api/v1/admin/tasks/{id}/verify`), task deletion (`DELETE /api/v1/admin/tasks/{id}`), and a Create / Edit modal/drawer (`POST` / `PATCH`) featuring a live side-by-side `<MathContent />` preview.

---

## 2. Data Models & REST API Contracts

### 2.1 Auth, Variant Exam, Stats & Admin Interfaces (`src/types/api.ts`)

```ts
export type UserRole = 'student' | 'admin';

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
  // SECURITY INVARIANT: short_answer, solution_text, grading_criteria are ABSENT before submission
}

export interface VariantSubmissionSummary {
  attempt_id: number;
  participant_name: string;
  is_guest: boolean;
  status: 'in_progress' | 'awaiting_self_check' | 'completed';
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
  variant_share_code: string;
  status: 'in_progress' | 'awaiting_self_check' | 'completed';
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
  solution_text: string | null;
  grading_criteria: GradingCriterion[];
}

export interface AttemptResult {
  attempt_id: number;
  variant_share_code: string;
  variant_title: string;
  subject_slug: SubjectSlug;
  participant_name: string;
  status: 'in_progress' | 'awaiting_self_check' | 'completed';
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

export interface StudentStatsResponse {
  subject_slug: SubjectSlug;
  total_solved: number;
  total_correct: number;
  accuracy_pct: number;
  by_kim: KimStatItem[];
  recent_attempts: Array<{
    attempt_id: number;
    variant_share_code: string;
    variant_title: string;
    subject_slug?: SubjectSlug;
    status: string;
    primary_score: number;
    max_primary_score: number;
    test_score_100: number | null;
    finished_at: string | null;
  }>;
  my_variants: Array<{
    id: number;
    share_code: string;
    subject_slug?: SubjectSlug;
    title: string;
    is_full_kim: boolean;
    task_count?: number;
    submissions_count?: number;
    created_at: string;
  }>;
}
```

### 2.2 REST Endpoints Consumed by Module 08

| Action | Method & Path | Request Payload / Query | Response |
|---|---|---|---|
| Register | `POST /api/v1/auth/register` | `{ email, username, password }` | `201 AuthResponse` |
| Login | `POST /api/v1/auth/login` | `{ login, password }` | `200 AuthResponse` |
| Logout | `POST /api/v1/auth/logout` | — | `200 { ok: true }` |
| Current user | `GET /api/v1/auth/me` | Header `Authorization: Bearer <token>` | `200 User` |
| Get variant | `GET /api/v1/variants/{share_code}` | — | `200 VariantDetail` |
| Start attempt | `POST /api/v1/variants/{share_code}/attempts` | `{ guest_name?: string }` | `201 AttemptStartResponse` |
| Submit Part 1 | `POST /api/v1/attempts/{attempt_id}/submit-part1` | `{ answers: Record<string, string> }` | `200 SubmitPart1Response` |
| Finalize Part 2 | `POST /api/v1/attempts/{attempt_id}/finalize` | `{ self_scores: Record<string, number> }` | `200 AttemptResult` |
| Fetch attempt | `GET /api/v1/attempts/{attempt_id}` | — | `200 AttemptResult` |
| Personal stats | `GET /api/v1/stats/me?subject={slug}` | — | `200 StudentStatsResponse` |
| Admin list tasks | `GET /api/v1/admin/tasks` | `?status=draft\|verified&subject=...&kim_number=...&q=...&page=1&page_size=20` | `200 { items: TaskBankItem[], total, page, page_size }` or `TaskBankItem[]` |
| Admin create task | `POST /api/v1/admin/tasks` | Task creation payload | `201 TaskBankItem` |
| Admin edit task | `PATCH /api/v1/admin/tasks/{id}` | Partial task update payload | `200 TaskBankItem` |
| Admin verify task | `POST /api/v1/admin/tasks/{id}/verify` | — | `200 TaskBankItem` |
| Admin delete task | `DELETE /api/v1/admin/tasks/{id}` | — | `200` / `204` |

---

## 3. Edge Cases & UX Safeguards

1. **Draft Autosave & Page Reload Recovery (`/v/:code`):**
   - Persist active `attempt_id` per `share_code` (`ege_active_attempt_${share_code}`) and draft answers (`ege_attempt_draft_${attempt_id}`) in `localStorage`.
   - Supporting `?attempt=<id>` in `/v/:code?attempt=123` loads a completed `AttemptResult` directly via `GET /api/v1/attempts/{id}` so clicking a recent attempt from `/profile` or the leaderboard displays its full review protocol.
2. **Part-1-Only Variants vs Full/Mixed Variants:**
   - When `submit-part1` returns `status === 'completed'` and `result !== null` (no Part 2 tasks in the variant), skip Step 2 self-check and transition straight to the Completed Protocol screen.
   - When `status === 'awaiting_self_check'`, initialize any unselected Part 2 task scores to `0` (or require explicit selection with default `0` clearly highlighted) so `finalize` always submits valid integer scores `0 .. max_primary_score` for every `part2_tasks` item.
3. **Timer Expiration:**
   - Countdown is computed from `started_at + time_limit_min * 60s` so browser tab throttling cannot drift the clock. When remaining time reaches `00:00` during `in_progress`, display a clear time-up banner and auto-trigger Part 1 submission once.
4. **Guest vs Authenticated Attempt Start:**
   - Unauthenticated visitors on `/v/:code` see a `Ваше имя (для таблицы результатов)` input (defaulting gracefully to `"Гость"` if left blank or validated cleanly) without forcing registration. Authenticated users start immediately under their account `username`.
5. **Protected Routes (`/profile`, `/admin`):**
   - Unauthenticated users visiting `/profile` or `/admin` are prompted to log in / redirected to `/login`.
   - Authenticated non-admin users (`user.role !== 'admin'`) visiting `/admin` see an explicit `Доступ запрещён (требуются права администратора)` message and never see moderation controls in the top navbar.

---

## 4. Acceptance Criteria (`Given / When / Then`)

- **AC-08.1 (Variant Landing, Guest Name & Leaderboard on `/v/:code`):**
  - *Given* a shared variant `/v/ABC123` with existing participant `submissions`,
  - *When* an unauthenticated guest opens `/v/ABC123`, expands the participant leaderboard, enters guest name `"Иван Петров"`, and clicks `Начать вариант`,
  - *Then* leaderboard rows show participant names and scores without leaking task answers, and `POST /api/v1/variants/ABC123/attempts` starts an `in_progress` attempt with `{ guest_name: "Иван Петров" }`.

- **AC-08.2 (Active Exam Runner: Timer, KIM Matrix, Draft Autosave & Part 2 Notice):**
  - *Given* an active attempt (`in_progress`) containing both Part 1 and Part 2 tasks and `time_limit_min = 235`,
  - *When* the student enters Part 1 answers and navigates via the KIM number matrix,
  - *Then* the countdown timer ticks down accurately, answers autosave to `localStorage` under `ege_attempt_draft_${attempt_id}`, Part 2 cards display the draft paper instruction (`Решите на черновике — после завершения откроются критерии ФИПИ для самопроверки`), and clicking `Завершить и проверить` posts `{ answers }` to `POST /api/v1/attempts/{attempt_id}/submit-part1`.

- **AC-08.3 (Step 2 Part 2 Self-Check & Step 3 Completed Protocol with 100-Point Badge):**
  - *Given* `submit-part1` transitions the attempt to `awaiting_self_check` with `part2_tasks`,
  - *When* the student reviews each Part 2 task's `solution_text` and `grading_criteria`, selects scores `0 .. max_primary_score`, and clicks `Завершить самопроверку и рассчитать балл`,
  - *Then* `POST /api/v1/attempts/{attempt_id}/finalize` is called with `{ self_scores }`, and the Completed Protocol renders `primary_score / max_primary_score`, the prominent **100-point EGE Test Score badge** (`Тестовый балл ЕГЭ: X из 100` when `test_score_100 !== null`), the color-coded KIM map (green / amber / red / blue), and full task-by-task solutions.

- **AC-08.4 (Authentication Lifecycle: Login, Register, Session Hydration & Logout):**
  - *Given* the `/login` and `/register` pages,
  - *When* a user registers or logs in,
  - *Then* `access_token` is saved to `localStorage`, the navbar updates to show the authenticated username and `/profile` (plus `/admin` when `role === 'admin'`), subsequent API calls send `Authorization: Bearer <token>`, and clicking `Выйти` clears the session.

- **AC-08.5 (Student Profile Mastery Bars & 1-Click `Тренировать слабые номера`):**
  - *Given* an authenticated student opens `/profile`,
  - *When* `GET /api/v1/stats/me?subject=math_prof` returns overall accuracy, `by_kim` mastery stats (with low-accuracy weak KIM numbers such as `№8` at `25%` and `№13` at `0%`), `recent_attempts`, and `my_variants`,
  - *Then* per-KIM mastery bars highlight weak numbers visually, recent attempts and created variants link directly to their review/variant pages, and clicking `Тренировать слабые номера` navigates to `/builder` pre-populated with those weak KIM numbers for targeted practice.

- **AC-08.6 (Admin Moderation Filter, Live `<MathContent />` Editor & 1-Click Verify):**
  - *Given* an authenticated admin (`user.role === 'admin'`) opens `/admin`,
  - *When* the admin filters by `На модерации (draft)` / `Проверенные (verified)`, opens the Edit/Create task modal and types LaTeX `$F = ma$` in `condition_text`, saves changes, and clicks `Подтвердить` on a draft task,
  - *Then* the modal renders a live `<MathContent />` preview as the admin types, `PATCH /api/v1/admin/tasks/{id}` (or `POST /api/v1/admin/tasks`) persists edits, and `POST /api/v1/admin/tasks/{id}/verify` transitions the task status to `verified`.
