# Spec 05 — Variant Constructor, Anti-Cheat Exam Sheet & Two-Stage Attempt Execution

## 1. Goal

Support teacher/student variant construction (`generate-preview`, single-card `swap-task`, `POST /api/v1/variants` with unique 6-char `share_code`), zero-leakage public exam retrieval (`GET /api/v1/variants/{share_code}`), guest and authenticated exam attempts (`POST /api/v1/variants/{share_code}/attempts`), and two-stage EGE grading (`submit-part1` -> `awaiting_self_check` -> `finalize` -> 100-point test score + leaderboard + `task_solves` recording), plus unified SPA static serving on `:8000`.

---

## 2. API Contracts

### 2.1 `POST /api/v1/variants/generate-preview`
- **Request:**
```json
{
  "subject_slug": "math_prof",
  "full_kim": true,
  "counts_by_kim": null,
  "prefer_unsolved": true,
  "exclude_task_ids": []
}
```
  - Either `full_kim = true` (1 task per KIM number `1..N`) OR `counts_by_kim: dict[int | str, int]` (e.g. `{"1": 2, "5": 3}`). If neither is set, defaults to `full_kim = true`.
  - When `prefer_unsolved = true` and user is authenticated, prioritizes tasks not yet marked `is_correct == True` in `task_solves`.
  - If fewer verified tasks exist for a KIM number than requested, returns all available and appends a Russian human-readable message to `warnings`.
- **Response (`200 OK`):** `{ "tasks": [TaskBankItem], "warnings": [] }` (ordered by `kim_number`).

### 2.2 `POST /api/v1/variants/swap-task`
- **Request:**
```json
{
  "subject_slug": "math_prof",
  "kim_number": 5,
  "exclude_task_ids": [12],
  "prefer_unsolved": true
}
```
- **Response (`200 OK`):** `TaskBankItem` (a verified task for `(subject_slug, kim_number)` not in `exclude_task_ids`; `404` if no alternative exists).

### 2.3 `POST /api/v1/variants`
- **Request:**
```json
{
  "subject_slug": "math_prof",
  "title": "Тренировочный вариант ЕГЭ-2026 №1",
  "task_ids": [1, 3, 5],
  "is_full_kim": false,
  "time_limit_min": 235
}
```
  - Generates a unique 6-character uppercase alphanumeric `share_code` (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` or `A-Z0-9`).
  - Sets `author_id = current_user.id` if authenticated, else `None`.
  - Validates `task_ids` is non-empty and all tasks exist & belong to `subject_slug` (`400`/`422` otherwise).
  - Auto-validates `is_full_kim`: true only if requested `is_full_kim == True` AND `task_ids` match the subject's exact KIM structure (`1..N` once each).
- **Response (`201 Created`):**
```json
{
  "id": 1,
  "share_code": "K7P9M2",
  "subject_slug": "math_prof",
  "title": "Тренировочный вариант ЕГЭ-2026 №1",
  "is_full_kim": false,
  "time_limit_min": 235,
  "task_count": 3,
  "max_primary_score": 3,
  "created_at": "2026-12-23T17:10:00Z"
}
```

### 2.4 `GET /api/v1/variants/{share_code}` (CRITICAL ANTI-CHEAT BOUNDARY)
- **Response (`200 OK`):**
```json
{
  "id": 1,
  "share_code": "K7P9M2",
  "subject_slug": "math_prof",
  "subject_title": "Профильная математика",
  "title": "Тренировочный вариант ЕГЭ-2026 №1",
  "author_username": "ivan_ege",
  "is_author": false,
  "is_full_kim": true,
  "time_limit_min": 235,
  "max_primary_score": 32,
  "created_at": "2026-12-23T17:10:00Z",
  "tasks": [
    {
      "id": 1,
      "order_index": 1,
      "fipi_id": "MATH26_01_A",
      "kim_number": 1,
      "part": 1,
      "answer_type": "number",
      "max_primary_score": 1,
      "difficulty": "basic",
      "condition_text": "...",
      "images": []
    }
  ],
  "submissions": [
    {
      "attempt_id": 1,
      "participant_name": "Алексей",
      "is_guest": true,
      "status": "completed",
      "primary_score": 20,
      "max_primary_score": 32,
      "test_score_100": 86,
      "finished_at": "2026-12-23T18:00:00Z"
    }
  ]
}
```
  - **Security Invariant:** Each item in `tasks` MUST NEVER contain `short_answer`, `solution_text`, or `grading_criteria`!
  - `submissions` includes completed (and awaiting_self_check/completed; completed ordered by `primary_score DESC, finished_at ASC`) attempts on this variant.

### 2.5 Two-Stage Attempt Lifecycle
1. **`POST /api/v1/variants/{share_code}/attempts`**
   - **Request:** `{ "guest_name": "Алексей" }` (optional body; if authenticated, uses `current_user.id`; if guest and `guest_name` empty, defaults to `"Гость"`).
   - **Response (`201 Created`):** `{ "attempt_id": 1, "variant_share_code": "K7P9M2", "status": "in_progress", "started_at": "...", "time_limit_min": 235 }`.
2. **`POST /api/v1/attempts/{attempt_id}/submit-part1`**
   - **Request:** `{ "answers": { "1": "12", "13": "Мой черновой ответ" } }` (keys are stringified `task_id`).
   - Grades all Part 1 tasks in the variant immediately and stores `attempt_answers`. Also stores any text notes provided for Part 2 tasks as `user_answer` (default `""`).
   - **Branch A (Variant contains >= 1 Part 2 task):**
     - Transitions attempt `status = "awaiting_self_check"`, updates partial `primary_score`, returns `200`:
       `{ "attempt_id": 1, "status": "awaiting_self_check", "part2_tasks": [{ "task_id", "kim_number", "max_primary_score", "condition_text", "images", "user_answer", "solution_text", "grading_criteria" }], "result": null }`.
   - **Branch B (Variant has NO Part 2 tasks):**
     - Immediately finalizes attempt: `status = "completed"`, `finished_at = now()`, calculates `primary_score` and `test_score_100` (if `is_full_kim`), updates `task_solves` if authenticated, and returns `200`:
       `{ "attempt_id": 1, "status": "completed", "part2_tasks": [], "result": AttemptResult }`.
3. **`POST /api/v1/attempts/{attempt_id}/finalize`**
   - **Request:** `{ "self_scores": { "25": 2, "26": 4 } }` (keys are stringified `task_id` for Part 2 tasks; missing Part 2 tasks default to `0`).
   - Clamps each score via `grade_extended_self_check`, updates `attempt_answers` (`match_status = "self_checked"`), computes total `primary_score`, `max_primary_score`, `test_score_100` (via EGE scale if `variant.is_full_kim` else `None`), sets `status = "completed"`, `finished_at = now()`, updates `task_solves` if authenticated, and returns `200 AttemptResult`.
4. **`GET /api/v1/attempts/{attempt_id}`**
   - **Security Invariant:** Only returns full `AttemptResult` (with `correct_answer`, `solution_text`, `grading_criteria`) once `attempt.status == "completed"` (`400`/`403` if still `"in_progress"` or `"awaiting_self_check"` so students cannot leak Part 1 answers mid-attempt!).

---

## 3. Edge Cases

1. **Idempotent / Invalid State Transitions:** Submitting Part 1 on an already `"completed"` attempt returns `400 Bad Request`. Calling `GET /api/v1/attempts/{id}` while `"in_progress"` returns `400`/`403` without leaking answers.
2. **Case-Insensitive `share_code`:** `GET /api/v1/variants/k7p9m2` normalizes `share_code.upper()` so lowercase URLs work seamlessly.
3. **Single-Port Demo Mode (`app/main.py`):** Serves `/static/*` from `backend/static`, `/api/v1/*` routes, `/docs` Swagger UI, and when `../frontend/dist/index.html` exists, serves frontend assets and SPA `index.html` fallback for non-`/api` / non-`/static` paths.

---

## 4. Acceptance Criteria

1. **AC-01 (Preview Generation & Swap Task):** Given seeded verified tasks, when `POST /api/v1/variants/generate-preview` (`full_kim=true`) is called for `math_prof` and `physics`, then 19 and 26 tasks are returned respectively; calling `POST /api/v1/variants/swap-task` excluding the current task ID returns a different verified task of the same KIM number.
2. **AC-02 (Variant Creation & Zero-Leakage Exam Sheet):** Given a created variant via `POST /api/v1/variants`, when `GET /api/v1/variants/{share_code}` is fetched, then status is `200` and NO task object in `tasks` contains `short_answer`, `solution_text`, or `grading_criteria`.
3. **AC-03 (Part-1-Only Immediate Completion):** Given a variant with only Part 1 tasks, when an attempt is started and `submit-part1` is called, then `status` immediately becomes `"completed"`, `result` contains full graded items, and `test_score_100` is `null` (non-full KIM).
4. **AC-04 (Full-KIM Two-Stage Guest & User Attempt + Leaderboard):** Given a full-KIM `math_prof` (19 tasks) variant, when a guest completes `submit-part1` -> receives `status == "awaiting_self_check"` with `part2_tasks` criteria -> calls `finalize` with `self_scores`, then `status == "completed"`, `test_score_100` matches the official EGE-2026 scale, `GET /api/v1/attempts/{id}` returns the full protocol, and `GET /api/v1/variants/{share_code}` lists the guest in `submissions`.
