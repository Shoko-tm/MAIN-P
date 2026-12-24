import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import type { AttemptResult, StudentStatsResponse, SubjectSpec, TaskBankItem, VariantDetail } from '../types/api';

const MOCK_SUBJECTS: SubjectSpec[] = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    kim_structure: [
      { kim_number: 1, part: 1, answer_type: 'number', max_primary_score: 1 },
      { kim_number: 8, part: 1, answer_type: 'number', max_primary_score: 1 },
      { kim_number: 13, part: 2, answer_type: 'extended', max_primary_score: 2 },
    ],
  },
];

const MOCK_VARIANT: VariantDetail = {
  id: 55,
  share_code: 'ABC123',
  subject_slug: 'math_prof',
  subject_title: 'Профильная математика',
  title: 'Контрольный вариант №5',
  author_username: 'teacher_ivanov',
  is_author: false,
  is_full_kim: true,
  time_limit_min: 235,
  max_primary_score: 3,
  created_at: '2026-05-01T09:00:00Z',
  tasks: [
    {
      id: 201,
      order_index: 0,
      fipi_id: 'FIPI-E01',
      kim_number: 1,
      part: 1,
      answer_type: 'number',
      max_primary_score: 1,
      difficulty: 'basic',
      condition_text: 'Вычислите $\\sqrt{25}$.',
      images: [],
    },
    {
      id: 213,
      order_index: 1,
      fipi_id: 'FIPI-E13',
      kim_number: 13,
      part: 2,
      answer_type: 'extended',
      max_primary_score: 2,
      difficulty: 'medium',
      condition_text: 'Решите уравнение $\\sin x = 0$.',
      images: [],
    },
  ],
  submissions: [
    {
      attempt_id: 10,
      participant_name: 'Мария Сидорова',
      is_guest: false,
      status: 'completed',
      primary_score: 3,
      max_primary_score: 3,
      test_score_100: 92,
      finished_at: '2026-05-01T10:30:00Z',
    },
  ],
};

const FINAL_RESULT: AttemptResult = {
  attempt_id: 88,
  variant_share_code: 'ABC123',
  variant_title: 'Контрольный вариант №5',
  subject_slug: 'math_prof',
  participant_name: 'Иван Петров',
  status: 'completed',
  primary_score: 3,
  max_primary_score: 3,
  test_score_100: 86,
  started_at: new Date().toISOString(),
  finished_at: new Date().toISOString(),
  items: [
    {
      task_id: 201,
      order_index: 0,
      fipi_id: 'FIPI-E01',
      kim_number: 1,
      part: 1,
      answer_type: 'number',
      condition_text: 'Вычислите $\\sqrt{25}$.',
      images: [],
      user_answer: '5',
      match_status: 'correct',
      awarded_primary_score: 1,
      max_primary_score: 1,
      correct_answer: '5',
      solution_text: '$\\sqrt{25} = 5$.',
      grading_criteria: [],
    },
    {
      task_id: 213,
      order_index: 1,
      fipi_id: 'FIPI-E13',
      kim_number: 13,
      part: 2,
      answer_type: 'extended',
      condition_text: 'Решите уравнение $\\sin x = 0$.',
      images: [],
      user_answer: null,
      match_status: 'self_checked',
      awarded_primary_score: 2,
      max_primary_score: 2,
      correct_answer: null,
      solution_text: '$x = \\pi k, k \\in \\mathbb{Z}$.',
      grading_criteria: [{ score: 2, description: 'Полное обоснованное решение' }],
    },
  ],
};

const MOCK_STATS: StudentStatsResponse = {
  subject_slug: 'math_prof',
  total_solved: 20,
  total_correct: 14,
  accuracy_pct: 70,
  by_kim: [
    { kim_number: 1, part: 1, attempted: 10, correct: 9, accuracy_pct: 90 },
    { kim_number: 8, part: 1, attempted: 5, correct: 1, accuracy_pct: 20 },
    { kim_number: 13, part: 2, attempted: 5, correct: 1, accuracy_pct: 20 },
  ],
  recent_attempts: [
    {
      attempt_id: 88,
      variant_share_code: 'ABC123',
      variant_title: 'Контрольный вариант №5',
      status: 'completed',
      primary_score: 3,
      max_primary_score: 3,
      test_score_100: 86,
      finished_at: '2026-05-01T11:00:00Z',
    },
  ],
  my_variants: [
    {
      id: 55,
      share_code: 'ABC123',
      title: 'Контрольный вариант №5',
      is_full_kim: true,
      task_count: 19,
      submissions_count: 4,
      created_at: '2026-05-01T09:00:00Z',
    },
  ],
};

const DRAFT_ADMIN_TASK: TaskBankItem = {
  id: 701,
  fipi_id: 'DRAFT-701',
  subject_slug: 'math_prof',
  kim_number: 1,
  part: 1,
  answer_type: 'number',
  max_primary_score: 1,
  difficulty: 'basic',
  condition_text: 'Черновик задачи $x + 3 = 10$',
  images: [],
  short_answer: '7',
  solution_text: '$x = 7$',
  grading_criteria: [],
  status: 'draft',
};

function renderWithRouter(initialEntries: string[]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppShell />
    </MemoryRouter>,
  );
}

describe('Module 08: Exam Runner (/v/:code), Auth, Profile (/profile), and Admin (/admin)', () => {
  const fetchCalls: Array<{
    url: string;
    method: string;
    body?: unknown;
    authHeader?: string | null;
    attemptTokenHeader?: string | null;
  }> = [];
  let currentUser: { id: number; email: string; username: string; role: 'student' | 'admin' } | null = null;
  let adminTasksState: TaskBankItem[] = [];

  beforeEach(() => {
    fetchCalls.length = 0;
    currentUser = null;
    adminTasksState = [{ ...DRAFT_ADMIN_TASK }];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      const authHeader = headers.get('Authorization');
      const attemptTokenHeader = headers.get('X-Attempt-Token');
      const parsedBody =
        typeof init?.body === 'string' && init.body.length > 0 ? JSON.parse(init.body) : undefined;
      fetchCalls.push({ url, method, body: parsedBody, authHeader, attemptTokenHeader });

      if (url.endsWith('/api/v1/subjects')) {
        return new Response(JSON.stringify(MOCK_SUBJECTS), { status: 200 });
      }
      if (url.includes('/api/v1/subjects/') && url.endsWith('/topics')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/api/v1/auth/me')) {
        if (currentUser && authHeader?.startsWith('Bearer ')) {
          return new Response(JSON.stringify(currentUser), { status: 200 });
        }
        return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
      }
      if (url.endsWith('/api/v1/auth/login') && method === 'POST') {
        currentUser = { id: 5, email: 'student@example.com', username: 'alex_ege', role: 'student' };
        return new Response(
          JSON.stringify({ access_token: 'jwt-token-123', token_type: 'bearer', user: currentUser }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/auth/logout') && method === 'POST') {
        currentUser = null;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/api/v1/variants/ABC123') && method === 'GET') {
        return new Response(JSON.stringify(MOCK_VARIANT), { status: 200 });
      }
      if (url.endsWith('/api/v1/variants/ABC123/attempts') && method === 'POST') {
        return new Response(
          JSON.stringify({
            attempt_id: 88,
            attempt_token: 'tok-test-123',
            variant_share_code: 'ABC123',
            status: 'in_progress',
            started_at: new Date().toISOString(),
            time_limit_min: 235,
          }),
          { status: 201 },
        );
      }
      if (url.endsWith('/api/v1/attempts/88') && method === 'GET') {
        return new Response(JSON.stringify(FINAL_RESULT), { status: 200 });
      }
      if (url.endsWith('/api/v1/attempts/88/submit-part1') && method === 'POST') {
        return new Response(
          JSON.stringify({
            attempt_id: 88,
            status: 'awaiting_self_check',
            part2_tasks: [
              {
                task_id: 213,
                kim_number: 13,
                max_primary_score: 2,
                condition_text: 'Решите уравнение $\\sin x = 0$.',
                images: [],
                user_answer: null,
                solution_text: '$x = \\pi k, k \\in \\mathbb{Z}$.',
                grading_criteria: [{ score: 2, description: 'Полное обоснованное решение' }],
              },
            ],
            result: null,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/attempts/88/finalize') && method === 'POST') {
        return new Response(JSON.stringify(FINAL_RESULT), { status: 200 });
      }
      if (url.includes('/api/v1/stats/me')) {
        return new Response(JSON.stringify(MOCK_STATS), { status: 200 });
      }
      if (url.includes('/api/v1/admin/tasks/701/verify') && method === 'POST') {
        adminTasksState = adminTasksState.map((t) => (t.id === 701 ? { ...t, status: 'verified' } : t));
        return new Response(JSON.stringify(adminTasksState[0]), { status: 200 });
      }
      if (url.includes('/api/v1/admin/tasks/701') && method === 'PATCH') {
        const patch = parsedBody as Partial<TaskBankItem>;
        adminTasksState = adminTasksState.map((t) => (t.id === 701 ? { ...t, ...patch } : t));
        return new Response(JSON.stringify(adminTasksState[0]), { status: 200 });
      }
      if (url.includes('/api/v1/admin/tasks') && method === 'GET') {
        return new Response(
          JSON.stringify({ items: adminTasksState, total: adminTasksState.length, page: 1, page_size: 20 }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/tasks')) {
        return new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200 });
      }

      return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
    });
  });

  it('AC-08.1, AC-08.2 & AC-08.3: executes full guest exam flow from landing + leaderboard -> Part 1 autosave -> Part 2 self-check -> 100-point EGE score protocol', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/v/ABC123']);

    expect(await screen.findByText('Контрольный вариант №5')).toBeInTheDocument();

    // Expand or view participant leaderboard
    const leaderboardToggle = screen.queryByRole('button', { name: /Таблица результатов|Участники/i });
    if (leaderboardToggle) {
      await user.click(leaderboardToggle);
    }
    expect(screen.getByText('Мария Сидорова')).toBeInTheDocument();

    // Enter guest name and start attempt
    const guestInput = screen.getByLabelText(/Ваше имя/i);
    await user.type(guestInput, 'Иван Петров');
    await user.click(screen.getByRole('button', { name: /Начать вариант/i }));

    // Active runner: Part 2 draft reminder + Part 1 input + draft autosave
    expect(await screen.findByText(/Решите на черновике/i)).toBeInTheDocument();
    const part1Input = screen.getByPlaceholderText(/ответ/i);
    await user.type(part1Input, '5');

    const savedDraft = JSON.parse(localStorage.getItem('ege_attempt_draft_88') ?? '{}');
    expect(savedDraft['201']).toBe('5');

    // Verify attempt_token is persisted in StoredActiveAttempt in localStorage
    const savedActive = JSON.parse(localStorage.getItem('ege_active_attempt_ABC123') ?? '{}');
    expect(savedActive.attempt_token ?? savedActive.attempt?.attempt_token).toBe('tok-test-123');

    // Submit Part 1
    await user.click(screen.getByRole('button', { name: /Завершить и проверить/i }));

    // Step 2: awaiting_self_check -> grading criteria + score buttons
    expect(await screen.findByText(/Полное обоснованное решение/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /2\s*балл/i }));
    await user.click(screen.getByRole('button', { name: /Завершить самопроверку и рассчитать балл/i }));

    // Step 3: Completed Protocol with 100-point badge (86) and primary score (3 / 3)
    expect(await screen.findByText(/86/)).toBeInTheDocument();
    expect(screen.getByText(/Тестовый балл ЕГЭ/i)).toBeInTheDocument();

    // Spec 10: Verify X-Attempt-Token header was sent on BOTH submit-part1 and finalize
    const submitPart1Call = fetchCalls.find(
      (c) => c.url.endsWith('/api/v1/attempts/88/submit-part1') && c.method === 'POST',
    );
    expect(submitPart1Call?.attemptTokenHeader).toBe('tok-test-123');

    const finalizeCall = fetchCalls.find(
      (c) => c.url.endsWith('/api/v1/attempts/88/finalize') && c.method === 'POST',
    );
    expect(finalizeCall?.attemptTokenHeader).toBe('tok-test-123');
  });

  it('Spec 10: sends stored X-Attempt-Token when fetching completed attempt via GET /api/v1/attempts/{id}', async () => {
    localStorage.setItem('ege_attempt_token_88', 'tok-test-123');
    renderWithRouter(['/v/ABC123?attempt=88']);

    expect(await screen.findByText(/Тестовый балл ЕГЭ/i)).toBeInTheDocument();
    const getAttemptCall = fetchCalls.find(
      (c) => c.url.endsWith('/api/v1/attempts/88') && c.method === 'GET',
    );
    expect(getAttemptCall?.attemptTokenHeader).toBe('tok-test-123');
  });

  it('AC-08.4 & AC-08.5: logs in student, displays per-KIM mastery bars on /profile, and launches weak-KIM training', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/login']);

    await user.type(await screen.findByLabelText(/Email или логин/i), 'alex_ege');
    await user.type(screen.getByLabelText(/Пароль/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /Войти/i }));

    expect(await screen.findByText('alex_ege')).toBeInTheDocument();
    expect(localStorage.getItem('ege_access_token')).toBe('jwt-token-123');

    // Open /profile
    await user.click(screen.getByRole('link', { name: /Кабинет|Профиль|alex_ege/i }));
    expect(await screen.findByText(/Тренировать слабые номера/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Контрольный вариант №5/i)).toHaveLength(2);

    // Click Тренировать слабые номера -> navigates to /builder pre-configured with weak KIMs (8, 13)
    await user.click(screen.getByRole('button', { name: /Тренировать слабые номера/i }));
    expect(await screen.findByText(/Конструктор варианта/i)).toBeInTheDocument();
  });

  it('AC-08.6: allows admin to filter draft tasks, preview live KaTeX in editor modal, save edits, and 1-click verify', async () => {
    const user = userEvent.setup();
    currentUser = { id: 1, email: 'admin@example.com', username: 'admin', role: 'admin' };
    localStorage.setItem('ege_access_token', 'admin-jwt-token');

    renderWithRouter(['/admin']);

    expect(await screen.findByText('DRAFT-701')).toBeInTheDocument();

    // Open edit modal and type LaTeX -> live <MathContent /> preview updates
    await user.click(screen.getByRole('button', { name: /Редактировать/i }));
    const dialog = await screen.findByRole('dialog');
    const conditionField = within(dialog).getByLabelText(/Текст условия/i);
    await user.clear(conditionField);
    await user.type(conditionField, 'Сила равна $F = ma$');

    await waitFor(() => {
      expect(dialog.querySelector('.katex')).not.toBeNull();
    });

    await user.click(within(dialog).getByRole('button', { name: /Сохранить/i }));
    await waitFor(() => {
      expect(fetchCalls.some((c) => c.url.includes('/api/v1/admin/tasks/701') && c.method === 'PATCH')).toBe(
        true,
      );
    });

    // 1-click verify
    await user.click(screen.getByRole('button', { name: /Подтвердить/i }));
    await waitFor(() => {
      expect(
        fetchCalls.some((c) => c.url.includes('/api/v1/admin/tasks/701/verify') && c.method === 'POST'),
      ).toBe(true);
    });
  });
});
