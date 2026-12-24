# Spec 10 — Security Hardening, L7 Rate Limiting, Input Bounds & Anti-Enumeration

## 1. Goal

Harden the EGE-2026 FIPI FastAPI backend against common web, API, and L7 DoS threats using strictly built-in Python/FastAPI/Starlette/SQLAlchemy primitives (zero new third-party dependencies): production secret enforcement, tiered per-IP sliding-window rate limiting with spoofing-safe proxy IP resolution, streaming request body size capping + strict Pydantic bounds, constant-time `X-Attempt-Token` anti-enumeration authorization on exam attempts, hardened security response headers + HTTPS-aware auth cookies, and WAL-mode SQLite concurrency pragmas.

---

## 2. Configuration & Contracts

### 2.1 Settings (`app/core/config.py`, `.env.example`)
| Env Variable | Field | Default | Notes |
|---|---|---|---|
| `APP_ENV` | `app_env` | `"development"` | `"development"` \| `"production"` |
| `TRUST_CLOUDFLARE_HEADERS` | `trust_cloudflare_headers` | `False` | Only trust `CF-Connecting-IP` / `X-Forwarded-For` / `X-Forwarded-Proto` when direct socket peer is loopback |
| `ENABLE_DOCS` | `enable_docs` | `True` | When `False`, disables `/docs`, `/redoc`, and `/openapi.json` |
| `RATE_LIMIT_ENABLED` | `rate_limit_enabled` | `True` | Enables tiered sliding-window L7 rate limiter middleware |
| `MAX_REQUEST_BODY_BYTES` | `max_request_body_bytes` | `262144` | 256 KB streaming cap enforced by ASGI middleware |

#### `validate_production_settings(cfg: Settings) -> None`
Called during app creation/startup when `cfg.app_env == "production"`. Raises `RuntimeError` if:
- `len(cfg.jwt_secret_key.strip()) < 32`
- `cfg.jwt_secret_key` equals the default dev secret `"ege-fipi-dev-secret-key-change-in-production-2026"` or starts with `"replace-with-"`
- `cfg.effective_admin_password == "admin123"`

### 2.2 Tiered Sliding-Window L7 Rate Limiter (`app/core/rate_limit.py`)
- Thread-safe in-memory sliding-window limiter (`threading.Lock`) with periodic stale-entry pruning and bounded `max_keys` eviction (preventing memory exhaustion under spoofed/distributed IPs).
- **Safe Client IP Extraction:**
  - Direct peer is `request.client.host` (or `"unknown"`).
  - Read `CF-Connecting-IP` (first comma-separated token if valid IP via `ipaddress.ip_address`), else leftmost valid IP from `X-Forwarded-For`, **ONLY** when `trust_cloudflare_headers == True` AND direct peer is loopback (`"127.0.0.1"`, `"::1"`, `"localhost"`).
  - Otherwise always return the direct socket peer IP.
- **Per-IP Tiers (60s rolling window, `/api/*` paths only):**
  - `auth` (`POST /api/v1/auth/login`, `POST /api/v1/auth/register`): **10 req / 60s**
  - `write_heavy` (`POST /api/v1/variants`, `POST /api/v1/variants/{share_code}/attempts`): **20 req / 60s**
  - `interactive` (`POST /api/v1/tasks/{id}/check`, `POST /api/v1/attempts/{id}/submit-part1`, `POST /api/v1/attempts/{id}/finalize`, `POST /api/v1/variants/generate-preview`, `POST /api/v1/variants/swap-task`): **60 req / 60s**
  - `general` (all other `/api/*` requests): **180 req / 60s**
- **Limit Exceeded Response:** `HTTP 429 Too Many Requests`
  - Header: `Retry-After: <seconds >= 1>`
  - Body: `{ "detail": "Слишком много запросов. Повторите попытку позже." }`
- Each `create_app()` instantiates an isolated limiter unless explicitly disabled, so test suites never leak counters across tests.

### 2.3 Streaming Body Size Cap & Pydantic Input Bounds
- **ASGI Middleware (`RequestSizeLimitMiddleware`):**
  - Rejects any request whose declared `Content-Length` header exceeds `max_request_body_bytes` OR whose actual streamed request body chunks exceed `max_request_body_bytes` (works even without `Content-Length` / chunked encoding).
  - Returns `HTTP 413 Payload Too Large`:
    `{ "detail": "Размер запроса превышает допустимый лимит (256 КБ)." }`
- **Pydantic & Query Bounds:**
  - `VariantCreateRequest.task_ids`: `min_length=1`, `max_length=60`
  - `GeneratePreviewRequest.counts_by_kim`: max `30` keys, each value `0..10`, total sum `<= 60`
  - `GeneratePreviewRequest.exclude_task_ids`: `max_length=100`
  - `StartAttemptRequest.guest_name`: `max_length=80`
  - `SubmitPart1Request.answers`: max `60` keys, each value `max_length=120`
  - `FinalizeAttemptRequest.self_scores`: max `60` keys
  - `TaskCheckRequest.answer`: `max_length=120`
  - `GET /api/v1/tasks` query `q`: `max_length=120`

### 2.4 Anti-Enumeration `X-Attempt-Token`
- **Database Column:** `attempts.access_token VARCHAR(64)` (nullable for backwards compatibility with legacy rows), migrated safely via `ALTER TABLE attempts ADD COLUMN access_token VARCHAR(64)` in `_ensure_sqlite_schema_upgrades()`.
- **`POST /api/v1/variants/{share_code}/attempts`:**
  - Generates `attempt_token = secrets.token_urlsafe(24)` and stores it in `Attempt.access_token`.
  - Returns `{ attempt_id, attempt_token, variant_share_code, status: "in_progress", started_at, time_limit_min }`.
- **Verification (`hmac.compare_digest`):**
  - `POST /api/v1/attempts/{attempt_id}/submit-part1`: requires valid `X-Attempt-Token` header; otherwise `403 Forbidden` `{ "detail": "Недействительный токен попытки" }`.
  - `POST /api/v1/attempts/{attempt_id}/finalize`: requires valid `X-Attempt-Token` header; otherwise `403 Forbidden` `{ "detail": "Недействительный токен попытки" }`.
  - `GET /api/v1/attempts/{attempt_id}`: allows access if ANY of the following holds:
    1. Valid `X-Attempt-Token` header matches `attempt.access_token` (constant-time).
    2. Authenticated user is the attempt owner (`attempt.user_id is not None and current_user.id == attempt.user_id`).
    3. Authenticated user is the variant author (`variant.author_id is not None and current_user.id == variant.author_id`).
    4. Authenticated user has `role == "admin"`.
    Otherwise returns `403 Forbidden` `{ "detail": "Недействительный токен попытки" }`.

### 2.5 Security Headers & Secure Cookie
- **Response Headers (attached to all HTTP responses):**
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - `Content-Security-Policy`:
    - App/API routes: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`
    - Swagger/ReDoc UI routes (`/docs`, `/redoc`, `/openapi.json`) when `enable_docs=True`: relaxed only where FastAPI Swagger UI requires CDN/inline script assets.
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `app_env == "production"` OR request scheme is `"https"` OR (`trust_cloudflare_headers == True`, socket peer is loopback, and `X-Forwarded-Proto` is `"https"`).
- **Auth Cookie (`_set_auth_cookie`):**
  - Sets `secure=True` when `settings.app_env == "production"`, request scheme is `"https"`, OR (`settings.trust_cloudflare_headers` is `True`, direct peer is loopback, and `X-Forwarded-Proto` == `"https"`).

### 2.6 SQLite Concurrency Hardening (`app/db/session.py`)
- For file-backed SQLite databases (i.e. NOT `:memory:`):
  - `PRAGMA foreign_keys=ON`
  - `PRAGMA journal_mode=WAL`
  - `PRAGMA synchronous=NORMAL`
  - `PRAGMA busy_timeout=5000`
- For `:memory:` SQLite, execute `PRAGMA foreign_keys=ON` and `PRAGMA busy_timeout=5000`.

---

## 3. Edge Cases

1. **Spoofed `CF-Connecting-IP` from Non-Loopback Peer:** Even when `trust_cloudflare_headers=True`, a request whose `client.host` is e.g. `203.0.113.5` cannot spoof its IP via `CF-Connecting-IP` or `X-Forwarded-For`.
2. **Invalid `CF-Connecting-IP` Value:** Non-IP strings in proxy headers are ignored and fall back safely to the direct socket peer IP.
3. **Chunked Transfer Without `Content-Length`:** Streaming byte counter inside `RequestSizeLimitMiddleware` rejects oversized bodies with `413` before the endpoint reads them into memory.
4. **Bounded Limiter Memory:** When unique tracked keys exceed `max_keys`, expired buckets are pruned and oldest keys evicted so memory remains strictly bounded.
5. **Legacy Attempt Without `access_token`:** An attempt row with `access_token=None` never matches an empty/missing `X-Attempt-Token` header; authenticated owner, variant author, or admin can still read the completed protocol.
6. **Attempt Access Check Before Completion:** Unauthorized callers receive `403 Forbidden` on `GET /api/v1/attempts/{id}` without leaking whether the attempt is completed or its contents.
7. **Draft/Session Extension Boundary (see Spec 11):** `POST /attempts/{id}/draft` and `GET /attempts/{id}/session` additionally accept the authenticated attempt owner (never merely variant author), and `/session` returns the attempt's token only to that proven token holder or account owner so Spec 10 token-bound `submit-part1`/`finalize` remain unchanged.

---

## 4. Acceptance Criteria

1. **AC-10.1 (Production Secret Guard & Docs Toggle):** Given `app_env="production"`, when `validate_production_settings` runs with a short/default/placeholder JWT secret OR `admin123` password, then `RuntimeError` is raised; with a strong >=32-char secret and non-default admin password it passes. When `enable_docs=False`, `/docs`, `/redoc`, and `/openapi.json` return `404`.
2. **AC-10.2 (Tiered Sliding-Window Rate Limiter & Safe IP Extraction):** Given `rate_limit_enabled=True`, when an IP sends 11 `POST /api/v1/auth/login` requests within 60s, then request 11 returns `429` with `Retry-After` and Russian `detail`; spoofed `CF-Connecting-IP` headers are ignored when `trust_cloudflare_headers=False` or when peer is non-loopback, and honored only when `trust_cloudflare_headers=True` with loopback peer. `max_keys` bounds stored key count.
3. **AC-10.3 (Request Body Size Cap & Pydantic Input Bounds):** Given `max_request_body_bytes=262144`, when a request exceeds 256 KB (both with `Content-Length` and chunked/streamed without `Content-Length`), then `413` is returned; oversized `task_ids` (>60), `counts_by_kim` (sum >60 or >30 keys or val >10), `exclude_task_ids` (>100), `guest_name` (>80), `answers` (>60 keys or value >120 chars), `self_scores` (>60 keys), `TaskCheckRequest.answer` (>120 chars), and `GET /api/v1/tasks?q=` (>120 chars) all return `422`.
4. **AC-10.4 (Anti-Enumeration `X-Attempt-Token`):** Given a newly started attempt returning `attempt_token`, when `submit-part1`, `finalize`, or `GET /api/v1/attempts/{id}` is called without `X-Attempt-Token` or with a wrong token, then `403` is returned; with the valid `X-Attempt-Token` all three succeed; `GET /api/v1/attempts/{id}` also succeeds without the token for the authenticated attempt owner, variant author, or admin, and returns `403` for another student.
5. **AC-10.5 (Security Headers & Secure Cookie):** Given any API/app response, headers `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and strict `Content-Security-Policy` (without `unsafe-inline`/`unsafe-eval` in `script-src`) are present; `HSTS` and `Secure` cookie flag are enabled in production / trusted HTTPS and omitted in plain local HTTP dev.
6. **AC-10.6 (SQLite WAL & Concurrency Pragmas + Additive Migration):** Given a file-backed SQLite database, on connection `journal_mode=wal`, `busy_timeout=5000`, `synchronous=NORMAL` (`1`), and `foreign_keys=1` are active; `_ensure_sqlite_schema_upgrades()` safely adds `attempts.access_token` to a pre-existing `attempts` table lacking that column.
