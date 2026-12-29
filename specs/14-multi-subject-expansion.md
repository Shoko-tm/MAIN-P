# Spec 14 — Multi-Subject Architecture & Expansion (`math_base`, `russian`, `informatics`)

## 1. Goal

Replace hardcoded 2-subject assumptions (`math_prof`, `physics`) across the backend, FIPI data pipeline, and frontend with a unified, data-driven Subject Registry, and add three full EGE-2026 subjects:
- **`math_base`** — Математика (базовый уровень): 21 tasks, Part 1 only, 180 min, 5-point school grade scale (`grade_5`).
- **`russian`** — Русский язык: 27 tasks, 210 min, 50 primary points → 100-point test scale, textual short answers with synonyms (`text`), 5-position partial-credit sequences (№8, №22), and Part 2 essay (№27, up to 22 primary points).
- **`informatics`** — Информатика (КЕГЭ): 27 tasks, Part 1 auto-graded only, 235 min, 29 primary points → 100-point test scale, multi-number answers (`multi_number`) with partial credit on №26–27, and offline downloadable task attachments (`attachments_json`).

---

## 2. Domain Models, Database & API Contracts

### 2.1 Subject Registry (`backend/app/core/ege_specs.py`)
`AnswerType = Literal["number", "seq_ordered", "seq_unordered", "text", "multi_number", "extended"]`
`ScaleType = Literal["test_100", "grade_5"]`

`SubjectSpec` fields:
- `slug: str`
- `title: str`
- `total_kim_tasks: int`
- `max_primary_score: int`
- `default_duration_min: int`
- `kim_structure: tuple[KimSlotSpec, ...]`
- `score_scale: dict[int, int]`
- `scale_type: ScaleType = "test_100"`
- `fipi_project_id: str | None = None`
- `labeler_kim_guide: str = ""`

Official FIPI EGE-2026 Subject Specifications:
1. **`math_prof`** (`proj=AC437B34557F88EA4115D2F374B0A07B`): 19 tasks, 32 pts, 235 min, `test_100` (unchanged).
2. **`physics`** (`proj=BA1F39653304A5B041B656915DC36B38`): 26 tasks, 45 pts, 235 min, `test_100` (unchanged).
3. **`math_base`** (`proj=E040A72A1A3DABA14C90C97E0B6EE7DC`):
   - 21 tasks, all Part 1, 1 primary pt each, `max_primary_score=21`, `default_duration_min=180`, `scale_type="grade_5"`.
   - `seq_ordered` (1 pt): `2, 7, 14, 17`; `seq_unordered` (1 pt): `18`; `number` (1 pt): all remaining (`1, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 16, 19, 20, 21`).
   - Official 5-point scale: `0..6 -> 2`, `7..11 -> 3`, `12..16 -> 4`, `17..21 -> 5`.
4. **`russian`** (`proj=AF0ED3F2557F8FFC4C06F80B6803FD26`):
   - 27 tasks, `max_primary_score=50`, `default_duration_min=210`, `scale_type="test_100"`.
   - Part 1 (`1..26`, 28 primary pts):
     - `text` (1 pt): `1, 5, 6, 7, 24, 25`;
     - `seq_ordered` (2 pts): `8, 22`;
     - `seq_unordered` (1 pt): `2, 3, 4, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23, 26`.
   - Part 2 (`27`, 22 primary pts): `extended`, `max_primary_score=22` (criteria К1–К10).
   - Official monotonic 2026 conversion scale (`0..50 -> 0..100`): `0->0, 1->3, 2->5, 3->8, 4->10, 5->12, 6->15, 7->17, 8->20, 9->22, 10->24, 11->27, 12->29, 13->32, 14->34, 15->36, 16->37, 17->39, 18->40, 19->42, 20->43, 21->45, 22->46, 23->48, 24->49, 25->51, 26->52, 27->54, 28->55, 29->57, 30->58, 31->60, 32->61, 33->63, 34->64, 35->66, 36->67, 37->69, 38->70, 39->72, 40->73, 41->75, 42->78, 43->81, 44->83, 45->86, 46->89, 47->91, 48->94, 49->97, 50->100`.
5. **`informatics`** (`proj=B9ACA5BBB2E19E434CD6BEC25284C67F`):
   - 27 tasks, all Part 1 (KEGE auto-graded), `max_primary_score=29`, `default_duration_min=235`, `scale_type="test_100"`.
   - `text` (1 pt): `2`;
   - `multi_number` (1 pt): `17, 18, 20, 25`;
   - `multi_number` (2 pts): `26, 27`;
   - `number` (1 pt): `1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19, 21, 22, 23, 24`.
   - Official monotonic 2026 conversion scale (`0..29 -> 0..100`): `0->0, 1->7, 2->14, 3->20, 4->27, 5->34, 6->40, 7->43, 8->46, 9->48, 10->51, 11->54, 12->56, 13->59, 14->62, 15->64, 16->67, 17->70, 18->72, 19->75, 20->78, 21->80, 22->83, 23->85, 24->88, 25->90, 26->93, 27->95, 28->98, 29->100`.

### 2.2 Grading Engine Extensions (`backend/app/services/grading.py`)
1. **`text`:**
   - Expected `short_answer` may specify pipe-separated acceptable variants (`"приехать|прибыть"`).
   - Normalization: trim, lowercase, replace `"ё"` with `"е"`, strip whitespace and punctuation/hyphens (`[\s.,;:!?"'«»()\-—–]+`).
   - Exact match against any normalized variant → `max_primary_score` (`"correct"`), else `0` (`"wrong"`).
2. **`multi_number`:**
   - Tokenize user and expected strings on whitespace, semicolons, or newlines (`[\s;]+`), normalizing commas to dots and Unicode minuses to ASCII `-` per token.
   - Compare token sequences element-by-element via `Decimal` equality (falling back to string equality).
   - Exact match of all tokens → `max_primary_score` (`"correct"`).
   - Partial credit when `max_primary_score >= 2` (KEGE №26, №27):
     - If expected has 2 tokens (`[a, b]`) and user has 2 tokens with exactly 1 matching position, OR user submitted 1 token matching either `a` or `b` → `1` (`"partial"`).
     - If expected has 4 tokens (2 pairs: `[x1, y1, x2, y2]` for KEGE №27) and user has 4 tokens where exactly 1 pair (`[x1, y1]` or `[x2, y2]`) matches completely → `1` (`"partial"`).
     - Else → `0` (`"wrong"`).
3. **`seq_ordered` (5+ position matching for Russian №8 & №22):**
   - Exact match → `max_primary_score` (`"correct"`).
   - If `max_primary_score >= 2` and `len(seq_exp) >= 5`:
     - If `len(seq_user) == len(seq_exp)` and `hamming_distance(seq_user, seq_exp) in (1, 2)` → `1` (`"partial"`).
     - Else → `0` (`"wrong"`).
   - If `len(seq_exp) < 5`, preserve existing Physics rule (Hamming 1 or edit distance 1 → `1` `"partial"`).
4. **`convert_primary_to_test_score`:**
   - For `math_base` (`is_full_kim=True`), returns the 5-point school grade `2..5` from `MATH_BASE_SCALE_2026`, stored in `attempts.test_score_100`.

### 2.3 Additive Database Migration & API Schemas
- **SQLite `tasks` table:** additive column `attachments_json TEXT NOT NULL DEFAULT '[]'` applied in both `app/models/entities.py`, `app/main.py:_ensure_sqlite_schema_upgrades()`, and `tools/fipi_pipeline/importer.py`.
- **`SubjectOut`** (`GET /api/v1/subjects`): adds `scale_type: Literal["test_100", "grade_5"]`.
- **`TaskAttachment`**: `{"name": str, "url": str, "size_bytes": int | None = None}`.
- **`TaskBankItem`, `VariantExamTaskOut`, `AttemptItemResultOut`, `AdminTaskCreateRequest`, `AdminTaskUpdateRequest`**: include `attachments: list[TaskAttachment] = []`.
- **Validation limits raised:** `kim_number` `1..35`, `max_primary_score` `1..25`, `GradingCriterion.score` `0..25` (preserving Spec 10 `max_length=120` security cap on Part 1 answer inputs).

### 2.4 FIPI Pipeline Extensions (`backend/tools/fipi_pipeline/`)
- Driven dynamically by `SUBJECT_SPECS` (`math_prof`, `physics`, `math_base`, `russian`, `informatics`).
- `scraper.py`:
  - Uses `fipi_project_id` for all 5 subjects.
  - Mirrors downloadable non-image attachments both from `<a href="...">` AND from FIPI `ShowPictureQ*('docs/...zip', ...)` script calls (extensions `.zip`, `.ods`, `.xlsx`, `.xls`, `.odt`, `.docx`, `.doc`, `.txt`, `.csv`) into `static/fipi_files/<subject_slug>/` and populates `attachments` without emitting broken `<img>` tags.
- `labeler.py`: builds a subject-specific system prompt from `SUBJECT_SPECS[subject_slug]` and preserves `attachments`.
- `importer.py`: reads subject metadata from `SUBJECT_SPECS` and persists `attachments_json`.

### 2.5 Frontend Multi-Subject Contracts
- Centralized `frontend/src/utils/subjectMeta.ts` defines short titles, symbols (`∑`, `φ`, `π`, `Ая`, `{}`), descriptions, and OKLCH theme tokens (`--subject-math`, `--subject-physics`, `--subject-math-base`, `--subject-russian`, `--subject-informatics`) with safe fallbacks for future subjects.
- Zero hardcoded 2-subject checks in `BankPage`, `BuilderPage`, `ProgressPage`, `AdminPage`, `ExamPage`, `HomePage`, `VariantCartContext`, `SubjectsContext`, `attemptJournal`.
- `BuilderPage`: omits «Только 2-я часть» preset when a subject has no Part 2 tasks; adapts full-KIM label for `grade_5`.
- `TaskCard` & `ExamPage`: render downloadable `attachments` bar, `answer_type`-aware input placeholders, collapsible long texts (`> 650` chars), ergonomic score selector for `max_primary_score > 6` (Russian №27 essay `0..22`), and 5-point grade formatting (`Оценка N из 5`) for `math_base`.
- `ScoreGoal` & `ScoreTrendChart`: adapt goal range (`3..5`) and display labels for `scale_type === "grade_5"`.

---

## 3. Edge Cases

1. **Broken `<img>` on FIPI `.zip` in `ShowPictureQ2WH`:** Scraper must classify `.zip`/`.ods`/`.txt`/`.docx` URLs inside `ShowPicture*` as `attachments`, never `<img>`.
2. **Existing SQLite DB without `attachments_json`:** Startup upgrade and importer safely run `ALTER TABLE tasks ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]'`.
3. **Russian `ё` vs `е` and multi-word blanks:** `"несмотря на"` and `"НесмотряНа"` both match `"несмотряна|вопреки"`; `"ежик"` matches `"ёжик"`.
4. **Informatics multi-number spacing:** `"  120   4500  "` and `"120;4500"` both match `"120 4500"` (without stripping whitespace into `"1204500"`!).
5. **Subjects without Part 2 (`math_base`, `informatics`):** Submitting Part 1 on a variant immediately completes the attempt (`status="completed"`) without entering `awaiting_self_check`.

---

## 4. Acceptance Criteria

1. **AC-01 (5 Subjects Registry & API):** Given a seeded database, when `GET /api/v1/subjects` is called, then all 5 subjects (`math_prof`, `physics`, `math_base`, `russian`, `informatics`) are returned with accurate `total_kim_tasks` (19, 26, 21, 27, 27), `max_primary_score` (32, 45, 21, 50, 29), `default_duration_min` (235, 235, 180, 210, 235), `scale_type` (`grade_5` for `math_base`, `test_100` for others), and starter verified tasks covering every KIM slot.
2. **AC-02 (Text Grading — Russian & KEGE №2):** Given a `text` task with `short_answer="несмотряна|вопреки"`, when graded against `"Несмотря на"`, `"ВОПРЕКИ"`, `"несмотря"`, then the first two receive `1` (`"correct"`) and the third receives `0` (`"wrong"`); `"ёлка"` matches `"елка"`.
3. **AC-03 (Multi-Number Grading — KEGE №17/26/27):** Given a 2-point `multi_number` task with `short_answer="120 450"`, when graded against `"120  450"`, `"120;450"`, `"120 999"`, `"450 120"`, `"999 888"`, then scores are `2` (`"correct"`), `2` (`"correct"`), `1` (`"partial"`), `0` (`"wrong"`), `0` (`"wrong"`). For a 4-token (2-pair) task `"10 20 30 40"`, matching one full pair (`"10 20 99 88"`) awards `1` (`"partial"`).
4. **AC-04 (5-Position `seq_ordered` — Russian №8 & №22):** Given a 2-point `seq_ordered` task with `short_answer="35179"`, when graded against `"35179"` (0 errors), `"35178"` (1 error), `"35278"` (2 errors), `"12345"` (3+ errors), then scores are `2` (`"correct"`), `1` (`"partial"`), `1` (`"partial"`), and `0` (`"wrong"`).
5. **AC-05 (Conversion Scales & 22-Point Essay Self-Check):** `convert_primary_to_test_score("math_base", p, True)` returns `2` for `0..6`, `3` for `7..11`, `4` for `12..16`, `5` for `17..21`; `russian` maps `0->0, 10->24, 15->36, 50->100`; `informatics` maps `0->0, 6->40, 29->100`; `grade_extended_self_check(22, 22)` returns `22` (`"self_checked"`, `is_correct=True`) and clamps `30` to `22`.
6. **AC-06 (Offline Attachments End-to-End):** Given an Informatics task with `attachments=[{"name": "26.txt", "url": "/static/fipi_files/informatics/demo_26.txt"}]`, when queried via `GET /api/v1/tasks`, `GET /api/v1/variants/{code}`, and `POST /api/v1/admin/tasks`, then `attachments` are persisted and returned intact.
7. **AC-07 (FIPI Pipeline Multi-Subject & Attachment Mirroring):** Given raw FIPI HTML containing `ShowPictureQ2WH('docs/B9AC/file.zip','hint')` and `<a href="docs/data.ods">file</a>`, when `scrape_fipi_tasks` runs for `informatics`, then files are mirrored to `static/fipi_files/informatics/`, recorded in `record.attachments` (not `images`), `cli.py` accepts all 5 subjects, and `import_labeled_jsonl` upserts `attachments_json` and new subjects cleanly.
8. **AC-08 (Frontend Multi-Subject UX):** Given all 5 subjects from `/api/v1/subjects`, when the user navigates `HomePage`, `BankPage`, `BuilderPage`, `ExamPage`, and `ProgressPage`, then all 5 subjects are selectable without falling back to `math_prof`, `BuilderPage` hides «Только 2-я часть» for `math_base`/`informatics`, `TaskCard`/`ExamPage` display downloadable attachment links, `ExamPage`/`ScoreGoal` display 5-point grade labels for `math_base`, and `attemptJournal` persists attempts for all 5 subjects.
