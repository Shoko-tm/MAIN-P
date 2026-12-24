# Spec 03 — Authentication (JWT + Cookie/Bearer) & Admin Moderation API

## 1. Goal

Provide secure user registration, login (by email or username), logout, current-user inspection (`/api/v1/auth/*`) using `bcrypt` password hashing and `PyJWT` tokens accepted via either `Authorization: Bearer <token>` header or `access_token` `HttpOnly` cookie, plus role-guarded (`role == "admin"`) CRUD and moderation endpoints (`/api/v1/admin/tasks*`) for managing `draft` and `verified` FIPI tasks.

---

## 2. API Contracts

### 2.1 Auth Endpoints (`/api/v1/auth`)

#### `POST /api/v1/auth/register`
- **Request:** `{ "email": "student@example.com", "username": "ivan_ege", "password": "secretpassword" }`
  - Validation: valid email format, `username` 3..50 chars, `password` >= 6 chars.
- **Success (`201 Created`):** Sets `HttpOnly` cookie `access_token` and returns:
```json
{
  "access_token": "<jwt>",
  "token_type": "bearer",
  "user": {
    "id": 2,
    "email": "student@example.com",
    "username": "ivan_ege",
    "role": "student"
  }
}
```
- **Errors:** `409 Conflict` if `email` or `username` already exists; `422 Unprocessable Entity` on invalid payload.

#### `POST /api/v1/auth/login`
- **Request:** `{ "login": "ivan_ege", "password": "secretpassword" }` (`login` matches `email` case-insensitively or `username`).
- **Success (`200 OK`):** Sets `HttpOnly` cookie `access_token` and returns `{ "access_token", "token_type": "bearer", "user": { "id", "email", "username", "role" } }`.
- **Errors:** `401 Unauthorized` on wrong login or password.

#### `POST /api/v1/auth/logout`
- **Success (`200 OK`):** Deletes `access_token` cookie and returns `{ "ok": true }`.

#### `GET /api/v1/auth/me`
- **Auth:** `Authorization: Bearer <jwt>` header (takes precedence) OR `access_token` cookie.
- **Success (`200 OK`):** `{ "id": 2, "email": "...", "username": "...", "role": "student" }`.
- **Errors:** `401 Unauthorized` if missing, expired, or invalid token.

### 2.2 Admin Task Moderation Endpoints (`/api/v1/admin/tasks`)

All `/api/v1/admin/*` endpoints require an authenticated user with `role == "admin"` (`401` if unauthenticated, `403` if `role != "admin"`).

#### `GET /api/v1/admin/tasks`
- **Query Params:** `subject` (optional slug), `status` (optional `"draft"` \| `"verified"`), `kim_number` (optional int), `q` (optional search string), `page` (default `1`), `page_size` (default `20`, max `100`).
- **Success (`200 OK`):** `{ "items": [AdminTaskItem], "total": int, "page": int, "page_size": int }` where `AdminTaskItem` includes all `TaskBankItem` fields plus `"status": "draft" | "verified"` and `"created_at"`.

#### `POST /api/v1/admin/tasks`
- **Request:**
```json
{
  "fipi_id": "MATH_CUSTOM_01",
  "subject_slug": "math_prof",
  "topic_id": null,
  "kim_number": 1,
  "part": 1,
  "answer_type": "number",
  "max_primary_score": 1,
  "difficulty": "basic",
  "condition_text": "Найдите корень уравнения $2x = 10$.",
  "images": [],
  "short_answer": "5",
  "solution_text": "Разделим обе части на $2$: $x = 5$.",
  "grading_criteria": [],
  "status": "draft"
}
```
- **Success (`201 Created`):** `AdminTaskItem`. (`409` on duplicate `fipi_id`, `404` on unknown `subject_slug`).

#### `PATCH /api/v1/admin/tasks/{task_id}`
- **Request:** Partial update of any editable task fields (`kim_number`, `part`, `answer_type`, `max_primary_score`, `difficulty`, `topic_id`, `condition_text`, `images`, `short_answer`, `solution_text`, `grading_criteria`, `status`).
- **Success (`200 OK`):** Updated `AdminTaskItem` (`404` if not found).

#### `POST /api/v1/admin/tasks/{task_id}/verify`
- **Success (`200 OK`):** Sets `status = "verified"` and returns updated `AdminTaskItem` (`404` if not found).

#### `DELETE /api/v1/admin/tasks/{task_id}`
- **Success (`200 OK`):** Deletes task and returns `{ "ok": true }` (`404` if not found).

---

## 3. Edge Cases

1. **Dual Token Transport:** Browser clients using `localStorage` pass `Authorization: Bearer <token>`, while cookie-based sessions pass `access_token` cookie; if an invalid cookie exists alongside a valid `Authorization` header, the valid `Authorization` header succeeds.
2. **Case-Insensitive Email Login:** Registering `Student@Example.com` normalizes/matches `student@example.com` on login.
3. **Draft Visibility Isolation:** Tasks created with `status = "draft"` appear in `GET /api/v1/admin/tasks?status=draft` and NEVER appear in public `GET /api/v1/tasks` until verified.

---

## 4. Acceptance Criteria

1. **AC-01 (Register, Login & Me):** Given a new user payload, when `POST /api/v1/auth/register` is called, then `201` is returned with a valid JWT and `"role": "student"`, duplicate email/username returns `409`, `POST /api/v1/auth/login` works with either email or username, and `GET /api/v1/auth/me` succeeds via Bearer header or cookie and returns `401` after logout/without token.
2. **AC-02 (Admin RBAC Enforcement):** Given an unauthenticated client and a `"student"` client, when either requests `/api/v1/admin/tasks`, then statuses are `401` and `403` respectively.
3. **AC-03 (Admin Task CRUD & Verification Lifecycle):** Given an authenticated `"admin"`, when they create a `"draft"` task via `POST /api/v1/admin/tasks`, update it via `PATCH`, verify it via `POST .../verify`, and delete a task via `DELETE`, then each operation persists to SQLite and returns the expected schema and status codes.
