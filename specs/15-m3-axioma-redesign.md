# 15. Единый редизайн: Material 3 Expressive × Axioma Grid

## Цель
Перевести все 9 маршрутов платформы (`/`, `/login`, `/register`, `/bank`, `/builder`, `/v/:code`, `/progress`, `/profile`, `/admin`) на единую дизайн-систему **Material 3 Expressive × Axioma Grid** с поддержкой **светлой и тёмной темы**, новых **локальных офлайн-шрифтов** (`Manrope`, `Golos Text`, `JetBrains Mono`) и **гибридной 5-предметной цветовой палитры**, сохранив 100% офлайн-работу, строгий CSP (`script-src 'self'`), доступность и все существующие контракты модулей 07–14.

## Дизайн-система и токены

### 1. Локальная типографика (без внешних CDN)
- `Manrope` (`frontend/public/fonts/Manrope-Variable.ttf`, `400..800`) — заголовки `h1..h3`, крупные цифры баллов, KPI и таймерный фокус.
- `Golos Text` (`frontend/public/fonts/GolosText-Variable.ttf`, `400..800`) — основной UI-текст, условия задач ФИПИ, навигация и формы.
- `JetBrains Mono` (`frontend/public/fonts/JetBrainsMono-Variable.ttf`, `400..700`) — коды вариантов (`ABC123`), идентификаторы `fipi_id`, коды `КЭС` и моноширинные таймеры экзамена (`tabular-nums`).
- В `frontend/index.html` запрещены внешние `<link>`/`<script>` (Google Fonts, `cdn.tailwindcss.com`, Material Symbols). Все иконки — локальный пакет `lucide-react`.

### 2. Слоистые поверхности Material 3 (Light + Dark)
- Инициализация темы выполняется CSP-совместимым файлом `frontend/public/theme-init.js` (без inline `<script>`): читает `localStorage.getItem('ege_theme_v1')`, при отсутствии — `matchMedia('(prefers-color-scheme: dark)')`, выставляет `document.documentElement.dataset.theme` (`'light' | 'dark'`) и класс `.dark`.
- В `<head>` объявлены `<meta name="color-scheme" content="light dark">` и парные `<meta name="theme-color">`.
- Светлая тема (`:root`):
  - `--m3-page`: `#F9F9FF` (фон приложения + архитектурная сетка `.axioma-grid-bg` `28×28px`).
  - `--m3-lowest`: `#FFFFFF` (карточки задач, инпуты, модальные окна).
  - `--m3-low`: `#F2F3FD` (сайдбар фильтров, тональные подложки).
  - `--m3-container`: `#ECEDF7` (парящие капсулы шапки и переключателя предметов).
  - `--m3-high`: `#E6E8F2`, `--m3-highest`: `#E0E2EC`.
  - `--m3-inverse`: `#191C23` + `.hero-dot-grid` (акцентные графитовые Bento-карточки).
  - `--m3-ink`: `#191C23`, `--m3-ink-secondary`: `#414753`, `--m3-ink-muted`: `#636977`.
  - `--m3-brand`: `#005BBF`, `--m3-brand-container`: `#D8E2FF`, `--m3-on-brand-container`: `#001A41`.
  - `--m3-outline-variant`: `#C1C6D6`.
- Тёмная тема (`[data-theme="dark"]` / `.dark`):
  - `--m3-page`: `#10131A` + адаптированная сетка `.axioma-grid-bg`.
  - `--m3-lowest`: `#0B0E14`, `--m3-low`: `#191C23`, `--m3-container`: `#1D2027`, `--m3-high`: `#272A32`, `--m3-highest`: `#32353D`.
  - `--m3-inverse`: `#191C23` с видимой тонкой рамкой для отделения от фона `#10131A`.
  - `--m3-ink`: `#E1E2EC`, `--m3-ink-secondary`: `#C1C6D6`, `--m3-ink-muted`: `#8B90A0`.
  - `--m3-brand`: `#ADC6FF` (текст на заливке `#002F65`), `--m3-brand-container`: `#004391`, `--m3-on-brand-container`: `#D8E2FF`.
  - `--m3-outline-variant`: `#414753`.
- Для смешивания с нейтральными поверхностями используется `color-mix(in oklab, ...)` (никогда не `in oklch`).

### 3. Гибридная палитра 5 предметов
Общий бренд и основные системные CTA используют M3 `#005BBF` и графитовый `#191C23`, а выбранный предмет окрашивает активную капсулу `SubjectSwitcher`, бейдж `№ КИМ`, индикаторы прогресса и акценты карточек:
- `math_prof`: `#005BBF` (dark: `#8AB4F8`)
- `physics`: `#006C51` (dark: `#6DD5B5`)
- `math_base`: `#00677F` (dark: `#6BCBE6`)
- `russian`: `#A8324A` (dark: `#F29BAE`)
- `informatics`: `#4F46E5` (dark: `#A5B4FC`)

## Контракты компонентов и маршрутов

### 1. Глобальная оболочка (`App.tsx`, `Navbar.tsx`, `SubjectSwitcher.tsx`, `VariantCartBar.tsx`)
- Корневой `.app-shell` содержит класс `.axioma-grid-bg`.
- **Desktop (`xl+`)**: парящая 3-капсульная шапка:
  - левая капсула бренда (`ФИПИ Банк`);
  - центральная капсула `<nav aria-label="Основная навигация">` с иконками `lucide-react`, активным пунктом (`aria-current="page"`) и бейджем корзины на «Конструкторе»;
  - правая капсула аккаунта с кнопкой переключения темы (`aria-label="Переключить тему"`, `aria-pressed`) и профилем/выходом или ссылками входа/регистрации.
- **Mobile/Tablet (`< xl`)**: компактная парящая шапка (бренд + переключатель темы + кнопка `Открыть меню`/`Закрыть меню` с `aria-expanded` и `aria-controls="mobile-navigation"`), раскрывающая M3-меню `id="mobile-navigation"` (`Escape` и клик по ссылке закрывают меню).
- `SubjectSwitcher`: `role="group"` с `<button type="button" data-subject="..." aria-pressed="...">` в форме парящей капсулы `rounded-full` с горизонтальной прокруткой на узких экранах.
- `VariantCartBar`: парящий графитовый остров (`rounded-[28px]`) внизу экрана с капсульными действиями.

### 2. Цель на ЕГЭ (`ScoreGoal.tsx`)
- На главной (`home=true`) или при изменении уже заданной цели на `/profile` редактирование открывается в нативном `<dialog closedby="any">` через `showModal()` (с безопасным фолбэком `setAttribute('open', '')` для окружений без `showModal`, например `jsdom`, и fallback pointer light-dismiss по границам `getBoundingClientRect()`).
- В `/profile` (`home=false`), если цель ещё не установлена (`!goal`), остаётся доступная компактная встроенная форма (`<label htmlFor="goal">`, `id="goal"`, кнопка «Сохранить цель») для совместимости с `AC-13.3`.
- Поддерживаются обе шкалы: `test_100` (`min=1`, `max=100`, label «Цель в баллах») и `grade_5` для `math_base` (`min=3`, `max=5`, label «Целевая оценка (3–5)»).
- `dialog:modal` и `dialog::backdrop` используют `overscroll-behavior: contain` без блокировки скролла `body`.

### 3. Все 9 маршрутов
- `/` (гость): Bento-лендинг (`HomePage`): `.home-hero` (7+5), форма `Код варианта` внутри `.home-hero` строго до секции `Выбор предмета` (`AC-12.1`), витрина 5 предметов, 4 карточки инструментов и 3 шага методики.
- `/` (ученик) и `/profile`: 12-колоночный Bento-дашборд (`StudyDashboard`): шапка с `SubjectSwitcher`, ряд `7+5` (инверсный `.hero-dot-grid` план на сегодня + `ScoreGoal`), 3 KPI-плитки, на `/` — ряд `7+5` (быстрые переходы + `VariantCode`), на `/profile` — матрица освоения КИМ и `AccountHistory`.
- `/login`, `/register`: двухколоночная Bento-композиция (графитовая интро-карточка `.hero-dot-grid` + светлая/тёмная форма `surface-lowest`).
- `/bank`: заголовок, `SubjectSwitcher`, капсульный поиск (`300ms` debounce), sticky сайдбар фильтров `surface-low`, активные чипы фильтров, M3-карточки `TaskCard` с `TaskAttachmentsBar`.
- `/builder`: Bento-пресеты (скрытие «Только 2-я часть» для предметов без 2-й части), раскрываемая настройка КИМ со степперами `−/+`, sticky-панель публикации и карточка QR-кода (QR всегда на светлой `#FFFFFF` подложке).
- `/v/:code`: `.hero-dot-grid` шапка варианта и блок восстановления черновика, плавающая верхняя капсула экзамена (моноширинный таймер, автосохранение, прогресс, завершение), самопроверка 2-й части, протокол результатов (`test_100` или `grade_5`) и учительская аналитика класса.
- `/progress`: гостевой тональный баннер, KPI-плитки, адаптивный SVG-график `ScoreTrendChart` (корректно читаемый в обеих темах), слабые темы КЭС, история с фильтрами и пагинацией.
- `/admin`: M3-панель фильтров модерации, карточки задач с `TaskAttachmentsBar` и нативный `<dialog>` split-редактор с live-предпросмотром `KaTeX`.

## Граничные случаи
- Растровые чертежи ФИПИ (`.math-content img`) и QR-коды всегда получают светлую `#FFFFFF` подложку, чтобы чёрные линии оставались контрастными в тёмной теме.
- `prefers-reduced-motion: reduce` отключает декоративные переходы и анимации.
- `@media (forced-colors: active)` сохраняет читаемые системные рамки карточек и активных состояний.
- На `375px` отсутствует горизонтальный скролл страницы; шапка и `SubjectSwitcher` не обрезают контент.

## Критерии приёмки
- **AC-15.1:** Given шапка приложения, When пользователь нажимает переключатель темы, Then `document.documentElement.dataset.theme` и класс `.dark` переключаются между `light` и `dark`, значение сохраняется в `localStorage['ege_theme_v1']` и восстанавливается после перемонтирования.
- **AC-15.2:** Given `ScoreGoal` на `/` (`home=true`), When пользователь нажимает «Поставить цель» или «Изменить цель», Then открывается нативный `<dialog>` с валидацией шкалы (`1–100` для `test_100` и `3–5` для `grade_5`), сохраняет значение и закрывается по submit, кнопке «Отмена» или `Escape`.
- **AC-15.3:** Given `Navbar`, When открыт маршрут, Then десктопная шапка содержит 3 парящие капсулы (бренд, основная навигация с `aria-current="page"`, аккаунт + переключатель темы), а мобильное меню сохраняет контракт `Открыть меню` / `Закрыть меню`, `aria-expanded`, `aria-controls="mobile-navigation"` и закрытие по `Escape`.
- **AC-15.4:** Given авторизованный пользователь на `/`, When загружены данные, Then `.app-shell` содержит класс `.axioma-grid-bg`, а `StudyDashboard` рендерит Bento-структуру с `.hero-dot-grid` планом на сегодня, `ScoreGoal`, KPI-плитками, блоком быстрых переходов и формой `Код варианта`.
- **AC-15.5:** Given сборка фронтенда, When проверяются файлы шрифтов и `frontend/index.html`, Then локально присутствуют `Manrope-Variable.ttf`, `GolosText-Variable.ttf`, `JetBrainsMono-Variable.ttf`, и в `index.html` нет внешних CDN-ссылок (`fonts.googleapis.com`, `cdn.tailwindcss.com`, `Material Symbols`).
- **AC-15.6:** Given тёмная и светлая темы на разрешениях `1440px`, `1024px`, `375px`, When рендерятся ключевые маршруты, Then отсутствуют внешние сетевые запросы, горизонтальный скролл и ошибки контраста/подложек у формул, чертежей ФИПИ и QR-кодов.
