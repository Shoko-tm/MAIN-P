# Spec 07 — Frontend: Math Renderer, FIPI Task Bank & Variant Builder

## 1. Goal

Deliver an offline-ready, responsive Russian academic SPA foundation (`React 19 + TypeScript strict + Vite + Tailwind CSS + React Router + KaTeX + qrcode.react`) inspired by `profimatika.ru/bank_fipi`. Module 07 provides:

1. **Sanitized Offline `<MathContent />` Component:** Renders mixed text, safe FIPI HTML tags, local/mirrored diagram images (`/static/fipi_images/...`), inline `$...$` formulas, and display `$$...$$` formulas via bundled `KaTeX` (`katex/dist/katex.min.css`) without external CDN calls or XSS vulnerabilities.
2. **FIPI Task Bank (`/bank`, default route `/` redirects to `/bank`):** Subject switcher (`Профильная математика` blue theme / `Физика` emerald-indigo theme), multi-KIM number chips, nested KЭС topic filter, difficulty & solve-status filters, full-text / `ФИПИ ID` search, URL query parameter synchronization, inline Part 1 answer checking with instant partial-credit feedback, collapsible answer/solution spoilers, and persistent per-subject **Variant Cart** (`Корзина варианта`).
3. **Variant Builder (`/builder`):** 1-click EGE-2026 presets (`Полный вариант ЕГЭ-2026`, `Только 1-я часть`, `Только 2-я часть`), per-KIM `[- N +]` task counters, `Приоритет нерешённым задачам` toggle, server-backed preview generation (`generate-preview`) merged seamlessly with tasks from the Variant Cart, task reordering (up/down), removal, 1-click single-task replacement (`🔄 Заменить` via `swap-task`), full-KIM auto-detection, timer selector, variant publishing (`POST /api/v1/variants`), and a classroom-ready Share Modal with copyable `/v/XXXXXX` link, `QRCodeSVG`, and `Начать решение` CTA.

---

## 2. Data Models, State & REST API Contracts

All API calls target `/api/v1/*` with JSON `snake_case` payloads and attach `Authorization: Bearer <token>` when an access token is stored in `localStorage` (`ege_access_token`).

### 2.1 Core TypeScript Interfaces (`src/types/api.ts`)

```ts
export type SubjectSlug = 'math_prof' | 'physics';
export type AnswerType = 'number' | 'seq_ordered' | 'seq_unordered' | 'extended';
export type DifficultyLevel = 'basic' | 'medium' | 'high';
export type SolveStatusFilter = 'all' | 'unsolved' | 'wrong' | 'solved';
export type UserSolveStatus = 'unsolved' | 'solved' | 'wrong' | null;
export type MatchStatus = 'correct' | 'partial' | 'wrong' | 'self_checked';

export interface KimSlotSpec {
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  max_primary_score: number;
}

export interface SubjectSpec {
  id: number;
  slug: SubjectSlug;
  title: string;
  total_kim_tasks: number;
  max_primary_score: number;
  default_duration_min: number;
  kim_structure: KimSlotSpec[];
  score_scale?: Record<string, number> | number[];
}

export interface TopicNode {
  id: number;
  kes_code: string;
  title: string;
  parent_id: number | null;
  children: TopicNode[];
}

export interface GradingCriterion {
  score: number;
  description: string;
}

export interface TaskTopicRef {
  id: number;
  kes_code: string;
  title: string;
}

export interface TaskBankItem {
  id: number;
  fipi_id: string;
  subject_slug: SubjectSlug;
  topic?: TaskTopicRef | null;
  topic_id?: number | null;
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  max_primary_score: number;
  difficulty: DifficultyLevel;
  condition_text: string;
  images: string[];
  short_answer?: string | null;
  solution_text?: string | null;
  grading_criteria: GradingCriterion[];
  user_solve_status?: UserSolveStatus;
  status?: 'draft' | 'verified';
}
```

### 2.2 REST Endpoints Consumed by Module 07

| Action | Method & Path | Request Payload / Query | Response (`200` / `201`) |
|---|---|---|---|
| List subjects | `GET /api/v1/subjects` | — | `SubjectSpec[]` |
| Topic tree | `GET /api/v1/subjects/{slug}/topics` | — | `TopicNode[]` |
| Query task bank | `GET /api/v1/tasks` | `?subject=math_prof&kim_numbers=1,5&topic_id=3&difficulty=basic,medium&solve_status=unsolved&q=...&page=1&page_size=20` | `{ items: TaskBankItem[], total: number, page: number, page_size: number }` |
| Check Part 1 task | `POST /api/v1/tasks/{id}/check` | `{ answer: string }` | `{ is_correct: boolean, match_status: MatchStatus, awarded_primary_score: number, max_primary_score: number, correct_answer: string \| null, solution_text: string \| null }` |
| Generate preview | `POST /api/v1/variants/generate-preview` | `{ subject_slug: SubjectSlug, full_kim?: boolean, counts_by_kim?: Record<string, number>, prefer_unsolved?: boolean, exclude_task_ids?: number[] }` | `{ tasks: TaskBankItem[], warnings: string[] }` |
| Swap single task | `POST /api/v1/variants/swap-task` | `{ subject_slug: SubjectSlug, kim_number: number, exclude_task_ids: number[], prefer_unsolved?: boolean }` | `TaskBankItem` |
| Publish variant | `POST /api/v1/variants` | `{ subject_slug: SubjectSlug, title: string, task_ids: number[], is_full_kim: boolean, time_limit_min: number \| null }` | `201 { id: number, share_code: string, subject_slug: SubjectSlug, title: string, is_full_kim: boolean, time_limit_min: number \| null, task_count: number, max_primary_score: number, created_at: string }` |

### 2.3 Persistent Variant Cart Contract (`localStorage`)

- Storage key: `ege_variant_cart_v1` storing `{ math_prof: TaskBankItem[], physics: TaskBankItem[] }`.
- Operations: `addTask(task)`, `removeTask(taskId, subject)`, `toggleTask(task)`, `replaceTask(oldTaskId, newTask, subject)`, `moveTask(index, direction, subject)`, `setTasks(tasks, subject)`, `clearSubjectCart(subject)`.
- Cart items preserve selection order or KIM-sorted order on builder presets, and survive page reloads and route transitions between `/bank` and `/builder`.

---

## 3. Edge Cases & Security Constraints

1. **Malformed LaTeX & Unsafe HTML in `<MathContent />`:**
   - Must pass `throwOnError: false` and `strict: false` to `katex.renderToString`. If an expression contains unclosed `$` or invalid TeX macros, render readable fallback text without crashing the React tree.
   - Strip unsafe tags (`<script>`, `<iframe>`, `<object>`, `<embed>`, `<style>`) and inline event attributes (`onerror`, `onload`, `onclick`, `javascript:` URLs) before rendering FIPI HTML fragments (`<p>`, `<br>`, `<b>`, `<strong>`, `<i>`, `<em>`, `<sub>`, `<sup>`, `<ul>`, `<ol>`, `<li>`, `<table>`, `<thead>`, `<tbody>`, `<tr>`, `<th>`, `<td>`, `<span>`, `<div>`, `<img>`).
   - Escaped dollar signs (`\$`) must not split formula segments prematurely; `$$...$$` display blocks take precedence over inline `$...$`.
2. **Offline Assets:**
   - Import `katex/dist/katex.min.css` directly in the Vite bundle so font files (`.woff2`) are emitted into `dist/assets/` with zero external network dependencies.
   - Task images array (`images: string[]`) renders responsive diagrams (`loading="lazy"`) avoiding duplicate rendering if the exact image URL is already present in `condition_text` HTML `<img>`.
3. **Partial Credit & Comma Decimals in Bank Quick Check:**
   - Submitting empty whitespace disables or guards `Проверить` without firing an invalid API request.
   - Responses with `match_status === "correct"` render green badge `Верно (+X из X)`; `match_status === "partial"` render amber badge `Частично верно (1 из 2)`; `match_status === "wrong"` render red badge `Неверно (0 из X)`.
4. **Variant Builder Cart Merging & Swap Exhaustion:**
   - When the user already selected $K$ tasks in the Variant Cart from `/bank` and opens `/builder`, those $K$ tasks immediately appear in the builder preview list and initialize per-KIM counters.
   - Clicking `Подобрать задачи` sends `exclude_task_ids` for tasks kept in the cart (or requests the missing per-KIM delta / replaces generated preview according to counters) so duplicate `task.id` entries never occur in a variant.
   - If `swap-task` returns HTTP `404` / `409` / `400` (no alternative verified task exists for that `kim_number`), display a non-destructive Russian inline notice (`Нет других доступных задач для №N`) and keep the current task intact.
5. **Full-KIM Auto-Detection:**
   - Compare current preview tasks against the active subject's `kim_structure` (19 tasks `1..19` for `math_prof`, 26 tasks `1..26` for `physics`, 1 per `kim_number`). Automatically toggle `is_full_kim` to `true` when matching, while allowing manual override checkbox (`Полный вариант КИМ (перевод в 100 баллов)`).

---

## 4. Acceptance Criteria (`Given / When / Then`)

- **AC-07.1 (Offline KaTeX & HTML Sanitization in `<MathContent />`):**
  - *Given* a condition string containing inline `$x^2 + \frac{1}{2} = 0$`, display `$$\int_0^1 x\,dx$$`, safe formatting `<b>Найдите</b>`, and malicious `<img src=x onerror="window.__xss=1"><script>alert(1)</script>`,
  - *When* `<MathContent />` renders,
  - *Then* `.katex` and `.katex-display` DOM nodes are produced offline without throwing errors, safe formatting is preserved, `<script>` tags and `onerror` handlers are stripped, and attached `images` URLs render as accessible `<img>` diagrams.

- **AC-07.2 (Subject Theme Switcher & Filter Synchronization on `/bank`):**
  - *Given* the user navigates to `/` or `/bank`,
  - *When* subjects and tasks load and the user switches between `Профильная математика` (19 KIM chips) and `Физика` (26 KIM chips), toggles KIM numbers (e.g., `№1`, `№5`), selects a difficulty (`Базовый`) or topic, or types a search query,
  - *Then* `/api/v1/tasks` is queried with matching parameters, URL search params update in sync, live `Найдено задач: N` reflects `total`, and clicking `Сбросить фильтры` resets all active filters back to defaults.

- **AC-07.3 (Inline Part 1 Answer Check & Spoiler on `/bank`):**
  - *Given* a Part 1 task card (`part === 1`) and a Part 2 task card (`part === 2`) in `/bank`,
  - *When* the user enters `-0,5` (or a partial physics sequence `13`) into the Part 1 input and clicks `Проверить`,
  - *Then* `POST /api/v1/tasks/{id}/check` is called, distinct visual feedback is displayed for `Верно`, `Частично верно (1 из 2)`, or `Неверно`, and clicking `Показать ответ и решение` toggles visibility of the formatted answer, step-by-step solution, and Part 2 grading criteria.

- **AC-07.4 (Persistent Variant Cart & Floating Bottom Bar):**
  - *Given* the user is browsing `/bank`,
  - *When* the user clicks `+ В вариант` on two tasks,
  - *Then* the buttons switch to `✓ В варианте`, `localStorage` persists the selected tasks under the active subject, and the floating bottom **Корзина варианта** bar displays `В варианте: 2` with working `Открыть в конструкторе` and `Очистить` actions.

- **AC-07.5 (Variant Builder Presets, Counters & Cart Integration on `/builder`):**
  - *Given* the user opens `/builder` (optionally with pre-selected cart tasks or URL params `?subject=math_prof&kim=13,15`),
  - *When* the user clicks `Полный вариант ЕГЭ-2026` (or `Только 1-я часть` / `Только 2-я часть`), adjusts per-KIM `[- N +]` counters, toggles `Приоритет нерешённым задачам`, and clicks `Подобрать задачи`,
  - *Then* `POST /api/v1/variants/generate-preview` populates the preview list without duplicating existing cart task IDs, displays any backend `warnings`, and auto-detects `Полный вариант КИМ (перевод в 100 баллов)` when every KIM slot of the subject has exactly 1 task.

- **AC-07.6 (Task Reorder, Remove & 1-Click `🔄 Заменить` Swap):**
  - *Given* a populated preview task list on `/builder`,
  - *When* the user clicks `🔄 Заменить` on a task card (or moves a task up/down or removes it),
  - *Then* `POST /api/v1/variants/swap-task` is called with `exclude_task_ids` containing all currently selected task IDs, the card updates in place to the newly returned `TaskBankItem`, and reorder/remove buttons immediately update the task sequence and primary score summary.

- **AC-07.7 (Publish Variant & Classroom QR Share Modal):**
  - *Given* at least 1 task in the `/builder` preview list, a variant title, and a timer option (`235 мин (стандарт ЕГЭ)`, custom minutes, or `Без таймера`),
  - *When* the user clicks `Создать вариант`,
  - *Then* `POST /api/v1/variants` creates the variant, opens the Share Modal displaying the `/v/XXXXXX` share URL, a working `Скопировать ссылку` button, an SVG QR code (`QRCodeSVG`) encoding the full share URL, and a `Начать решение` link navigating to `/v/XXXXXX`.
