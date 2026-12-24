# Spec 11 — Exam History, Progress Analytics, Resumable Drafts & Study Loop

## 1. Goal

Close the end-to-end preparation cycle for three actors — the **student**, the **guest on a shared device**, and the **teacher / variant author** — without adding third-party packages or changing existing database table columns:

1. **History and exam statistics:**
   - A dedicated public route `/progress` («Прогресс») linked from the start page, navbar, profile and exam protocol.
   - Authenticated students get server-backed, subject-filterable, paginated history (`completed` / `unfinished` / `all`), all-time exam KPIs, a dependency-free SVG dynamics chart (test score 0–100 for full KIMs and primary score % for custom sets) and topic-level weak spots (`КЭС`) linked to filtered bank practice.
   - Guests get an honest **device-local history** (`localStorage` journal of attempt metadata only, never solutions) with the same score summary/dynamics and clear copy that history lives only in this browser until they log in. Future logged-in attempts are attached to the account from `start_attempt`.
   - Clarify (and narrow) `UserStatsResponse.recent_attempts` from Spec 08: it now contains **only `completed` attempts** (up to 10, newest finish first), matching the profile copy «Вы ещё не завершили ни одного варианта». Unfinished attempts are exposed via `/attempts/me?status=unfinished` and resumable links.
2. **Resumable exam drafts (4-hour exam reliability):**
   - Autosave answers to the server into existing `attempt_answers` rows (never graded early, never polluting `task_solves` or completed-only stats) while keeping instant `localStorage` drafts for offline resilience.
   - Explicit `GET /attempts/{id}/session` restores `in_progress` and `awaiting_self_check` state, and returns the completed `AttemptResult` if already finished.
   - Starting an attempt never silently discards another unfinished local session on the same variant: landing shows an explicit «Продолжить работу / Начать новую работу» choice. Opening `/v/:code` with a saved local attempt no longer auto-starts the ticking exam screen unexpectedly.
3. **Teacher insight and post-exam study loop:**
   - `class_analytics` on variant sheet (author/admin only): average results and the 5 hardest tasks of the variant by average awarded score %.
   - Leaderboard «Разбор» links are rendered **only** for viewers authorized by Spec 10 / token possession (variant author, admin, attempt owner, or a browser holding that attempt's token).
   - Completed protocol shows date/duration, score breakdown, an error filter, **«Собрать работу над ошибками»** (creates a new untimed variant containing the exact tasks where points were lost, reusing `POST /api/v1/variants`) and «Тренировать эти номера новыми задачами» (`/builder?subject=...&kim=...`).

**Schema & rollback invariants:**
- No new tables, no altered/added columns on existing tables, no changes to JWT/cookie contracts, and **Spec 10 `X-Attempt-Token` requirements on `submit-part1` and `finalize` remain unchanged**.
- Rollback snapshot before this work: `backups/before-progress-history-20261224-115447/` (`code-and-specs.zip` + SQLite-consistent `app.db`).

---

## 2. Backend Data & API Contracts

All new endpoints live under `/api/v1`. UTC timestamps use `UtcDatetime` serialization. `duration_min` is `round((finished_at - started_at).total_seconds() / 60, 1)` for completed attempts with `finished_at >= started_at`, otherwise `None` (naive datetimes, if any from legacy drivers, are treated as UTC).

### 2.1 `GET /api/v1/stats/me?subject={slug}` (extends `UserStatsResponse` additively)

- Auth: `get_current_user` (`401` unauthenticated). Unknown `subject` -> `404` (unchanged).
- Existing fields (`subject_slug`, `total_solved`, `total_correct`, `accuracy_pct`, `by_kim`, `my_variants`) keep their Spec 04/08 meaning: `TaskSolve` latest-status mastery per unique task. `my_variants` is computed without per-variant count N+1 queries.
- `recent_attempts`: **completed only** (`Attempt.status == "completed"`), at most `10`, ordered by `finished_at DESC, started_at DESC, id DESC`. Item shape unchanged.
- New `exam_summary: ExamSummaryOut`:

| Field | Type | Definition |
|---|---|---|
| `completed_attempts` | `int` | Count of user's completed attempts in the subject |
| `unfinished_attempts` | `int` | Count of user's `in_progress` + `awaiting_self_check` attempts in the subject |
| `full_kim_completed` | `int` | Completed attempts with `variant.is_full_kim == True` |
| `avg_test_score` | `float \| None` | Mean `test_score_100` over completed attempts with non-null test score, rounded to 1 decimal; `None` if none |
| `best_test_score` | `int \| None` | Maximum non-null `test_score_100` among completed attempts |
| `last_test_score` | `int \| None` | `test_score_100` of the most recently finished full-KIM/test-scored attempt (chronological order `finished_at ASC, started_at ASC, id ASC`); `None` if none |
| `test_score_delta` | `int \| None` | `last_test_score - first_test_score` across chronological non-null test-scored completed attempts when at least 2 exist, else `None` |
| `avg_primary_pct` | `float \| None` | Mean `primary_score / max_primary_score * 100` across completed attempts with `max_primary_score > 0`, rounded to 1 decimal; `None` if none |
| `avg_duration_min` | `float \| None` | Mean `duration_min` over completed attempts where `duration_min is not None`, rounded to 1 decimal; `None` if none |

- New `score_history: list[ScoreHistoryPointOut]`:
  - Last `30` completed attempts, returned in **chronological order** (oldest -> newest).
  - Item: `{ attempt_id, variant_share_code, variant_title, is_full_kim, primary_score, max_primary_score, test_score_100, finished_at, duration_min }`.
- New `by_topic: list[TopicMasteryItemOut]`:
  - Aggregates the user's `TaskSolve` rows in the subject for tasks with non-null `topic_id`, joined to `Topic`.
  - Item: `{ topic_id, kes_code, title, attempted, correct, accuracy_pct }` (`attempted` = unique solved-task rows in topic, `correct` = `is_correct == True`, `accuracy_pct = round(correct / attempted * 100, 1)`).
  - Sorted weakest first: `accuracy_pct ASC, attempted DESC, kes_code ASC, topic_id ASC`.

### 2.2 `GET /api/v1/attempts/me`

- **Route order:** MUST be registered **before** `GET /api/v1/attempts/{attempt_id}` so `"me"` is never parsed as an integer `attempt_id`.
- Auth: `get_current_user` (`401` without auth).
- Query parameters:
  - `subject: str | None = None` — if provided and not a known subject slug (`math_prof`, `physics`), return `404`.
  - `status: str = "all"` — regex-validated `^(all|completed|unfinished)$`; anything else -> `422`. `unfinished` = `in_progress` or `awaiting_self_check`.
  - `page: int = 1` (`ge=1`), `page_size: int = 10` (`ge=1, le=50`).
- Scope: **strictly** `Attempt.user_id == current_user.id` (never other users, never guest attempts by matching `guest_name`, never merely authored variants).
- Ordering: `started_at DESC, id DESC`.
- Response `200 AttemptHistoryResponse`:
```json
{
  "items": [
    {
      "attempt_id": 12,
      "variant_share_code": "K7P9M2",
      "variant_title": "Пробник №1",
      "subject_slug": "math_prof",
      "is_full_kim": true,
      "status": "completed",
      "primary_score": 20,
      "max_primary_score": 32,
      "test_score_100": 86,
      "started_at": "2026-12-20T10:00:00Z",
      "finished_at": "2026-12-20T12:10:00Z",
      "duration_min": 130.0
    }
  ],
  "total": 1,
  "page": 1,
  "page_size": 10
}
```
- Items never include task conditions, user answers, correct answers, solutions or criteria.

### 2.3 Server Draft Autosave — `POST /api/v1/attempts/{attempt_id}/draft`

- Request `SaveAttemptDraftRequest`:
  - `answers: dict[str, str] = {}` — max 60 keys, each value max 120 chars (`422` otherwise, same limits as Spec 10).
  - `self_scores: dict[str, int] = {}` — max 60 keys (`422` otherwise).
- Access (checked after `404` for unknown `attempt_id`):
  - Valid `X-Attempt-Token` (`hmac.compare_digest`), **OR**
  - Authenticated attempt owner (`attempt.user_id is not None and current_user.id == attempt.user_id`).
  - Otherwise `403 Forbidden` `{ "detail": "Недействительный токен попытки" }` (or Russian access-denied detail for other-owner).
- State rules:
  - `completed` -> `409 Conflict` (`detail` mentions attempt already completed). Nothing is modified.
  - `in_progress`:
    - Upsert `AttemptAnswer` only for keys in `answers` that match **Part 1 tasks of this variant**.
    - Draft rows store `user_answer = raw`, `match_status = "wrong"`, `awarded_primary_score = 0` (placeholder before grading); `attempt.primary_score` stays unchanged; `task_solves` is NOT touched.
    - Unknown task IDs or Part 2 task IDs in `answers` are ignored (never written to another variant or Part 2).
  - `awaiting_self_check`:
    - Submitted Part 1 answers are immutable via draft (any `answers` keys are ignored).
    - For keys in `self_scores` matching **Part 2 tasks of this variant**, clamp via `grade_extended_self_check(raw, max_primary_score)`, upsert `AttemptAnswer.awarded_primary_score`, set `match_status = "self_checked"`, preserve `user_answer`, and do NOT change `attempt.primary_score` (finalize computes total from final `self_scores`).
- Response `200`: `{ "attempt_id": int, "status": str, "saved_at": UtcDatetime }`.

### 2.4 Session Recovery — `GET /api/v1/attempts/{attempt_id}/session`

- Access:
  - Valid `X-Attempt-Token`, **OR** authenticated attempt owner (`attempt.user_id == current_user.id`).
  - Variant author who is NOT the attempt owner and admin do **NOT** bypass draft privacy via this endpoint (`403` without token); once an attempt is `completed`, they can still use `GET /attempts/{id}` per Spec 10.
- Response `200 AttemptSessionResponse`:
  - `attempt_id`, `variant_share_code`, `status`, `started_at`, `time_limit_min`.
  - `attempt_token: str | None`: the stored attempt's `access_token` (or `None` only for legacy rows without one). Returned **only** after the caller proved possession of that token or account ownership, so an authenticated owner resuming on a new device can satisfy Spec 10's `X-Attempt-Token` requirement on `submit-part1` and `finalize`.
  - `answers: dict[str, str]`: saved `user_answer` for Part 1 tasks of the variant that have an `AttemptAnswer` row.
  - `part2_tasks: list[Part2SelfCheckTaskOut]`: populated only when `status == "awaiting_self_check"` (same safe post-Part-1 payload as `submit-part1`, with criteria and solutions); empty otherwise.
  - `self_scores: dict[str, int]`: populated when `awaiting_self_check` from stored Part 2 `awarded_primary_score` (missing -> `0`); empty otherwise.
  - `result: AttemptResult | None`: full `_build_attempt_result` only when `status == "completed"`, else `None`.

### 2.5 Variant Class Analytics — `VariantSheetResponse.class_analytics`

- Additive field `class_analytics: VariantClassAnalyticsOut | None = None`.
- Populated **only** when `is_author` is true OR `current_user.role == "admin"`; otherwise `null` (guests and non-author students get no per-task cohort statistics).
- Computed across `status == "completed"` attempts of this variant:
  - `completed_count: int`
  - `avg_primary_pct: float` — mean `primary_score / max_primary_score * 100` (`0.0` when `completed_count == 0`), rounded to 1 decimal.
  - `avg_test_score: float | None` — mean non-null `test_score_100`, rounded to 1 decimal; `None` if none.
  - `hardest_tasks`: up to 5 items, each `{ task_id, order_index, kim_number, part, max_score_rate_pct, avg_score_pct }`:
    - `max_score_rate_pct` = % of completed attempts whose `awarded_primary_score >= task.max_primary_score` (missing `AttemptAnswer` row counts as `0` points).
    - `avg_score_pct` = mean `awarded_primary_score / task.max_primary_score * 100` (`0.0` if `max_primary_score <= 0`).
    - Sorted by `avg_score_pct ASC, kim_number ASC, task_id ASC`, truncated to 5. Empty when `completed_count == 0` or variant has no tasks.

---

## 3. Frontend Contracts & UX Behavior

### 3.1 Types & API Client (`src/types/api.ts`, `src/api/client.ts`)
- Add interfaces matching §2: `ExamSummaryStats`, `ScoreHistoryPoint`, `TopicMasteryItem`, `AttemptHistoryItem`, `AttemptHistoryResponse`, `AttemptSessionResponse`, `AttemptDraftPayload`, `VariantClassAnalytics`, `VariantHardestTask`.
- To keep existing unit-test fixtures source-compatible, fields added to existing `StudentStatsResponse` and `VariantDetail` are optional in TypeScript (`exam_summary?`, `score_history?`, `by_topic?`, `class_analytics?`); `ProgressPage` and `ExamPage` handle their absence gracefully. The backend always emits `exam_summary`, `score_history`, `by_topic`.
- `api` methods:
  - `saveAttemptDraft(attemptId, payload, attemptToken?)` -> `POST /attempts/{id}/draft` (sends `X-Attempt-Token` when provided; JWT attached automatically).
  - `getAttemptSession(attemptId, attemptToken?)` -> `GET /attempts/{id}/session` (sends `X-Attempt-Token` when provided).
  - `getAttemptHistory({ subject?, status?, page?, page_size? })` -> `GET /attempts/me` with query string.

### 3.2 Local Attempt Journal (`src/utils/attemptJournal.ts`)
- Key `ege_attempt_journal_v1`; array capped at **50** entries, deduplicated by `attempt_id`, most recently started first.
- Entry: `{ attempt_id, attempt_token?, variant_share_code, variant_title, subject_slug, is_full_kim, status, primary_score, max_primary_score, test_score_100, started_at, finished_at }`.
- Pure helpers:
  - `readAttemptJournal()`, `upsertAttemptJournalEntry(entry)` — wrap all `localStorage` access and `JSON.parse` in `try/catch`, tolerate corrupt/non-array storage by returning `[]`.
  - `getStoredAttemptToken(attemptId)` — reads `ege_attempt_token_${attemptId}` first, then journal's `attempt_token`.
  - `computeExamSummaryFromRecords(records)` and `computeScoreHistoryFromRecords(records)` — deterministic equivalents of backend summary rules for guest device-local stats.

### 3.3 `/progress` (`ProgressPage.tsx`)
- Route `/progress` is public (works for guests and authenticated users).
- Subject tabs (`math_prof`, `physics`) control all blocks. History status filter buttons (`Завершённые`, `Незавершённые`, `Все работы`) expose `aria-pressed`, reset `page` to 1 on filter/subject change, and paginate with `Назад` / `Вперёд`.
- Authenticated: loads `getMyStats(subject)` and `getAttemptHistory(...)`; renders:
  - 4 KPI cards matching `ExamSummaryStats` («Завершено работ», «Средний тестовый балл», «Динамика к первому», «Средний первичный балл»), tolerating missing optional fields in partial API payloads by falling back to sensible `—`/`0` values.
  - SVG trend chart (`role="img"`, accessible `aria-label`) with toggle `Тестовый балл` / `Первичный, %` (0–100 scale), grid lines and `<title>` tooltips on points; graceful empty/single-point states and a textual list of plotted attempts with review links.
  - «Темы, которые стоит подтянуть» from `by_topic` (weakest `< 80%` first; supportive picks if all `>= 80%`) with links to `/bank?subject={slug}&topic_id={id}`.
  - History cards showing status, score, test score (when present), dates/duration; completed -> `/v/{code}?attempt={id}` («Разбор»); unfinished -> `/v/{code}?resume={id}` («Продолжить»).
- Guest:
  - Reads local journal for the selected subject, filters/paginates client-side and computes local summary/chart points.
  - Shows explicit banner «Гостевой режим: история хранится в этом браузере» with link to `/login`.
  - Completed items open review via stored token; unfinished items resume via stored token (and server session when reachable).

### 3.4 Exam Runner & Protocol (`ExamPage.tsx`)
- Safe storage parsing everywhere (`localStorage` JSON never crashes render/load).
- URL query modes (effect dependencies use primitive `code`, `attemptParam`, `resumeParam` strings, not `searchParams` identity):
  - `?attempt={id}` -> loads `api.getAttempt(id, getStoredAttemptToken(id))`, displays completed protocol. Resetting query to plain `/v/{code}` («К странице варианта») resets view state back to landing cleanly.
  - `?resume={id}` -> immediately calls `resumeAttemptById(id)` via `getAttemptSession`; applies returned `attempt_token` (persisting it under `ege_attempt_token_{id}`), `answers` (merged over local draft with server values taking precedence), `part2_tasks`, `self_scores` and stage (`completed` shows `result`); on `403`/`404`/network failure shows a non-destructive error on landing.
  - Plain `/v/{code}` -> does **not** auto-enter an active exam. If a valid local `ege_active_attempt_{CODE}` record exists, landing displays a resume card with timestamp and two buttons: «Продолжить работу» (server session first, fallback to local draft if offline) and «Начать новую работу».
- Starting a new attempt writes/updates local journal and local active key; completing (`submit-part1` immediate or `finalize`) updates journal to `completed`, removes `ege_active_attempt_{CODE}` and `ege_attempt_draft_{id}`, keeps the token for review access. Transition to `awaiting_self_check` updates journal status and partial primary score.
- Debounced server draft autosave (about `1200–2000 ms` after edits) in `in_progress` (`{ answers }`) and `awaiting_self_check` (`{ self_scores }`), with non-blocking indicator («Черновик сохранён», «Сохраняем…», «Локальная копия сохранена» on network error). Never blocks manual submission.
- Completed protocol:
  - Shows formatted finish date and `duration_min` (computed from `started_at`/`finished_at` when valid).
  - Summary counts: full-score items, partial-credit items, zero-score items.
  - Accessible filter buttons `Все задания` and `Ошибки и недочёты (N)` (`aria-pressed`); filter shows items with `awarded_primary_score < max_primary_score`.
  - «Собрать работу над ошибками» (when N > 0): `api.createVariant` with deduplicated failed `task_ids`, `subject_slug = result.subject_slug`, `title = "Работа над ошибками — " + result.variant_title` (max 255 chars), `is_full_kim: false`, `time_limit_min: null`; on `201` navigates to `/v/{created.share_code}`; on error shows message and re-enables button. Available to guests too.
  - Secondary link to `/builder?subject={subject}&kim={unique missed kim numbers}` and «История и прогресс» (`/progress`).
- Variant landing:
  - Author/admin block «Аналитика группы» rendered when `variant.class_analytics` is non-null: `completed_count`, average primary %, average test score and hardest-task list with `avg_score_pct` bars.
  - Leaderboard «Разбор» link shown only when authorized (`is_author`, `user.role === 'admin'`, `!sub.is_guest && user.username === sub.participant_name`, or `Boolean(getStoredAttemptToken(sub.attempt_id))`). Link href `/v/{code}?attempt={id}`; other rows show no broken link.

### 3.5 Profile, Home & Navigation Integration
- `Navbar`: add «Прогресс» (`/progress`, icon) to desktop and mobile navigation for all users.
- `HomePage`: keep existing links (including «Перейти в профиль» for AC-09.1) and add a tool-row link «История и прогресс» to `/progress` plus a footer link «Прогресс».
- `ProfilePage`: add a prominent link «Полная история и график пробников» -> `/progress`; relabel unique-task KPI cards honestly («Уникальных задач», «Решены верно сейчас», «Точность последних решений») with a short note that task mastery tracks latest result per unique task, while exam dynamics live in `/progress`.
- Header responsiveness (Open UI content-driven breakpoint): desktop nav switches on at `1200px` instead of `1024px` so adding «Прогресс» never squeezes or overflows the 1024px tablet/small-laptop header; below 1200px the accessible hamburger menu is shown.

---

## 4. Edge Cases & Safeguards

1. **No completed attempts / only partial KIMs:** all exam averages, `best_test_score`, `last_test_score` are `null`; `test_score_delta` is `null` until at least 2 test-scored completed attempts exist; page renders actionable empty states linking to `/builder` rather than `NaN`.
2. **Legacy zero `max_primary_score` or missing `finished_at`:** skipped in ratio/duration averages so division by zero never occurs; `primary_score` and counts still display.
3. **Draft save never grades or leaks:** repeated autosaves during `in_progress` leave `attempt.status == "in_progress"`, `primary_score` unchanged, `GET /attempts/{id}` returning `400`, and `task_solves` unchanged. During `awaiting_self_check`, draft `self_scores` never overwrite Part 1 `user_answer`.
4. **Cross-variant task IDs in draft:** ignored, never attached to another variant's task or Part 2 answers.
5. **Token rotation / legacy rows:** legacy attempt with `access_token=None` can still be resumed by its authenticated owner (session returns `attempt_token: null`); submitting from that resumed legacy session still obeys Spec 10 and would require a token (documented legacy limitation; new attempts always have tokens). Missing/wrong token and non-owner JWT return `403` on draft and session.
6. **Corrupt browser storage:** invalid JSON in active attempt, draft or journal keys is caught and ignored without breaking the landing page.
7. **Duplicate mistakes / limit:** missed task IDs are deduplicated preserving variant order (backend also deduplicates); since variant creation caps `task_ids` at 60 and variant task count is bounded, mistake payload always satisfies `max_length=60`.
8. **Unauthorized leaderboard clicks avoided in UI:** non-author students only see links to their own attempts; anonymous guests only see links for attempts whose tokens exist in this browser. Direct unauthorized API access still returns `403`.
9. **Rate limiting:** draft autosave debounce (`>= 1200 ms`) keeps per-user/per-IP traffic far below the general 180 req/min API tier.
10. **Timer deadline already elapsed on restore:** restoring an `in_progress` session whose deadline (`started_at + time_limit_min`) is already in the past shows `00:00:00` and **does not silently auto-submit** on load/resume (the user explicitly submits via «Сдать работу» / «Завершить и проверить» after reviewing restored answers). Live sessions opened before their deadline still auto-submit when the ticking countdown reaches zero.

---

## 5. Acceptance Criteria (`Given / When / Then`)

1. **AC-11.1 (Paginated, Private, Status-filtered Attempt History):**
   - *Given* two authenticated students where student A has 2 completed math attempts, 1 unfinished math attempt and 1 completed physics attempt, and student B has 1 completed math attempt,
   - *When* A requests `GET /api/v1/attempts/me?subject=math_prof&status=completed&page=1&page_size=1`, `...?status=unfinished` and `/api/v1/attempts/me` without auth is requested,
   - *Then* authenticated responses are `200` and contain only A's matching attempts with `total` reflecting the filter (never B's or guest rows, never task answers), pagination slices correctly, invalid `status` or `page_size > 50` returns `422`, unknown `subject` returns `404`, and unauthenticated request returns `401` (never `422` from `/{attempt_id}` parsing).
2. **AC-11.2 (Extended Exam Stats, Chronological History & Topic Mastery):**
   - *Given* a student with completed full-KIM and partial variants at known timestamps/scores plus `TaskSolve` rows across two topics,
   - *When* `GET /api/v1/stats/me?subject=math_prof` is called,
   - *Then* legacy fields keep their values, `recent_attempts` contains only completed items ordered newest-first, `exam_summary` returns exact completed/unfinished counts, average/best/last test scores, `test_score_delta = last - first`, average primary % and average duration, `score_history` is chronological (oldest -> newest), and `by_topic` aggregates `attempted`/`correct`/`accuracy_pct` and orders weakest topics first; a fresh user gets zero counts, empty arrays and `null` averages/deltas without `NaN`.
3. **AC-11.3 (Draft Autosave Does Not Grade Early or Leak Answers):**
   - *Given* an `in_progress` attempt on a mixed variant with Part 1 and Part 2 tasks,
   - *When* the client saves a draft with valid Part 1 answers plus a foreign task ID and a Part 2 ID, then reads `GET /attempts/{id}/session` and calls `GET /attempts/{id}`,
   - *Then* draft save returns `200`, session returns the saved Part 1 `answers` and `status == "in_progress"` with `part2_tasks == []` and `result is None`, no cross-variant or Part 2 answer rows were created, `task_solves` is unchanged, and `GET /attempts/{id}` still returns `400`.
4. **AC-11.4 (Draft Access Control & Immutability Across Stages):**
   - *Given* a guest attempt and a student A attempt on variants with known tokens,
   - *When* a wrong/missing token and student B JWT try to write/read drafts (and a variant author who is not the owner tries `GET /session` on A's `in_progress` attempt),
   - *Then* all unauthorized calls return `403`. After `submit-part1` moves a mixed attempt to `awaiting_self_check`, `POST /draft` with altered `answers` and `self_scores` ignores Part 1 changes, clamps/stores Part 2 self-scores, and `GET /session` returns the original Part 1 answers, `part2_tasks` criteria/solutions and `self_scores`. After completion, `POST /draft` returns `409` and `GET /session` returns `result` with the completed protocol. Authenticated owner A on a second client without the token can fetch `GET /session`, receives `attempt_token`, and can `submit-part1`/`finalize` using it; variant author still can `GET /attempts/{id}` only once completed.
5. **AC-11.5 (Class Analytics & Author-Only Visibility):**
   - *Given* a variant authored by user T with two completed submissions having known per-task points and test scores,
   - *When* T, an admin, another student, and a guest fetch `GET /api/v1/variants/{code}`,
   - *Then* T and admin receive `class_analytics` with exact `completed_count`, averages and up to 5 hardest tasks sorted by lowest `avg_score_pct` (with accurate `max_score_rate_pct`), while the other student and guest receive `class_analytics: null` and zero-leakage task payloads remain free of answers.
6. **AC-11.6 (`/progress` Page for Authenticated Student — KPIs, Chart, Topics, Filters & Pagination):**
   - *Given* an authenticated student and mocked extended stats/history responses including weak topics and mixed attempt statuses,
   - *When* the student opens `/progress`, switches status filter to «Незавершённые» and clicks «Продолжить»,
   - *Then* KPI cards show average/best test score and delta, an accessible SVG trend chart renders, weak-topic links point to `/bank?subject=...&topic_id=...`, completed rows link to `?attempt=`, switching status requests `/api/v1/attempts/me` with `status=unfinished` and the «Продолжить» link targets `/v/{code}?resume={id}`; `Назад`/`Вперёд` respect page bounds.
7. **AC-11.7 (`/progress` Guest Mode & Local Journal Integrity):**
   - *Given* an unauthenticated visitor with pre-populated `ege_attempt_journal_v1` entries (plus, in a sub-case, corrupt JSON in storage),
   - *When* they open `/progress` (and separately when journal JSON is corrupt),
   - *Then* valid local records produce subject-filtered summary numbers and history without calling `/api/v1/attempts/me`, the banner explains browser-local storage and links to `/login`, completed links target `?attempt=` and corrupt storage degrades cleanly to an empty state without throwing.
8. **AC-11.8 (Exam Landing Resume Choice & Server-Draft Recovery):**
   - *Given* `localStorage` already holds `ege_active_attempt_ABC123` (in progress or awaiting self-check) for variant `ABC123` and the server session endpoint returns saved answers,
   - *When* the user opens plain `/v/ABC123`, clicks «Продолжить работу», or opens `/v/ABC123?resume=88`,
   - *Then* plain `/v/ABC123` initially shows landing with «Продолжить работу» and «Начать новую работу» rather than starting the timer silently, clicking «Продолжить работу» restores server-saved answers into the inputs, and `?resume=88` restores inputs (and/or `awaiting_self_check` state) using `GET /attempts/88/session` and persists the returned `attempt_token` for subsequent `submit-part1` calls.
9. **AC-11.9 (Autosave, Journal Lifecycle & Safe Local Storage):**
   - *Given* a started attempt,
   - *When* answers change and the draft debounce elapses, and later the attempt completes via `submit-part1` (no Part 2) or `finalize`,
   - *Then* `POST /api/v1/attempts/{id}/draft` is called with current answers and token without submitting Part 1, the journal entry moves from `in_progress` to `completed` with scores/test score, `ege_active_attempt_{CODE}` and `ege_attempt_draft_{id}` are removed while the attempt token remains available for review, and corrupt local draft JSON on reload does not crash the page.
10. **AC-11.10 (Completed Protocol: Error Filter, Mistake Variant & Navigation Reset):**
    - *Given* a completed result with some full-score, partial and zero-score items,
    - *When* the user views the protocol, toggles «Ошибки и недочёты», clicks «Собрать работу над ошибками», and later clicks «К странице варианта»,
    - *Then* only items with `awarded_primary_score < max_primary_score` appear under the filter, «Собрать работу над ошибками» posts exact deduplicated failed `task_ids` with `is_full_kim: false` and `time_limit_min: null` to `POST /api/v1/variants` and navigates to the new `/v/{code}`, and navigating from `?attempt=` back to `/v/{code}` resets the screen to variant landing (not stale protocol).
11. **AC-11.11 (Teacher Leaderboard Drill-down & Group Analytics UI):**
    - *Given* a variant sheet with `class_analytics` and three submissions (own user, another student, a guest with local token), tested as (a) variant author and (b) non-author peer,
    - *When* each user opens `/v/ABC123` and expands «Таблица результатов»,
    - *Then* the author sees group averages/hardest tasks and «Разбор» links for all three submissions, while the non-author peer sees no `class_analytics` block and a «Разбор» link only for their own submission (plus any guest attempt token present locally, not for other students).
12. **AC-11.12 (Navigation & Start-Page Integration Without Regressions):**
    - *Given* the application shell and `/`,
    - *When* an unauthenticated or authenticated user inspects main/mobile navigation and home tool links,
    - *Then* `/progress` is reachable from navbar (desktop and mobile), home tool list and profile, existing home CTAs and AC-08/AC-09 flows continue to pass, and typecheck/lint/build plus backend pytest/ruff/mypy pass with zero errors.
