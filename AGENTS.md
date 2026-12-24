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
3. **GREEN (Minimal Implementation):**
   - Write the minimum clean production code required to satisfy the spec and make all tests pass.
   - Do not add speculative abstractions, unrequested endpoints, or extra dependencies.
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
