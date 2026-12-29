# Spec 06 — FIPI Open Bank Scraper, 3-Tier OpenAI-Compatible LLM Auto-Labeler & SQLite Importer

## 1. Goal

Provide a modular, offline-first data pipeline (`backend/tools/fipi_pipeline/`) and CLI (`python -m tools.fipi_pipeline`) that:
1. Scrapes EGE tasks for `math_prof` and `physics` from `os.fipi.ru` (`ege.fipi.ru/bank`), mirrors all embedded task images locally into `backend/static/fipi_images/<subject_slug>/<filename>`, rewrites image URLs for 100% offline serving, enforces polite rate limits, and cleanly halts on anti-bot/CAPTCHA or `403`/`429` responses while saving resumable JSONL checkpoints (`data/raw/<subject_slug>_raw.jsonl`).
2. Auto-labels raw FIPI tasks via a 3-tier OpenAI-compatible LLM pipeline (`LLM_MODEL`, `LLM_VISION_MODEL`, `LLM_HARD_MODEL`), automatically encoding local images as base64 `image_url` blocks for multimodal tasks, stripping `<think>...</think>` reasoning tags, strictly validating structured output via Pydantic (`LabeledTaskRecord`), and persisting resumable JSONL checkpoints (`data/labeled/<subject_slug>_labeled.jsonl`) under a mandatory `--max-tasks` budget cap.
3. Idempotently imports labeled JSONL records into the SQLite database (`subjects`, `topics`, `tasks` tables matching Spec 01 DDL without tight coupling to `app/` internals), with configurable auto-verification threshold (`--verify-above-confidence`).

---

## 2. Data Models, Schemas & CLI Contracts

### 2.1 Supported Subject Slugs
- `"math_prof"` — Профильная математика (KIM numbers `1..19`, Part 1: `1..12`, Part 2: `13..19`, max primary score `32`, duration `235` min)
- `"physics"` — Физика (KIM numbers `1..26`, Part 1: `1..20`, Part 2: `21..26`, max primary score `45`, duration `235` min)

### 2.2 Pydantic Data Contracts (`tools/fipi_pipeline/schemas.py`)

#### `ScrapedTaskRecord`
```json
{
  "fipi_id": "4A9B1C",
  "subject_slug": "math_prof",
  "kes_code": "1.2",
  "topic_title": "Логарифмические уравнения",
  "condition_text": "<p>Найдите корень уравнения...</p><img src=\"/static/fipi_images/math_prof/4A9B1C_1.png\" />",
  "images": ["/static/fipi_images/math_prof/4A9B1C_1.png"],
  "source_url": "https://os.fipi.ru/tasks/math_prof/4A9B1C"
}
```
- `fipi_id`: `str` (non-empty, trimmed)
- `subject_slug`: `Literal["math_prof", "physics"]`
- `kes_code`: `str` (default `""` if missing in raw HTML, trimmed)
- `topic_title`: `str` (default `""` if missing in raw HTML, trimmed)
- `condition_text`: `str` (non-empty HTML/MathML/LaTeX task text with rewritten local `/static/fipi_images/<subject_slug>/<filename>` image `src` attributes)
- `images`: `list[str]` (rewritten `/static/fipi_images/<subject_slug>/<filename>` URLs)
- `source_url`: `str | None` (default `None`)

#### `GradingCriterion`
- `score`: `int` (`>= 0`, `<= 4`)
- `description`: `str` (non-empty)

#### `LabeledTaskRecord`
```json
{
  "fipi_id": "4A9B1C",
  "subject_slug": "math_prof",
  "kes_code": "1.2",
  "topic_title": "Логарифмические уравнения",
  "kim_number": 6,
  "part": 1,
  "answer_type": "number",
  "max_primary_score": 1,
  "difficulty": "basic",
  "condition_text": "Найдите корень уравнения $\\log_2(x + 3) = 4$.",
  "images": [],
  "short_answer": "13",
  "solution_text": "По определению логарифма $x + 3 = 2^4 = 16$, откуда $x = 13$.",
  "grading_criteria": [],
  "confidence": 0.96
}
```
- `fipi_id`: `str` (non-empty)
- `subject_slug`: `Literal["math_prof", "physics"]`
- `kes_code`: `str` (non-empty)
- `topic_title`: `str` (non-empty)
- `kim_number`: `int` — validated against `subject_slug`: `1..19` for `"math_prof"`, `1..26` for `"physics"`
- `part`: `Literal[1, 2]`
- `answer_type`: `Literal["number", "seq_ordered", "seq_unordered", "extended"]`
- `max_primary_score`: `int` (`1..4`)
- `difficulty`: `Literal["basic", "medium", "high"]`
- `condition_text`: `str` (non-empty)
- `images`: `list[str]` (default `[]`)
- `short_answer`: `str | None` (default `None`; normalized for Part 1 if present)
- `solution_text`: `str | None` (default `None`)
- `grading_criteria`: `list[GradingCriterion]` (default `[]`)
- `confidence`: `float` (`0.0 <= confidence <= 1.0`)

#### `LabelerConfig`
Loaded from environment variables and optional `.env` file:
- `llm_base_url`: `LLM_BASE_URL` (default `"https://api.openai.com/v1"`)
- `llm_api_key`: `LLM_API_KEY` (required when running live labeling)
- `llm_model`: `LLM_MODEL` (default `"deepseek-v4-pro"`)
- `llm_vision_model`: `LLM_VISION_MODEL` (default `"gemini-3.8-flash"`)
- `llm_hard_model`: `LLM_HARD_MODEL` (default `"gpt-6.1-sol"`)
- `llm_disable_thinking`: `LLM_DISABLE_THINKING` (default `False`; when `True`, sends `chat_template_kwargs: {"enable_thinking": false}` for OpenAI-compatible reasoning gateways like NVIDIA NIM)

#### `ImportSummary`
- `inserted_tasks`: `int`
- `updated_tasks`: `int`
- `upserted_topics`: `int`
- `verified_tasks`: `int`
- `draft_tasks`: `int`

### 2.3 LLM Routing & Response Parsing Contract (`tools/fipi_pipeline/labeler.py`)
- **Endpoint:** `POST {LLM_BASE_URL.rstrip('/')}/chat/completions` with `Authorization: Bearer {LLM_API_KEY}`.
- **Tier 1 (Multimodal Vision Routing):** If `record.images` is non-empty, locate the mirrored local image file(s) under `static_root` (`backend/static/fipi_images/...`), encode as `data:image/<ext>;base64,<b64>`, send a multimodal `messages` user content array (`[{"type": "text", ...}, {"type": "image_url", "image_url": {"url": "data:image/png;base64,..."}}]`), and route to `LLM_VISION_MODEL`.
- **Tier 2 (Standard Text Routing):** If `record.images` is empty, send plain text user content and route to `LLM_MODEL`.
- **Tier 3 (Hard / Low-Confidence Recheck):** When `recheck_hard=True` (`--recheck-hard`) AND the first-pass `LabeledTaskRecord` has `part == 2` OR `confidence < 0.85`, execute a verification/refinement pass routed to `LLM_HARD_MODEL` (preserving multimodal blocks if images exist, or passing the first-pass draft + raw task text) and return the refined `LabeledTaskRecord`.
- **Reasoning Tag & Fence Stripping:** Before `json.loads`, strip `<think>...</think>` blocks (case-insensitive, multiline) and optional markdown code fences (```` ```json ... ``` ````) so DeepSeek/Qwen reasoning outputs parse reliably.

### 2.4 SQLite Importer Contract (`tools/fipi_pipeline/importer.py`)
- Uses Python standard library `sqlite3` (zero runtime dependency on `app.*` internals) while matching Spec 01's exact DDL for `subjects`, `topics`, and `tasks`.
- Ensures tables `subjects`, `topics`, and `tasks` exist (`CREATE TABLE IF NOT EXISTS` matching Spec 01 columns and constraints) and ensures the target `subject_slug` row exists in `subjects` so importing works both against an already-seeded `data/app.db` and against a fresh SQLite database file.
- **Topic Upsert:** Looks up `(subject_id, kes_code)` in `topics`. If found, updates `title` if changed and reuses `id`; if missing, resolves optional `parent_id` from dot-separated parent `kes_code` prefix (e.g. `"1.2"` -> `"1"` if present for `subject_id`) and inserts the topic.
- **Task Upsert (by `fipi_id`):**
  - Status assignment: if `verify_above_confidence is not None` and `record.confidence >= verify_above_confidence`, `status = "verified"`, else `status = "draft"` (Note: if updating an already `"verified"` task in DB and new status would be `"draft"`, preserve `"verified"` unless explicitly overridden, or update fields idempotently while keeping `fipi_id` unique).
  - Serializes `images` -> `images_json` (`json.dumps(..., ensure_ascii=False)`) and `grading_criteria` -> `grading_criteria_json`.
  - If `fipi_id` does not exist -> `INSERT INTO tasks (...)`; if `fipi_id` already exists -> `UPDATE tasks SET ... WHERE fipi_id = ?` without changing `tasks.id` or creating duplicates.

### 2.5 CLI Subcommands (`python -m tools.fipi_pipeline`)
- `python -m tools.fipi_pipeline --help` — exits `0`, prints available subcommands (`scrape`, `label`, `import-db`, `status`).
- `scrape`:
  - `--subject {math_prof,physics}` (required)
  - `--max-pages INT` (default `5`)
  - `--delay-sec FLOAT` (default `1.5`, minimum polite delay `>= 0.0` in tests, default `1.5` in CLI)
  - `--raw-out PATH` (default `data/raw/<subject>_raw.jsonl`)
  - `--static-dir PATH` (default `static`)
  - `--base-url STR` (default `https://ege.fipi.ru`)
- `label`:
  - `--subject {math_prof,physics}` (required)
  - `--raw-in PATH` (default `data/raw/<subject>_raw.jsonl`)
  - `--labeled-out PATH` (default `data/labeled/<subject>_labeled.jsonl`)
  - `--static-dir PATH` (default `static`)
  - `--max-tasks INT` (default `20`, strict positive cap `>= 1` preventing runaway token spend)
  - `--recheck-hard` (flag, default `False`)
  - `--env-file PATH` (optional `.env` path)
- `import-db`:
  - `--labeled-in PATH` (required or `--subject {math_prof,physics}` resolving `data/labeled/<subject>_labeled.jsonl`)
  - `--db-path PATH` / `--database-url STR` (default `DATABASE_URL` or `data/app.db`)
  - `--verify-above-confidence FLOAT` (optional `0.0..1.0`)
- `status`:
  - `--data-dir PATH` (default `data`)
  - `--db-path PATH` (default `data/app.db`)
  - Prints counts of raw JSONL records, labeled JSONL records, and SQLite tasks (`draft` / `verified`) per subject.

---

## 3. Edge Cases

1. **Anti-Bot / CAPTCHA / Rate-Limit Block (`403` / `429` / Challenge HTML):**
   - If an HTTP response returns status `403` or `429`, or if fetched page HTML contains CAPTCHA / anti-bot challenge markers (e.g., `captcha`, `g-recaptcha`, `cf-turnstile`, `verify you are human`, `доступ ограничен`), the scraper MUST NEVER attempt to solve, click through, or bypass it. It raises/handles `AntiBotDetectedError`, flushes all previously scraped tasks in the checkpoint file intact, logs a clear warning, and halts cleanly.
2. **Checkpoint Resume (Scraper & Labeler):**
   - Both `scrape` and `label` read existing output JSONL lines on startup to build a `seen_fipi_ids: set[str]`. Already processed `fipi_id`s are skipped without re-downloading images or re-calling the LLM API, and new records are appended line-by-line (`flush()` after every record).
3. **Relative & Duplicate Image Paths in FIPI HTML:**
   - FIPI task HTML uses relative URLs like `../docs/EA/12345.png`, `/docs/EA/12345.png`, or `ShowPictureQ. direction`. All `<img src="...">` URLs are resolved against `base_url`, downloaded once into `static/fipi_images/<subject_slug>/<deterministic_filename>`, and rewritten in both `condition_text` and `images` to `/static/fipi_images/<subject_slug>/<deterministic_filename>`.
4. **DeepSeek / Qwen `<think>` Blocks & Malformed JSON Wrappers:**
   - Reasoning models often prepend `<think>\n...\n</think>\n` and wrap JSON in ` ```json ... ``` `. The parser strips `<think>...</think>` and code fences before extracting the JSON object and validating with `LabeledTaskRecord`.
5. **KIM Number Out-of-Range Validation:**
   - `kim_number=22` is valid for `"physics"` (`1..26`) but rejected (`ValidationError`) for `"math_prof"` (`1..19`).
6. **Budget Enforcement (`--max-tasks`):**
   - Even if `raw.jsonl` contains 1,000 tasks, `label` processes at most `max_tasks` newly labeled records in a single invocation.
7. **Idempotent Re-Import & Existing Verified Tasks:**
   - Running `import-db` twice on the same `labeled.jsonl` updates existing `tasks` rows in place by `fipi_id` without creating duplicate `tasks` or `topics` rows.

---

## 4. Acceptance Criteria

1. **AC-01 (HTML Parsing & Offline Image Mirroring):**
   - *Given* a saved FIPI bank HTML page containing multiple task blocks with `fipi_id`, KES topic metadata, math/HTML condition text, and relative `<img src="...">` URLs,
   - *When* the scraper parses the page and fetches images via `httpx`,
   - *Then* images are saved under `<static_dir>/fipi_images/<subject_slug>/<filename>`, every `<img src>` in `condition_text` and every entry in `ScrapedTaskRecord.images` is rewritten to `/static/fipi_images/<subject_slug>/<filename>`, and valid JSONL lines are written to `<subject_slug>_raw.jsonl`.

2. **AC-02 (Scraper Checkpoint Resume):**
   - *Given* an existing `<subject_slug>_raw.jsonl` containing `fipi_id="FIPI001"`,
   - *When* the scraper processes a page containing both `"FIPI001"` and `"FIPI002"`,
   - *Then* `"FIPI001"` is skipped without duplicate JSONL output or redundant image downloads, and only `"FIPI002"` is appended.

3. **AC-03 (Polite Anti-Bot / 403 / 429 Halt):**
   - *Given* a multi-page scrape where page 1 succeeds and page 2 returns HTTP `403`/`429` or an HTML CAPTCHA challenge (`cf-turnstile` / `captcha`),
   - *When* the scraper encounters page 2,
   - *Then* it immediately halts without retrying/bypassing the challenge, and all records scraped from page 1 remain safely persisted in `<subject_slug>_raw.jsonl`.

4. **AC-04 (3-Tier LLM Routing, Multimodal Base64 & `<think>` Stripping):**
   - *Given* two raw tasks — Task A (text-only) and Task B (with a mirrored local PNG image) — and a mocked OpenAI-compatible `/chat/completions` endpoint returning `<think>reasoning...</think>` followed by JSON,
   - *When* the labeler runs with `recheck_hard=True`,
   - *Then* Task A is routed to `LLM_MODEL` with text content, Task B is routed to `LLM_VISION_MODEL` with a `data:image/png;base64,...` `image_url` block, `<think>` tags are stripped cleanly, and if a task has `part == 2` or `confidence < 0.85`, a second refinement call is routed to `LLM_HARD_MODEL`.

5. **AC-05 (Labeler Checkpoint Resume & `--max-tasks` Budget Cap):**
   - *Given* 5 raw tasks in `raw.jsonl` where 1 is already present in `labeled.jsonl` and `max_tasks=2`,
   - *When* the labeler runs,
   - *Then* the already-labeled `fipi_id` is skipped, at most 2 new LLM labeling tasks are executed, and `labeled.jsonl` contains 3 valid `LabeledTaskRecord` lines total.

6. **AC-06 (Strict Schema Validation per Subject):**
   - *Given* a candidate `LabeledTaskRecord` payload,
   - *When* `subject_slug="math_prof"` and `kim_number=20` (or `confidence=1.5`),
   - *Then* Pydantic validation fails with `ValidationError`; whereas `kim_number=25` for `subject_slug="physics"` succeeds.

7. **AC-07 (Idempotent SQLite Upsert & Confidence Auto-Verification):**
   - *Given* a temporary SQLite database and a `labeled.jsonl` file containing tasks with `confidence=0.95` and `confidence=0.70`,
   - *When* `import-db` runs with `--verify-above-confidence 0.90` and is then executed a second time with updated `condition_text` for an existing `fipi_id`,
   - *Then* `subjects`, `topics` (including parent-child KES links when parent KES exists), and `tasks` rows match Spec 01 DDL, high-confidence tasks get `status="verified"` while low-confidence tasks get `status="draft"`, and the second run updates existing `fipi_id` rows in place with zero duplicate rows.

8. **AC-08 (CLI Interface & `--help` Smoke Check):**
   - *Given* the CLI entrypoint `python -m tools.fipi_pipeline`,
   - *When* invoked with `--help`, `import-db`, and `status` against a temporary workspace/SQLite DB,
   - *Then* exit code is `0` and output accurately reports help usage and database/checkpoint counts.

9. **AC-09 (Real `ege.fipi.ru/bank/questions.php` DOM, Sibling KES & `ShowPictureQ` Mirroring):**
   - *Given* the real `ege.fipi.ru/bank/questions.php` HTML layout with `<div class="qblock" id="q<FIPI_ID>">`, condition HTML inside `td.cell_0` (containing `<m:math>` MathML and JS `ShowPictureQ('docs/...')`), and a following sibling `<div class="task-info-content">` containing `КЭС:` metadata,
   - *When* `scrape_fipi_tasks` runs against `https://ege.fipi.ru` using direct `httpx` (no Playwright required for server-rendered `questions.php`),
   - *Then* it requests `https://ege.fipi.ru/bank/questions.php?proj=<PROJ>&page=<page_num-1>`, extracts `fipi_id` without the leading `"q"`, extracts `kes_code`/`topic_title` from the following `div.task-info-content`, isolates `td.cell_0` (excluding `checkform` inputs/scripts), downloads `ShowPictureQ('docs/...')` from `https://ege.fipi.ru/docs/...` into `static/fipi_images/<subject>/`, and replaces the `<script>` tag with `<img src="/static/fipi_images/<subject>/<file>">`!

10. **AC-10 (`answer_unit` Extraction from `table.submit-outblock` & Importer Persistence):**
    - *Given* a physics task block where `table.submit-outblock` contains a short answer unit (e.g. `кПа`, `%`, `мг`, `В`) alongside `<input name="answer">`,
    - *When* `scrape_fipi_tasks` parses it (and skips matching grids like `А Б 1 2 3 4`),
    - *Then* `ScrapedTaskRecord.answer_unit` captures the unit string, `labeler.py` preserves it onto `LabeledTaskRecord.answer_unit`, and `importer.py` persists/updates `tasks.answer_unit` in SQLite (auto-adding the column if upgrading an existing DB).
