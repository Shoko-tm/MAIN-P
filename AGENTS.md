# AGENTS.md — Operating Manual & Engineering Constitution

> **Core Mandate:** This repository strictly enforces **Spec-Driven Development (SDD)** and **Test-Driven Development (TDD)**. Never write implementation code before writing a feature specification in `specs/` and verifying failing automated tests (**RED**).

---

## 1. Environment & Exact Commands (Windows PowerShell 5.1)

- **OS / Shell:** Windows, PowerShell 5.1 (`;` for command sequencing — NEVER use bash `&&` or `||`, `rm -rf`, `head`, `tail`, `grep`).
- **Backend Setup:** `cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt`
- **Backend Tests (Pytest):** `cd backend; .\.venv\Scripts\pytest -q`
- **Backend Lint & Types:** `cd backend; .\.venv\Scripts\ruff check .; .\.venv\Scripts\mypy app`
- **Backend Dev Server:** `cd backend; .\.venv\Scripts\uvicorn app.main:app --reload --port 8000`
- **Frontend Setup:** `cd frontend; npm install`
- **Frontend Tests (Vitest):** `cd frontend; npm run test -- --run`
- **Frontend Typecheck & Lint:** `cd frontend; npm run typecheck; npm run lint`
- **Frontend Build:** `cd frontend; npm run build`
- **FIPI Pipeline CLI:** `cd backend; .\.venv\Scripts\python -m tools.fipi_pipeline --help`

---

## 2. Project Architecture & Tech Stack

- **Backend (`backend/`):** Python 3.15+, FastAPI, SQLAlchemy 2.0 (sync SQLite `data/app.db`), Pydantic v2, JWT auth (`HttpOnly` cookie / Bearer token), `pwdlib`/`bcrypt` password hashing.
- **Data Pipeline (`backend/tools/fipi_pipeline/`):** Playwright + `httpx` scraper for `os.fipi.ru` with JSONL checkpoints, local image mirroring (`backend/static/fipi_images/`), and OpenAI-compatible LLM auto-labeler (configured via `.env`).
- **Frontend (`frontend/`):** React 19, TypeScript (strict mode), Vite, Tailwind CSS, React Router, `KaTeX` (offline-ready math rendering), `qrcode.react` (variant QR sharing).
- **Specifications (`specs/`):** Numbered module specifications (`specs/01-domain-and-db.md`, etc.) acting as the single source of truth.

---

## 3. Mandatory SDD + TDD Execution Loop

Every module, feature, or bugfix MUST execute in these exact 5 phases:

1. **SPEC (`specs/<NN>-<module>.md`):**
   - Before touching tests or source files, create or update the module spec in `specs/`.
   - Every spec MUST define: Goal, Data Models / API Contracts (request/response schemas & status codes), Edge Cases, and numbered **Acceptance Criteria** (`Given / When / Then`).
2. **RED (Write Failing Tests First):**
   - Translate every Acceptance Criterion from the spec into automated tests (`backend/tests/` with `pytest` + isolated in-memory/temp SQLite; `frontend/src/__tests__/` with `Vitest` + Testing Library).
   - Run the test suite and verify that the new tests **FAIL** for the expected reason (missing implementation, not syntax errors).
3. **GREEN (Minimal Core Logic — Full Craft for UI):**
   - For backend, grading, security, database, and data pipelines: write the minimum clean code required to satisfy the spec and make all tests pass (no speculative endpoints, abstractions, or extra dependencies).
   - For frontend UI, layout, and UX polish: specs define **functional contracts**, NOT a ceiling on visual quality. Apply independent design expertise (see Section 6) so screens look intentional and finished — never flat, gray, or barebones.
4. **REFACTOR:**
   - Clean up duplication, improve naming, and modularize while keeping all tests green.
5. **VERIFY:**
   - Run full test suites, typecheckers (`mypy`, `tsc --noEmit`), and linters (`ruff`, `eslint`). A task is NOT done until every check passes with zero errors.

---

## 4. Three-Tier Autonomy Boundaries

### Always Allowed (Autonomous)
- Creating/updating module specs in `specs/` according to the approved implementation plan.
- Writing and running unit, integration, and component tests, linters, and typecheckers.
- Implementing modular backend/frontend code after `SPEC` and `RED` phases are satisfied.
- Improving visual hierarchy, responsive layout, empty/loading states, micro-interactions, and low-risk client-side UX features ("фишки") that elevate the product without changing DB schemas, public APIs, or adding dependencies.

### Ask Human First (Approval Gate)
- Modifying existing database table columns or breaking public REST API contracts outside the active spec.
- Adding any new third-party package not listed in `requirements.txt` or `package.json`.
- Running bulk LLM auto-labeling batches exceeding configured CLI limits (token cost gate).
- Resolving ambiguous product/UX requirements not covered by the spec.

### Never Allowed (Hard Prohibitions)
- **No implementation before failing tests:** Never write production logic first and "backfill" tests later.
- **No test tampering:** Never weaken, skip (`@pytest.mark.skip`, `it.skip`), or alter assertions just to make broken code pass.
- **No fake mocks of core logic:** Use real temporary SQLite databases in backend tests; only mock external network boundaries (`os.fipi.ru`, external LLM HTTP calls).
- **No hardcoded secrets:** Never commit `.env` files, API keys, or JWT secrets.
- **No anti-bot bypassing:** Scraper must use polite rate limits and never attempt to bypass CAPTCHAs or access barriers.

---

## 5. Code Quality & Domain Standards

- **Type Safety:** No implicit `any` in TypeScript; full type annotations on all Python functions and Pydantic schemas.
- **Backend Layers:** Keep FastAPI route handlers thin (`app/api/`) -> delegate domain rules to pure services (`app/services/`) -> isolate DB queries (`app/models/`, repositories).
- **EGE Domain Accuracy:**
  - Always normalize Part 1 user answers (trim spaces, replace `,` with `.`, normalize unicode minus `−` to `-`).
  - Preserve official `fipi_id` and local image paths so the platform works 100% offline during demonstration.
  - Render math expressions exclusively through a sanitized `KaTeX` component supporting inline (`$...$`) and block (`$$...$$`) delimiters plus HTML/images from FIPI.
- **Commits:** Atomic Conventional Commits (`spec(grading): ...`, `test(grading): ...`, `feat(grading): ...`, `fix(bank): ...`).

---

## 6. Design Craft, External References & Product Initiative

Specs guarantee correctness, **not taste**. When building or upgrading UI and user-facing features, treat the spec as a functional floor and bring real product/design judgment:

- **Research Before Designing:** Before major UI work, inspect real-world benchmarks and references (e.g., `profimatika.ru/bank_fipi`, Brilliant, Linear, Readwise, Khan Academy, modern editorial/workbook interfaces) — borrow proven interaction patterns, hierarchy, density, and feedback loops, NOT generic purple-blue AI boilerplate.
- **No Gray "Spec-Minimum" Screens:** Every view must feel cohesive, warm/deliberate, and alive — clear typographic contrast (`PT Serif` display + `Golos Text` UI), tactile active/pressed/hover states, purposeful empty states with clear CTAs, readable spacing, and crisp visual feedback after every user action.
- **One Unified Design System Everywhere:** Never polish only `/` or `/login` while leaving `/bank`, `/builder`, `/v/:code`, `/progress`, `/profile`, or `/admin` on default unstyled Tailwind blues/grays. Reuse semantic CSS tokens (`--surface-*`, `--text-*`, `--accent-*`, `--subject-*`) and shared components consistently across every route.
- **Proactive UX "Фишки" (Value-Add Judgment):** When you spot a genuinely useful pattern from external study platforms (e.g., keyboard shortcuts, smart empty-state presets, inline progress cues, mistake-work loops, clear active filter chips, sticky summary rails, helpful tooltips for domain terms like `КЭС`), propose it briefly or implement it cleanly when it stays within existing API/dependency boundaries.
- **Visual Verification Is Mandatory:** Automated tests (`Vitest`) do not prove a page looks good. After meaningful UI edits, inspect real rendered screenshots across desktop (`1440px`, `1024px`) and mobile (`375px`) for layout breaks, orphaned filter chips, wrapped buttons, dead whitespace, and palette inconsistency — and fix what looks off before finishing.
