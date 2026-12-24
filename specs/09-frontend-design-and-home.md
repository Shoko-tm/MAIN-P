# Spec 09 — Open UI-Informed Design System, Responsive Navigation & Product Home

## 1. Goal

Turn the specification-minimum interface into a coherent, responsive learning product without changing backend contracts or existing learning workflows. Apply the `openui/open-ui` principles correctly: semantic/native controls, keyboard accessibility, visible state changes, themeable design tokens, WCAG-oriented contrast and rigorous interaction testing. Open UI is not treated as a visual theme or component package.

The visual direction is **«современная рабочая тетрадь»**: editorial PT Serif display headings + Golos Text UI typography, cool paper surfaces, ink-colored text, restrained coral accent, asymmetric composition, answer-sheet details, minimal motion and no decorative purple-blue gradients. Fonts are bundled locally for offline use under their SIL Open Font Licenses.

A pre-change frontend archive is preserved at `backups/frontend-before-redesign-20261224-0959.zip`; rollback does not require backend or database changes.

## 2. Route & UI Contracts

### 2.1 Product Home (`/`)

- `/` renders a real product home page instead of redirecting to or duplicating `/bank`.
- The hero provides one primary action to `/bank` and a secondary action to `/builder`.
- Subject shortcuts link to `/bank?subject=math_prof` and `/bank?subject=physics`; their task counts and durations come from `SubjectsContext` rather than duplicated marketing statistics.
- Tool shortcuts provide working links to `/bank`, `/builder`, and `/profile`.
- A labelled variant-code form accepts a 1–12 character alphanumeric code, normalizes it to uppercase, and navigates to `/v/{CODE}` on valid submit.
- Empty or non-alphanumeric input produces a nearby Russian validation message and does not navigate.
- `/bank`, `/builder`, `/v/:code`, `/login`, `/register`, `/profile`, and `/admin` retain their existing public behavior; after login a student lands on `/profile`, while an administrator lands on `/admin`, avoiding competing delayed redirects.

### 2.2 Global Navigation

- Brand links to `/`.
- Desktop navigation exposes `/bank`, `/builder`, authenticated `/profile`, and admin-only `/admin` as before.
- Below the desktop breakpoint a button with accessible name `Открыть меню` / `Закрыть меню`, `aria-expanded`, and `aria-controls` toggles the same navigation.
- The mobile menu closes after route selection and on `Escape`; no navigation item depends on hover.
- All interactive controls have visible `:focus-visible`, hover/active/disabled states where applicable and touch targets of at least 44 px.

### 2.3 Design Tokens & Shared Presentation

CSS custom properties follow three layers:

1. Primitive OKLCH palette tokens (`--palette-*`).
2. Semantic tokens (`--surface-*`, `--text-*`, `--accent-*`, `--subject-*`).
3. Component tokens and reusable classes (`--button-*`, `--panel-*`, `.ui-button`, `.ui-input`, `.ui-panel`, `.page-shell`, `.page-heading`).

Shared presentation rules:

- Golos Text for body/controls; PT Serif for display headings; `font-display: swap`; local font files only.
- Body text is at least 16 px on normal screens and never below 12 px for auxiliary text.
- Main surfaces use tinted off-white/off-black, not pure white/black; coral accent remains restrained.
- Motion affects only transform/opacity, remains below 300 ms for UI, and is disabled under `prefers-reduced-motion`.
- Layouts work at 375, 768, 1024 and 1440 px without page-level horizontal scrolling.
- Existing API calls, route parameters, localStorage keys, KaTeX behavior and task/exam workflows remain unchanged.
- No new third-party package is introduced.

## 3. Edge Cases

1. **Offline Start:** If `/api/v1/subjects` is unavailable, the home page still renders using the existing subject fallbacks.
2. **Variant Code Normalization:** ` abc123 ` becomes `ABC123`; Cyrillic, punctuation and whitespace-only input are rejected without a route change.
3. **Small Viewport:** At 375 px all home actions and navigation remain visible, readable and tappable; no fixed-width hero artwork creates horizontal overflow.
4. **Keyboard Use:** Menu, forms and all landing actions work by keyboard; focus is visible and `Escape` closes the mobile menu.
5. **Reduced Motion:** Disabling motion does not hide content or block navigation.
6. **Regression Safety:** Existing backend and database files are not modified; the saved frontend archive can restore the previous UI.

## 4. Acceptance Criteria

1. **AC-09.1 (Home & Required Destinations):** Given a visitor opens `/`, when the page renders, then they see the product proposition, working links to the task bank, builder and profile, subject-specific bank links, and a variant-code form.
2. **AC-09.2 (Variant Code Form):** Given a visitor enters ` abc123 `, when they submit the form, then the app opens `/v/ABC123`; given an invalid code, then a Russian validation message appears and no exam request/navigation occurs.
3. **AC-09.3 (Responsive Navigation):** Given a mobile-width user, when they activate the menu button, then navigation links appear with correct ARIA state; selecting a destination closes the menu and opens that route, and `Escape` also closes it.
4. **AC-09.4 (Unified Accessible Presentation):** Given any primary route, when rendered at 375/768/1024/1440 px, then shared typography, surfaces, controls and focus states are consistent, content does not overflow horizontally, reduced-motion preferences are respected, and every visible control has a real action.
5. **AC-09.5 (Regression & Delivery):** Given the redesigned frontend, when all frontend/backend tests, typecheckers, linters and the frontend production build run, then they pass with zero errors; browser verification shows the home page and key routes without console errors or missing assets.
