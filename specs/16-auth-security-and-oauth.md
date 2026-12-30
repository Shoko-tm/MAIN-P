# Spec 16 — Account Security, Login Audit, Password Reset & Google OAuth

## 1. Goal

Upgrade authentication from basic email/password login to a complete production account-security flow while preserving all existing Spec 03 and Spec 10 contracts:

1. **Per-account brute-force lockout:** lock existing accounts for `LOGIN_LOCKOUT_MINUTES` (default `15`) after `LOGIN_MAX_ATTEMPTS` (default `5`) consecutive failed password logins, returning HTTP `429` with `Retry-After`.
2. **Login audit & unread failed-login alerts:** record login/password/OAuth events (`login_events`), surface unread failed login attempts as a dismissible warning banner in `/profile` and `/admin`, and provide a filterable security log in `/admin`.
3. **Password change & single-use password reset:** allow authenticated password change (rotating `token_version` to revoke old JWTs), public non-enumerating forgot-password flow via SMTP (`smtplib`), and an admin-generated single-use reset link fallback in `/admin`.
4. **Optional Google OAuth 2.0 sign-in:** enabled dynamically via `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), CSRF-protected with HMAC-signed `HttpOnly` `SameSite=Lax` state cookie, refusing unverified emails and refusing automatic email-linking to `admin` accounts.

Zero new third-party dependencies are added (`smtplib`, `hashlib`, `hmac`, `secrets` are stdlib; `httpx` is already in `backend/requirements.txt` and added to `backend/requirements-prod.txt`).

---

## 2. Additive Database Schema

### 2.1 New Columns on `users`
Migrated safely via `_ensure_sqlite_schema_upgrades()` (`PRAGMA table_info(users)` + `ALTER TABLE users ADD COLUMN`):

| Column | Type | Default / Constraint | Purpose |
|---|---|---|---|
| `failed_login_count` | `INTEGER` | `NOT NULL DEFAULT 0` | Consecutive failed password logins |
| `locked_until` | `DATETIME` | `NULL` | UTC timestamp until account unlocks |
| `token_version` | `INTEGER` | `NOT NULL DEFAULT 1` | Incremented on password change/reset to revoke prior JWTs |
| `google_sub` | `VARCHAR(128)` | `NULL` | Google OIDC subject ID; indexed via partial unique index `ix_users_google_sub_unique` (`WHERE google_sub IS NOT NULL`) |

### 2.2 New Table `login_events`
| Column | Type | Constraints |
|---|---|---|
| `id` | `INTEGER` | PK, autoincrement |
| `user_id` | `INTEGER` | FK `users.id ON DELETE CASCADE`, nullable, indexed |
| `identifier_tried` | `VARCHAR(255)` | `NOT NULL` |
| `event_type` | `VARCHAR(32)` | `NOT NULL` (`password_login` \| `google_login` \| `password_reset` \| `password_change`) |
| `success` | `BOOLEAN` | `NOT NULL` |
| `failure_reason` | `VARCHAR(64)` | nullable (`invalid_credentials` \| `account_locked` \| `oauth_error`) |
| `ip_address` | `VARCHAR(64)` | `NOT NULL` |
| `user_agent` | `VARCHAR(300)` | `NOT NULL` |
| `created_at` | `UTCDateTime` | `NOT NULL`, indexed |
| `acknowledged_at` | `UTCDateTime` | nullable |

### 2.3 New Table `password_reset_tokens`
| Column | Type | Constraints |
|---|---|---|
| `id` | `INTEGER` | PK, autoincrement |
| `user_id` | `INTEGER` | FK `users.id ON DELETE CASCADE`, `NOT NULL`, indexed |
| `token_hash` | `VARCHAR(64)` | `NOT NULL`, unique, indexed (SHA-256 hex digest of raw token) |
| `created_by` | `VARCHAR(32)` | `NOT NULL` (`self` \| `admin`) |
| `expires_at` | `UTCDateTime` | `NOT NULL` |
| `used_at` | `UTCDateTime` | nullable |
| `created_at` | `UTCDateTime` | `NOT NULL` |

---

## 3. Configuration (`.env`)

All new variables are optional and default safely:
- `LOGIN_MAX_ATTEMPTS=5`
- `LOGIN_LOCKOUT_MINUTES=15`
- `PASSWORD_RESET_TTL_MINUTES=30`
- `PUBLIC_BASE_URL=http://localhost:5173`
- `SMTP_HOST=`, `SMTP_PORT=587`, `SMTP_USERNAME=`, `SMTP_PASSWORD=`, `SMTP_FROM_EMAIL=`, `SMTP_USE_TLS=true`
- `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=`, `GOOGLE_REDIRECT_URI=`

`smtp_configured` is `True` when `SMTP_HOST` and `SMTP_FROM_EMAIL` are non-empty.
`google_oauth_enabled` is `True` when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are non-empty.

---

## 4. API Contracts

### 4.1 Auth & Account Security (`/api/v1/auth`)
- **`GET /providers`** (public) → `200 { google_enabled: bool, smtp_enabled: bool }`
- **`POST /login`** (public, `"auth"` tier)
  - Unknown login: logs `login_events(user_id=None, success=False, failure_reason="invalid_credentials")` and returns `401`. Never locks non-existent accounts (preserves Spec 10 `test_ac10_2`).
  - Existing user locked (`locked_until > now`): logs `failure_reason="account_locked"`, returns `429` with `Retry-After` header.
  - Existing user wrong password: increments `failed_login_count`; on reaching `login_max_attempts`, sets `locked_until = now + lockout_minutes`, logs `invalid_credentials`, returns `429` with `Retry-After`; otherwise returns `401`.
  - Success: resets `failed_login_count=0`, `locked_until=None`, logs `success=True`, returns `200 AuthTokenResponse` with JWT carrying `"tv": user.token_version` and `has_google`.
- **`GET /security/summary`** (auth) → `200 { unacknowledged_failed_count, recent_failed_events, recent_events, google_linked, locked_until }`
- **`POST /security/acknowledge`** (auth) → marks all unread failed `login_events` for the current user with `acknowledged_at=now`; returns `200 { ok: true, acknowledged_count }`.
- **`POST /change-password`** (auth) → `{ current_password, new_password (8..128) }`
  - Wrong `current_password` → `400`.
  - Success: updates `password_hash`, increments `token_version += 1`, clears lockout, logs `password_change`, sets fresh cookie and returns `200 AuthTokenResponse`. Prior JWTs immediately fail with `401`.
- **`POST /forgot-password`** (public, `"auth"` tier) → `{ email }`
  - Always returns `200 { message: "Если аккаунт с таким email существует, мы отправили инструкцию по сбросу пароля." }` (non-enumerating).
  - Never returns the raw reset token in the HTTP response.
  - When user exists and `smtp_configured`: invalidates older unused tokens for that user, stores SHA-256 hash (`created_by="self"`, TTL `password_reset_ttl_minutes`), sends email via `smtplib`. SMTP errors are logged safely without leaking user existence.
- **`POST /reset-password`** (public, `"auth"` tier) → `{ token, new_password (8..128) }`
  - Invalid / expired / already-used token → `400`.
  - Valid token: updates `password_hash`, sets `used_at=now`, clears lockout, increments `token_version += 1`, logs `password_reset`, returns `200 { ok: true }`.
- **`GET /google/start`** (public)
  - Disabled → `503`.
  - Enabled → sets `HttpOnly` `SameSite=Lax` cookie `oauth_google_state` (`<state>.<hmac_sha256>`, 10 min TTL) and `302` redirects to Google OAuth consent URL.
- **`GET /google/callback?code=&state=&error=`** (public)
  - Validates state cookie against query `state` using HMAC-SHA256 + `hmac.compare_digest`. On missing/invalid state, `error`, missing `email_verified`, or token exchange error → clears state cookie and `302` redirects to `/login?oauth_error=<code>`.
  - Matches user by `google_sub`. If not found by `google_sub` and a verified email matches an existing **non-admin** user, links `google_sub`. If email matches an **admin** account without `google_sub`, refuses auto-link and redirects to `/login?oauth_error=admin_link_required`. Otherwise creates a new `student` user with unique username and random bcrypt hash.
  - Respects `locked_until` (`oauth_error=account_locked`).
  - Logs `google_login` event, sets `HttpOnly` `access_token` cookie, clears state cookie, and `302` redirects to `/admin` (admin) or `/profile?auth=google` (student).

### 4.2 Admin Security Console (`/api/v1/admin/security`, admin only)
- **`GET /login-events?success=&q=&page=&page_size=`** → `{ items, total, page, page_size, total_failed_24h, locked_users_count }`
- **`GET /users?q=`** → `{ items: [{ id, username, email, role, failed_login_count, locked_until, google_linked, created_at }], total }`
- **`POST /users/{user_id}/unlock`** → resets `failed_login_count=0`, `locked_until=None`, returns `200 { ok: true }` (`404` if missing).
- **`POST /users/{user_id}/reset-link`** → invalidates prior unused reset tokens for `user_id`, creates a single-use token (`created_by="admin"`), returns `200 { reset_url, expires_at }` (`404` if missing).

---

## 5. Edge Cases & Security Guarantees

- Existing `users` rows missing new columns must upgrade cleanly on startup without data loss.
- Raw password reset tokens are never stored in the database (only SHA-256 hex digest).
- `POST /api/v1/auth/forgot-password` and `POST /api/v1/auth/reset-password` share the `"auth"` rate-limit tier (10 req / 60s / IP).
- Naive SQLite timestamps are always hydrated/normalized to UTC before comparison.
- Google OAuth must never silently link to an existing `admin` account solely by email.
- Frontend `/api/v1/auth/providers` and `/api/v1/auth/security/summary` degrade gracefully when unavailable or unmocked.

---

## 6. Acceptance Criteria

- **AC-16.1:** Given an existing user, when 5 consecutive wrong passwords are submitted, then the 5th attempt sets `locked_until` and returns `429` with `Retry-After`; subsequent attempts (even with the correct password) remain `429` until unlocked/expired; unknown logins still return `401` up to IP rate-limit; a successful login before lockout resets `failed_login_count` to `0`.
- **AC-16.2:** Given failed and successful login attempts for a user, when the user fetches `GET /api/v1/auth/security/summary`, then unread failed events are returned with `unacknowledged_failed_count`, IP, user-agent, and timestamp; calling `POST /api/v1/auth/security/acknowledge` clears the unread count.
- **AC-16.3:** Given an authenticated user holding JWT `T1`, when the user calls `POST /api/v1/auth/change-password` with valid credentials, then a fresh JWT `T2` is returned and `T1` is immediately rejected with `401` due to incremented `token_version`.
- **AC-16.4:** Given `POST /api/v1/auth/forgot-password`, then both existing and non-existing emails return identical `200` messages without exposing any token; when SMTP is configured and the email exists, a reset email containing a single-use token URL is sent; `POST /api/v1/auth/reset-password` updates the password, clears lockout, revokes old JWTs, and rejects reused or expired tokens with `400`.
- **AC-16.5:** Given an admin, when calling `/api/v1/admin/security/*`, then events/users/24h failure counts load, locked users can be unlocked, and one-time reset links can be generated and consumed; non-admin requests receive `403`.
- **AC-16.6:** Given Google OAuth disabled, `GET /api/v1/auth/google/start` returns `503`. Given Google OAuth enabled, `/start` sets a signed state cookie and redirects to Google; `/callback` rejects bad state (CSRF), creates/links non-admin verified accounts, sets `HttpOnly` auth cookie, redirects to `/profile?auth=google`, and refuses to auto-link an unlinked `admin` account by email.
- **AC-16.7:** Given a legacy SQLite `users` table missing `failed_login_count`, `locked_until`, `token_version`, and `google_sub`, when `_ensure_sqlite_schema_upgrades()` runs, then all 4 columns and partial unique index `ix_users_google_sub_unique` are created without error or data loss.
- **AC-16.8:** In the frontend UI, `/login` renders «Забыли пароль?», displays Google sign-in only when `google_enabled: true`, and displays `?oauth_error=...`; `/forgot-password` and `/reset-password` complete the reset flow; `/profile` displays the unread failed-login warning banner with acknowledge action and a password-change card; `/admin` offers a «Безопасность» tab with KPI summary, failed-login log, unlock button, and one-time reset-link generator.
