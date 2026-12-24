# Spec 04 — Public FIPI Task Bank Filtering, Standalone Answer Check & Personal Mastery Stats

## 1. Goal

Expose the public verified FIPI task catalog (`GET /api/v1/tasks`) with multi-KIM, hierarchical topic (parent + descendants), difficulty, full-text/FIPI-ID search, and personal solve-status filtering; provide standalone single-task verification (`POST /api/v1/tasks/{task_id}/check`) recording authenticated student progress into `task_solves`; and compute per-KIM personal mastery statistics (`GET /api/v1/stats/me`).

---

## 2. API Contracts

### 2.1 `GET /api/v1/tasks`
- **Query Parameters:**
  - `subject`: optional subject slug (`"math_prof"` \| `"physics"`).
  - `kim_numbers`: optional comma-separated integers (e.g. `"1,5,12"`) or repeated query parameters.
  - `topic_id`: optional integer; matches tasks assigned to `topic_id` OR any of its descendant topics in the topic tree.
  - `difficulty`: optional comma-separated difficulty levels (`"basic"`, `"medium"`, `"high"`).
  - `solve_status`: optional `"all"` \| `"unsolved"` \| `"solved"` \| `"correct"` \| `"wrong"` (if unauthenticated, `"unsolved"` matches all tasks while `"solved"`/`"wrong"` return 0 items).
  - `q`: optional search query matching `fipi_id` or `condition_text` case-insensitively.
  - `page`: integer `>= 1` (default `1`).
  - `page_size`: integer `1..100` (default `20`).
- **Filtering Rule:** ONLY tasks with `status == "verified"` are returned.
- **Response (`200 OK`):**
```json
{
  "items": [
    {
      "id": 1,
      "fipi_id": "MATH26_01_A",
      "subject_slug": "math_prof",
      "topic": { "id": 2, "kes_code": "6.1", "title": "Планиметрия" },
      "kim_number": 1,
      "part": 1,
      "answer_type": "number",
      "max_primary_score": 1,
      "difficulty": "basic",
      "condition_text": "...",
      "images": [],
      "short_answer": "12",
      "solution_text": "...",
      "grading_criteria": [],
      "user_solve_status": "unsolved"
    }
  ],
  "total": 38,
  "page": 1,
  "page_size": 20
}
```
  - `user_solve_status`: `"unsolved"` (default when unauthenticated or no `task_solves` row), `"solved"` (`task_solves.is_correct == True`), or `"wrong"` (`task_solves.is_correct == False`).

### 2.2 `POST /api/v1/tasks/{task_id}/check`
- **Request:** `{ "answer": "-0,5" }`
- **Behavior:**
  - Looks up verified task (`404` if missing or not verified).
  - For Part 1 tasks (`number`, `seq_ordered`, `seq_unordered`), runs `grade_part1_answer`. For Part 2 (`extended`), if checked standalone, compares normalized `short_answer` if present or returns `awarded_primary_score = 0, match_status = "self_checked"`.
  - If user is authenticated, upserts `(user_id, task_id)` in `task_solves` with `is_correct = grade.is_correct`, `last_answer = answer`, `updated_at = now()`.
- **Response (`200 OK`):**
```json
{
  "is_correct": true,
  "match_status": "correct",
  "awarded_primary_score": 1,
  "max_primary_score": 1,
  "correct_answer": "-0.5",
  "solution_text": "..."
}
```

### 2.3 `GET /api/v1/stats/me?subject=math_prof`
- **Auth:** Required (`401` if unauthenticated).
- **Query Params:** `subject` (default `"math_prof"`).
- **Response (`200 OK`):**
```json
{
  "subject_slug": "math_prof",
  "total_solved": 5,
  "total_correct": 4,
  "accuracy_pct": 80.0,
  "by_kim": [
    {
      "kim_number": 1,
      "part": 1,
      "attempted": 2,
      "correct": 2,
      "accuracy_pct": 100.0
    }
  ],
  "recent_attempts": [
    {
      "attempt_id": 1,
      "variant_share_code": "AB12CD",
      "variant_title": "Тренировочный вариант №1",
      "status": "completed",
      "primary_score": 15,
      "max_primary_score": 32,
      "test_score_100": 76,
      "started_at": "2026-12-23T17:00:00Z",
      "finished_at": "2026-12-23T18:00:00Z"
    }
  ],
  "my_variants": [
    {
      "id": 1,
      "share_code": "AB12CD",
      "subject_slug": "math_prof",
      "title": "Тренировочный вариант №1",
      "is_full_kim": true,
      "task_count": 19,
      "submissions_count": 3,
      "created_at": "2026-12-23T16:50:00Z"
    }
  ]
}
```
  - `by_kim` contains an entry for every official KIM number of the subject (`1..19` or `1..26`), aggregating distinct tasks solved by the user (from `task_solves`, updated both by standalone task checks and completed variant attempts).

---

## 3. Edge Cases

1. **Parent Topic Recursive Filtering:** Filtering by a root `topic_id` returns tasks linked directly to that root topic as well as tasks linked to its child/grandchild subtopics.
2. **Draft Task Exclusion:** Draft tasks never leak into `GET /api/v1/tasks` or `POST /api/v1/tasks/{id}/check`.
3. **Zero Attempts Division:** When `attempted == 0`, `accuracy_pct` is `0.0` (never `NaN` or division-by-zero).

---

## 4. Acceptance Criteria

1. **AC-01 (Multi-Filter Bank Query):** Given seeded verified tasks and an additional `draft` task, when `GET /api/v1/tasks` is queried with `subject`, `kim_numbers=1,5`, `topic_id` (parent), `difficulty`, and `q`, then only matching `"verified"` tasks are returned with accurate `total` pagination metadata.
2. **AC-02 (Standalone Check & Solve Tracking):** Given an authenticated student, when `POST /api/v1/tasks/{id}/check` is called with a wrong answer and then with a normalized correct answer (e.g. comma decimal), then `task_solves` reflects `"wrong"` and subsequently `"solved"`, and `GET /api/v1/tasks?solve_status=solved` filters accordingly.
3. **AC-03 (Personal Mastery Stats):** Given an authenticated student with recorded `task_solves`, variants, and attempts, when `GET /api/v1/stats/me?subject=math_prof` is requested, then `200` is returned with `total_solved`, `total_correct`, `accuracy_pct`, all 19 `by_kim` entries, `recent_attempts`, and `my_variants`.
