# Spec 01 — Domain Models, SQLite Database, EGE Subject Metadata & Seed Data

## 1. Goal

Establish the SQLAlchemy 2.0 relational schema on SQLite (`DATABASE_URL`, defaulting to `sqlite:///./data/app.db`), application configuration (`pydantic-settings`), idempotent startup database seeding (official EGE-2026 `math_prof` and `physics` subjects, hierarchical KES topic trees, initial admin account, and a rich offline bank of 90+ verified tasks covering at least 2 tasks for every KIM number), and public read-only subject/topic catalog endpoints (`/api/v1/subjects`, `/api/v1/subjects/{slug}/topics`).

---

## 2. Data Models & SQLite Table Schema

All timestamps are stored in UTC (`datetime`). Primary keys are integer auto-increment IDs.

### 2.1 `users`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `email` | `String(255)` | Unique, Not Null, Indexed |
| `username` | `String(100)` | Unique, Not Null, Indexed |
| `password_hash` | `String(255)` | Not Null (bcrypt hash) |
| `role` | `String(20)` | Not Null, default `"student"` (`"student"` \| `"admin"`) |
| `created_at` | `DateTime` | Not Null, default UTC now |

### 2.2 `subjects`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `slug` | `String(50)` | Unique, Not Null (`"math_prof"` \| `"physics"`) |
| `title` | `String(200)` | Not Null (`"Профильная математика"` \| `"Физика"`) |
| `total_kim_tasks` | `Integer` | Not Null (`19` \| `26`) |
| `max_primary_score` | `Integer` | Not Null (`32` \| `45`) |
| `default_duration_min` | `Integer` | Not Null (`235`) |
| `kim_structure_json` | `Text` | Not Null, JSON list of `{ "kim_number": int, "part": int, "answer_type": str, "max_primary_score": int }` |
| `score_scale_json` | `Text` | Not Null, JSON dict mapping primary score string `"0".."max"` -> `0..100` |

### 2.3 `topics`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `subject_id` | `Integer` | FK -> `subjects.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `parent_id` | `Integer` | FK -> `topics.id` (`ON DELETE SET NULL`), Nullable, Indexed |
| `kes_code` | `String(50)` | Not Null |
| `title` | `String(255)` | Not Null |

### 2.4 `tasks`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `fipi_id` | `String(64)` | Unique, Not Null, Indexed |
| `subject_id` | `Integer` | FK -> `subjects.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `topic_id` | `Integer` | FK -> `topics.id` (`ON DELETE SET NULL`), Nullable, Indexed |
| `kim_number` | `Integer` | Not Null, Indexed |
| `part` | `Integer` | Not Null (`1` \| `2`) |
| `answer_type` | `String(30)` | Not Null (`"number"` \| `"seq_ordered"` \| `"seq_unordered"` \| `"extended"`) |
| `max_primary_score` | `Integer` | Not Null (`1..4`) |
| `difficulty` | `String(20)` | Not Null (`"basic"` \| `"medium"` \| `"high"`) |
| `condition_text` | `Text` | Not Null |
| `images_json` | `Text` | Not Null, default `"[]"`, JSON list of image URL strings |
| `short_answer` | `String(255)` | Nullable |
| `answer_unit` | `String(32)` | Nullable (e.g. `"кПа"`, `"кДж"`, `"%"`, `"В"`, `"см"` — displayed beside Part 1 input) |
| `solution_text` | `Text` | Nullable |
| `grading_criteria_json` | `Text` | Not Null, default `"[]"`, JSON list of `{ "score": int, "description": str }` |
| `status` | `String(20)` | Not Null, default `"draft"` (`"draft"` \| `"verified"`), Indexed |
| `created_at` | `DateTime` | Not Null, default UTC now |

### 2.5 `variants`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `share_code` | `String(12)` | Unique, Not Null, Indexed (6-char uppercase alphanumeric) |
| `subject_id` | `Integer` | FK -> `subjects.id` (`ON DELETE CASCADE`), Not Null |
| `author_id` | `Integer` | FK -> `users.id` (`ON DELETE SET NULL`), Nullable |
| `title` | `String(255)` | Not Null |
| `is_full_kim` | `Boolean` | Not Null, default `False` |
| `time_limit_min` | `Integer` | Nullable |
| `created_at` | `DateTime` | Not Null, default UTC now |

### 2.6 `variant_tasks`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `variant_id` | `Integer` | FK -> `variants.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `task_id` | `Integer` | FK -> `tasks.id` (`ON DELETE CASCADE`), Not Null |
| `order_index` | `Integer` | Not Null |

### 2.7 `attempts`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `variant_id` | `Integer` | FK -> `variants.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `user_id` | `Integer` | FK -> `users.id` (`ON DELETE SET NULL`), Nullable, Indexed |
| `guest_name` | `String(120)` | Nullable |
| `status` | `String(30)` | Not Null (`"in_progress"` \| `"awaiting_self_check"` \| `"completed"`) |
| `primary_score` | `Integer` | Not Null, default `0` |
| `max_primary_score` | `Integer` | Not Null, default `0` |
| `test_score_100` | `Integer` | Nullable |
| `started_at` | `DateTime` | Not Null, default UTC now |
| `finished_at` | `DateTime` | Nullable |

### 2.8 `attempt_answers`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `attempt_id` | `Integer` | FK -> `attempts.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `task_id` | `Integer` | FK -> `tasks.id` (`ON DELETE CASCADE`), Not Null |
| `user_answer` | `Text` | Not Null, default `""` |
| `match_status` | `String(30)` | Not Null (`"correct"` \| `"partial"` \| `"wrong"` \| `"self_checked"`) |
| `awarded_primary_score` | `Integer` | Not Null, default `0` |

### 2.9 `task_solves`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `Integer` | Primary Key |
| `user_id` | `Integer` | FK -> `users.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `task_id` | `Integer` | FK -> `tasks.id` (`ON DELETE CASCADE`), Not Null, Indexed |
| `is_correct` | `Boolean` | Not Null |
| `last_answer` | `Text` | Not Null |
| `updated_at` | `DateTime` | Not Null, default UTC now; UniqueConstraint(`user_id`, `task_id`) |

---

## 3. API Contracts

### 3.1 `GET /api/v1/subjects`
- **Status:** `200 OK`
- **Response Body:**
```json
[
  {
    "id": 1,
    "slug": "math_prof",
    "title": "Профильная математика",
    "total_kim_tasks": 19,
    "max_primary_score": 32,
    "default_duration_min": 235,
    "kim_structure": [
      { "kim_number": 1, "part": 1, "answer_type": "number", "max_primary_score": 1 }
    ],
    "score_scale": { "0": 0, "1": 6, "32": 100 }
  }
]
```

### 3.2 `GET /api/v1/subjects/{slug}/topics`
- **Status:** `200 OK` (or `404 Not Found` if `slug` does not exist)
- **Response Body:** Nested tree of root topics (`parent_id == null`) ordered by `kes_code`/`id`, each containing recursive `children`:
```json
[
  {
    "id": 1,
    "kes_code": "1",
    "title": "Алгебра и начала анализа",
    "parent_id": null,
    "children": [
      {
        "id": 2,
        "kes_code": "1.1",
        "title": "Уравнения и неравенства",
        "parent_id": 1,
        "children": []
      }
    ]
  }
]
```

---

## 4. Edge Cases

1. **Idempotent Startup Seeding:** Calling `seed_database(session)` multiple times on an already-seeded database must not duplicate subjects, topics, tasks, or the admin user.
2. **Placeholder `.env` Admin Password:** If `ADMIN_INIT_PASSWORD` is unset or equals placeholder `"replace-with-admin-password"`, fallback cleanly or use the configured string (`admin123` default when unset; if explicitly set in env, hash that exact value; note: default when env variable is missing is `"admin123"`).
3. **Unknown Subject Slug:** `GET /api/v1/subjects/unknown/topics` returns `404` with `{ "detail": "..." }`.
4. **SQLite Directory Auto-Creation:** If `DATABASE_URL` points to `sqlite:///./data/app.db` and `./data/` does not yet exist, engine initialization creates parent directories automatically.

---

## 5. Acceptance Criteria

1. **AC-01 (Schema Creation):** Given a fresh SQLite database, when `Base.metadata.create_all(engine)` runs, then all 9 tables (`users`, `subjects`, `topics`, `tasks`, `variants`, `variant_tasks`, `attempts`, `attempt_answers`, `task_solves`) exist with their specified columns and unique constraints (`users.email`, `users.username`, `subjects.slug`, `tasks.fipi_id`, `variants.share_code`).
2. **AC-02 (Idempotent Seed Coverage):** Given an empty database, when `seed_database(db)` executes, then `math_prof` (19 KIM numbers, max primary 32) and `physics` (26 KIM numbers, max primary 45) exist, an initial admin account exists, nested topic trees exist (>= 6 topics per subject including parent-child nesting), and at least 2 verified tasks exist for EVERY KIM number 1..19 in `math_prof` (>= 38 tasks) and 1..26 in `physics` (>= 52 tasks); running `seed_database(db)` a second time creates 0 duplicate rows.
3. **AC-03 (Subjects Endpoint):** Given a seeded database, when `GET /api/v1/subjects` is requested, then status is `200` and both `math_prof` and `physics` are returned with parsed `kim_structure` lists (lengths 19 and 26) and `score_scale` maps.
4. **AC-04 (Topics Tree Endpoint):** Given a seeded database, when `GET /api/v1/subjects/math_prof/topics` is requested, then status is `200` and a nested tree of root topics with `children` arrays is returned; requesting `/api/v1/subjects/chemistry/topics` returns `404`.
