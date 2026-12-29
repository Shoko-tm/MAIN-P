import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import type {
  AttemptResult,
  StudentStatsResponse,
  SubjectSpec,
  VariantDetail,
} from '../types/api';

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
      { kim_number: 2, part: 1, answer_type: 'number', max_primary_score: 2 },
      { kim_number: 8, part: 1, answer_type: 'number', max_primary_score: 1 },
      { kim_number: 13, part: 2, answer_type: 'extended', max_primary_score: 2 },
    ],
  },
  {
    id: 2,
    slug: 'physics',
    title: 'Физика',
    total_kim_tasks: 26,
    max_primary_score: 45,
    default_duration_min: 235,
    kim_structure: [
      { kim_number: 1, part: 1, answer_type: 'number', max_primary_score: 1 },
    ],
  },
];

const BASE_VARIANT: VariantDetail = {
  id: 55,
  share_code: 'ABC123',
  subject_slug: 'math_prof',
  subject_title: 'Профильная математика',
  title: 'Пробник ЕГЭ №1',
  author_username: 'teacher_ivanov',
  is_author: false,
  is_full_kim: false,
  time_limit_min: 235,
  max_primary_score: 6,
  created_at: '2026-12-01T09:00:00Z',
  tasks: [
    {
      id: 201,
      order_index: 1,
      fipi_id: 'F201',
      kim_number: 1,
      part: 1,
      answer_type: 'number',
      max_primary_score: 1,
      difficulty: 'basic',
      condition_text: 'Задача АЛЬФА про числа.',
      images: [],
    },
    {
      id: 202,
      order_index: 2,
      fipi_id: 'F202',
      kim_number: 8,
      part: 1,
      answer_type: 'number',
      max_primary_score: 1,
      difficulty: 'medium',
      condition_text: 'Задача БЕТА про производную.',
      images: [],
    },
    {
      id: 203,
      order_index: 3,
      fipi_id: 'F203',
      kim_number: 2,
      part: 1,
      answer_type: 'number',
      max_primary_score: 2,
      difficulty: 'medium',
      condition_text: 'Задача ГАММА про логарифмы.',
      images: [],
    },
  ],
  submissions: [],
};

const MIXED_RESULT: AttemptResult = {
  attempt_id: 88,
  variant_share_code: 'ABC123',
  variant_title: 'Пробник ЕГЭ №1',
  subject_slug: 'math_prof',
  participant_name: 'alex_ege',
  status: 'completed',
  primary_score: 4,
  max_primary_score: 6,
  test_score_100: null,
  started_at: '2026-12-10T10:00:00Z',
  finished_at: '2026-12-10T11:30:00Z',
  items: [
    {
      task_id: 201,
      order_index: 1,
      fipi_id: 'F201',
      kim_number: 1,
      part: 1,
      answer_type: 'number',
      condition_text: 'Задача АЛЬФА про числа.',
      images: [],
      user_answer: '5',
      match_status: 'correct',
      awarded_primary_score: 1,
      max_primary_score: 1,
      correct_answer: '5',
      solution_text: null,
      grading_criteria: [],
    },
    {
      task_id: 202,
      order_index: 2,
      fipi_id: 'F202',
      kim_number: 8,
      part: 1,
      answer_type: 'number',
      condition_text: 'Задача БЕТА про производную.',
      images: [],
      user_answer: '0',
      match_status: 'wrong',
      awarded_primary_score: 0,
      max_primary_score: 1,
      correct_answer: '3',
      solution_text: null,
      grading_criteria: [],
    },
    {
      task_id: 203,
      order_index: 3,
      fipi_id: 'F203',
      kim_number: 2,
      part: 1,
      answer_type: 'number',
      condition_text: 'Задача ГАММА про логарифмы.',
      images: [],
      user_answer: '4',
      match_status: 'partial',
      awarded_primary_score: 1,
      max_primary_score: 2,
      correct_answer: '6',
      solution_text: null,
      grading_criteria: [],
    },
  ],
};

const EXTENDED_STATS: StudentStatsResponse = {
  subject_slug: 'math_prof',
  total_solved: 40,
  total_correct: 30,
  accuracy_pct: 75,
  by_kim: [],
  recent_attempts: [],
  my_variants: [],
  exam_summary: {
    completed_attempts: 11,
    unfinished_attempts: 2,
    full_kim_completed: 8,
    avg_test_score: 78.5,
    best_test_score: 90,
    last_test_score: 86,
    test_score_delta: 12,
    avg_primary_pct: 64.2,
    avg_duration_min: 145,
  },
  score_history: [
    {
      attempt_id: 81,
      variant_share_code: 'ABC123',
      variant_title: 'Пробник 1',
      is_full_kim: true,
      primary_score: 20,
      max_primary_score: 32,
      test_score_100: 74,
      finished_at: '2026-12-01T12:00:00Z',
      duration_min: 150,
    },
    {
      attempt_id: 82,
      variant_share_code: 'ABC123',
      variant_title: 'Пробник 2',
      is_full_kim: true,
      primary_score: 24,
      max_primary_score: 32,
      test_score_100: 86,
      finished_at: '2026-12-05T12:00:00Z',
      duration_min: 140,
    },
  ],
  by_topic: [
    {
      topic_id: 44,
      kes_code: '3.4',
      title: 'Производная и исследование функций',
      attempted: 8,
      correct: 2,
      accuracy_pct: 25,
    },
  ],
};

interface FetchRecord {
  rawUrl: string;
  pathname: string;
  params: URLSearchParams;
  method: string;
  body?: Record<string, unknown>;
  attemptToken?: string | null;
  auth?: string | null;
}

describe('Spec 11: progress, history, drafts, mistake work and teacher analytics', () => {
  let fetchRecords: FetchRecord[] = [];
  let currentUser: { id: number; email: string; username: string; role: 'student' | 'admin' } | null = null;
  let variantPayload: VariantDetail = BASE_VARIANT;
  let statsPayload: StudentStatsResponse = EXTENDED_STATS;
  let historyRows: Array<Record<string, unknown>> = [];
  let sessionPayloads: Record<number, Record<string, unknown>> = {};
  let submitPart1Override: Record<string, unknown> | null = null;
  let createVariantCalls: Array<Record<string, unknown>> = [];

  function authAs(role: 'student' | 'admin', username = 'alex_ege', id = 5) {
    currentUser = { id, email: `${username}@example.com`, username, role };
    localStorage.setItem('ege_access_token', `jwt-${username}`);
  }

  function renderApp(route: string) {
    return render(
      <MemoryRouter initialEntries={[route]}>
        <AppShell />
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    fetchRecords = [];
    currentUser = null;
    variantPayload = { ...BASE_VARIANT, submissions: [], class_analytics: null };
    statsPayload = EXTENDED_STATS;
    historyRows = [];
    sessionPayloads = {};
    submitPart1Override = null;
    createVariantCalls = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(rawUrl, 'http://localhost');
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
      const rec: FetchRecord = {
        rawUrl,
        pathname: parsed.pathname,
        params: parsed.searchParams,
        method,
        body,
        attemptToken: headers.get('X-Attempt-Token'),
        auth: headers.get('Authorization'),
      };
      fetchRecords.push(rec);

      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });

      if (parsed.pathname === '/api/v1/subjects') return json(MOCK_SUBJECTS);
      if (parsed.pathname.match(/\/api\/v1\/subjects\/[^/]+\/topics$/)) return json([]);
      if (parsed.pathname === '/api/v1/auth/me') {
        return currentUser && rec.auth?.startsWith('Bearer ')
          ? json(currentUser)
          : json({ detail: 'Unauthorized' }, 401);
      }
      if (parsed.pathname === '/api/v1/auth/logout') return json({ ok: true });

      if (parsed.pathname === '/api/v1/stats/me') {
        return rec.auth
          ? json(statsPayload)
          : json({ detail: 'Требуется авторизация' }, 401);
      }

      if (parsed.pathname === '/api/v1/attempts/me') {
        if (!rec.auth) return json({ detail: 'Требуется авторизация' }, 401);
        const statusFilter = parsed.searchParams.get('status') || 'all';
        const filtered = historyRows.filter((row) => {
          if (statusFilter === 'completed') return row.status === 'completed';
          if (statusFilter === 'unfinished') return row.status !== 'completed';
          return true;
        });
        const page = Number(parsed.searchParams.get('page') || 1);
        const pageSize = Number(parsed.searchParams.get('page_size') || 10);
        const items = filtered.slice((page - 1) * pageSize, page * pageSize);
        return json({ items, total: filtered.length, page, page_size: pageSize });
      }

      if (parsed.pathname === '/api/v1/variants' && method === 'POST') {
        createVariantCalls.push(body ?? {});
        const code = 'NEW999';
        return json(
          {
            id: 900,
            share_code: code,
            subject_slug: body?.subject_slug ?? 'math_prof',
            title: body?.title ?? 'Новый вариант',
            is_full_kim: Boolean(body?.is_full_kim),
            time_limit_min: body?.time_limit_min ?? null,
            task_count: Array.isArray(body?.task_ids) ? body.task_ids.length : 0,
            max_primary_score: 3,
            created_at: new Date().toISOString(),
          },
          201,
        );
      }

      if (parsed.pathname === '/api/v1/variants/NEW999' && method === 'GET') {
        const last = createVariantCalls[createVariantCalls.length - 1];
        return json({
          ...BASE_VARIANT,
          id: 900,
          share_code: 'NEW999',
          title: String(last?.title ?? 'Работа над ошибками'),
          time_limit_min: null,
        });
      }

      if (parsed.pathname === '/api/v1/variants/ABC123' && method === 'GET') {
        return json(variantPayload);
      }

      const startMatch = parsed.pathname.match(/^\/api\/v1\/variants\/([^/]+)\/attempts$/);
      if (startMatch && method === 'POST') {
        return json(
          {
            attempt_id: 88,
            attempt_token: 'tok-test-123',
            variant_share_code: startMatch[1],
            status: 'in_progress',
            started_at: new Date().toISOString(),
            time_limit_min: 235,
          },
          201,
        );
      }

      const sessionMatch = parsed.pathname.match(/^\/api\/v1\/attempts\/(\d+)\/session$/);
      if (sessionMatch && method === 'GET') {
        const id = Number(sessionMatch[1]);
        const custom = sessionPayloads[id];
        if (custom) return json(custom, typeof custom.statusCode === 'number' ? custom.statusCode : 200);
        return json({
          attempt_id: id,
          variant_share_code: 'ABC123',
          status: 'in_progress',
          started_at: '2026-12-20T10:00:00Z',
          time_limit_min: 235,
          attempt_token: 'tok-session-server',
          answers: { '201': '17' },
          part2_tasks: [],
          self_scores: {},
          result: null,
        });
      }

      const draftMatch = parsed.pathname.match(/^\/api\/v1\/attempts\/(\d+)\/draft$/);
      if (draftMatch && method === 'POST') {
        return json({
          attempt_id: Number(draftMatch[1]),
          status: 'in_progress',
          saved_at: new Date().toISOString(),
        });
      }

      const submitMatch = parsed.pathname.match(/^\/api\/v1\/attempts\/(\d+)\/submit-part1$/);
      if (submitMatch && method === 'POST') {
        if (submitPart1Override) return json(submitPart1Override);
        return json({
          attempt_id: Number(submitMatch[1]),
          status: 'completed',
          part2_tasks: [],
          result: {
            ...MIXED_RESULT,
            attempt_id: Number(submitMatch[1]),
            test_score_100: 86,
          },
        });
      }

      const attemptMatch = parsed.pathname.match(/^\/api\/v1\/attempts\/(\d+)$/);
      if (attemptMatch && method === 'GET') {
        return json({ ...MIXED_RESULT, attempt_id: Number(attemptMatch[1]) });
      }

      if (parsed.pathname === '/api/v1/tasks') {
        return json({ items: [], total: 0, page: 1, page_size: 20 });
      }

      return json({ detail: `Unhandled ${method} ${parsed.pathname}` }, 404);
    });
  });

  it('AC-13.1: personalized landing resumes the unfinished attempt', async () => {
    authAs('student');
    historyRows = [{
      attempt_id: 12, variant_share_code: 'M123', subject_slug: 'math_prof',
      variant_title: 'Пробный экзамен', status: 'in_progress', is_full_kim: true,
      primary_score: 0, max_primary_score: 32, test_score_100: null,
      started_at: '2026-04-04T10:00:00Z', finished_at: null, duration_min: null,
    }];
    renderApp('/');
    expect(await screen.findByRole('heading', { name: /Здравствуйте, alex_ege/ })).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Продолжить работу' })).toHaveAttribute('href', '/v/M123?resume=12');
    expect(screen.getByLabelText('Код варианта')).toBeVisible();
  });

  it('AC-13.1: fresh account has a starter practice', async () => {
    authAs('student');
    statsPayload = { ...EXTENDED_STATS, exam_summary: undefined, total_solved: 0, by_topic: [] };
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Начать тренировку' })).toHaveAttribute(
      'href', '/builder?subject=math_prof&kim=1,2,3,4,5');
  });

  it('AC-13.2: mastery links open the corresponding bank number', async () => {
    authAs('student');
    statsPayload = { ...EXTENDED_STATS, by_kim: [
      { kim_number: 8, part: 1, attempted: 2, correct: 1, accuracy_pct: 50 },
    ] };
    renderApp('/profile');
    expect(await screen.findByRole('link', { name: /Задание №8/ })).toHaveAttribute('href', '/bank?subject=math_prof&kim=8');
  });

  it('AC-13.3: goal survives remount and is scoped to account and subject', async () => {
    authAs('student');
    const page = renderApp('/profile');
    const goal = await screen.findByLabelText('Цель в баллах');
    fireEvent.change(goal, { target: { value: '101' } });
    expect(goal).toBeInvalid();
    fireEvent.change(goal, { target: { value: '90' } });
    fireEvent.click(screen.getByText('Сохранить цель'));
    page.unmount();
    const home = renderApp('/');
    expect(await screen.findByText('До цели — 4 балла')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Физика' }));
    expect(await screen.findByText('Поставить цель')).toBeVisible();
    home.unmount();
    authAs('student', 'other', 9);
    localStorage.setItem('ege_active_subject_v1', 'math_prof');
    renderApp('/');
    expect(await screen.findByText('Поставить цель')).toBeVisible();
  });

  it('AC-12.4: shows a first practice link for an empty journal', async () => {
    renderApp('/progress');
    const start = await screen.findByRole('link', { name: 'Начать с пяти заданий' });
    expect(start).toHaveAttribute('href', '/builder?subject=math_prof&kim=1,2,3,4,5');
    expect(screen.queryByText('Завершено работ')).toBeNull();
  });

  it('AC-11.6: /progress shows exam KPIs, accessible chart, weak topic links, status filters and pagination', async () => {
    authAs('student');
    const rows = Array.from({ length: 12 }, (_, idx) => {
      const n = 300 - idx;
      return {
        attempt_id: n,
        variant_share_code: idx === 11 ? 'WRK001' : 'ABC123',
        variant_title: idx === 11 ? 'Работа из хвоста' : `Пробник ${n}`,
        subject_slug: 'math_prof',
        is_full_kim: true,
        status: idx === 10 ? 'in_progress' : 'completed',
        primary_score: 20,
        max_primary_score: 32,
        test_score_100: 80,
        started_at: `2026-12-${String(20 - idx).padStart(2, '0')}T10:00:00Z`,
        finished_at: idx === 10 ? null : `2026-12-${String(20 - idx).padStart(2, '0')}T12:00:00Z`,
        duration_min: idx === 10 ? null : 120,
      };
    });
    historyRows = rows;

    const user = userEvent.setup();
    renderApp('/progress');

    expect(await screen.findByRole('heading', { level: 1, name: /Прогресс|История пробников/i })).toBeInTheDocument();
    expect(await screen.findByText('78,5')).toBeInTheDocument();
    expect(screen.getByText('+12')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /динамик/i })).toBeInTheDocument();

    const topicLink = screen.getByRole('link', { name: /Производная и исследование функций/i });
    expect(topicLink.getAttribute('href')).toContain('/bank?');
    expect(topicLink.getAttribute('href')).toContain('subject=math_prof');
    expect(topicLink.getAttribute('href')).toContain('topic_id=44');

    // Page 1 has 10 rows of 12, "Вперёд" requests page=2 and reveals tail item.
    await user.click(await screen.findByRole('button', { name: /^Вперёд$/i }));
    expect(await screen.findByText('Работа из хвоста')).toBeInTheDocument();
    expect(fetchRecords.some((r) => r.pathname === '/api/v1/attempts/me' && r.params.get('page') === '2')).toBe(true);

    await user.click(screen.getByRole('button', { name: /^Незавершённые$/i }));
    await waitFor(() => {
      expect(
        fetchRecords.some(
          (r) => r.pathname === '/api/v1/attempts/me' && r.params.get('status') === 'unfinished',
        ),
      ).toBe(true);
    });
    const unfinishedCard = (await screen.findByText('Пробник 290')).closest('article, li, div');
    expect(unfinishedCard).not.toBeNull();
    const resumeLink = screen.getByRole('link', { name: /Продолжить/i });
    expect(resumeLink).toHaveAttribute('href', '/v/ABC123?resume=290');
  });

  it('AC-11.7: /progress guest mode uses local journal, filters by subject, never calls server stats/history', async () => {
    localStorage.setItem(
      'ege_attempt_journal_v1',
      JSON.stringify([
        {
          attempt_id: 1,
          attempt_token: 'tok-1',
          variant_share_code: 'MATH01',
          variant_title: 'Гостевой пробник 1',
          subject_slug: 'math_prof',
          is_full_kim: true,
          status: 'completed',
          primary_score: 20,
          max_primary_score: 32,
          test_score_100: 74,
          started_at: '2026-12-01T10:00:00Z',
          finished_at: '2026-12-01T12:00:00Z',
        },
        {
          attempt_id: 2,
          attempt_token: 'tok-2',
          variant_share_code: 'MATH02',
          variant_title: 'Гостевой пробник 2',
          subject_slug: 'math_prof',
          is_full_kim: true,
          status: 'completed',
          primary_score: 24,
          max_primary_score: 32,
          test_score_100: 86,
          started_at: '2026-12-02T10:00:00Z',
          finished_at: '2026-12-02T12:30:00Z',
        },
        {
          attempt_id: 3,
          attempt_token: 'tok-3',
          variant_share_code: 'PHYS01',
          variant_title: 'Физический пробник',
          subject_slug: 'physics',
          is_full_kim: true,
          status: 'completed',
          primary_score: 10,
          max_primary_score: 45,
          test_score_100: 41,
          started_at: '2026-12-03T10:00:00Z',
          finished_at: '2026-12-03T12:00:00Z',
        },
      ]),
    );

    const user = userEvent.setup();
    renderApp('/progress');

    expect(await screen.findByText(/Гостевой режим/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Войти/i })).toBeInTheDocument();
    expect(await screen.findByText('Гостевой пробник 2')).toBeInTheDocument();
    expect(screen.queryByText('Физический пробник')).not.toBeInTheDocument();
    // (74 + 86) / 2 = 80
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(screen.getByText('+12')).toBeInTheDocument();
    expect(
      fetchRecords.some(
        (r) => r.pathname === '/api/v1/attempts/me' || r.pathname === '/api/v1/stats/me',
      ),
    ).toBe(false);

    await user.click(screen.getByRole('button', { name: /^Физика$/i }));
    expect(await screen.findByText('Физический пробник')).toBeInTheDocument();
    expect(screen.queryByText('Гостевой пробник 2')).not.toBeInTheDocument();
  });

  it('AC-11.7: corrupt local journal JSON degrades to an empty state without crashing', async () => {
    localStorage.setItem('ege_attempt_journal_v1', '{corrupt-json');
    renderApp('/progress');
    expect(await screen.findByText(/Гостевой режим/i)).toBeInTheDocument();
    expect(await screen.findByText(/Пока нет|Нет работ|пуст/i)).toBeInTheDocument();
  });

  it('AC-11.8: plain /v/:code offers explicit resume choice and restores server draft on click', async () => {
    localStorage.setItem(
      'ege_active_attempt_ABC123',
      JSON.stringify({
        attempt: {
          attempt_id: 77,
          attempt_token: 'tok-local-77',
          variant_share_code: 'ABC123',
          status: 'in_progress',
          started_at: '2026-12-20T10:00:00Z',
          time_limit_min: 235,
        },
        stage: 'in_progress',
        part2Tasks: [],
      }),
    );
    sessionPayloads[77] = {
      attempt_id: 77,
      variant_share_code: 'ABC123',
      status: 'in_progress',
      started_at: '2026-12-20T10:00:00Z',
      time_limit_min: 235,
      attempt_token: 'tok-server-77',
      answers: { '201': '55' },
      part2_tasks: [],
      self_scores: {},
      result: null,
    };

    const user = userEvent.setup();
    renderApp('/v/ABC123');

    expect(await screen.findByRole('button', { name: /^Начать вариант$/i })).toBeInTheDocument();
    expect(screen.queryAllByLabelText(/Ответ:/i)).toHaveLength(0);
    const resumeBtn = screen.getByRole('button', { name: /^Продолжить работу$/i });
    expect(resumeBtn).toBeInTheDocument();

    await user.click(resumeBtn);
    await screen.findAllByLabelText(/Ответ:/i);
    const input = screen.getAllByLabelText(/Ответ:/i)[0] as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('55'));
    expect(localStorage.getItem('ege_attempt_token_77')).toBe('tok-server-77');
  });

  it('AC-11.8 & Spec 10: /v/:code?resume=:id restores answers and uses returned token on submit-part1', async () => {
    sessionPayloads[77] = {
      attempt_id: 77,
      variant_share_code: 'ABC123',
      status: 'in_progress',
      started_at: new Date().toISOString(),
      time_limit_min: 235,
      attempt_token: 'tok-session-server',
      answers: { '201': '42' },
      part2_tasks: [],
      self_scores: {},
      result: null,
    };
    submitPart1Override = {
      attempt_id: 77,
      status: 'completed',
      part2_tasks: [],
      result: { ...MIXED_RESULT, attempt_id: 77 },
    };

    const user = userEvent.setup();
    renderApp('/v/ABC123?resume=77');

    await screen.findAllByLabelText(/Ответ:/i);
    const input = screen.getAllByLabelText(/Ответ:/i)[0] as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('42'));
    await user.click(screen.getByRole('button', { name: /Завершить и проверить/i }));

    await waitFor(() => {
      const submit = fetchRecords.find(
        (r) => r.pathname === '/api/v1/attempts/77/submit-part1' && r.method === 'POST',
      );
      expect(submit?.attemptToken).toBe('tok-session-server');
    });
  });

  it('AC-11.8: corrupt active-attempt and draft JSON never crashes variant landing', async () => {
    localStorage.setItem('ege_active_attempt_ABC123', '{not-json');
    localStorage.setItem('ege_attempt_draft_88', '{broken');
    renderApp('/v/ABC123');
    expect(await screen.findByRole('button', { name: /^Начать вариант$/i })).toBeInTheDocument();
  });

  it('AC-11.9: debounced draft autosave posts answers without submitting and completion cleans drafts', async () => {
    renderApp('/v/ABC123');
    await screen.findByRole('button', { name: /^Начать вариант$/i });

    fireEvent.click(screen.getByRole('button', { name: /^Начать вариант$/i }));
    await screen.findAllByLabelText(/Ответ:/i);
    const input = screen.getAllByLabelText(/Ответ:/i)[0];
    fireEvent.change(input, { target: { value: '19' } });

    await waitFor(
      () => {
        const draftCall = fetchRecords.find(
          (r) => r.pathname === '/api/v1/attempts/88/draft' && r.method === 'POST',
        );
        expect(draftCall).toBeDefined();
        expect(draftCall?.attemptToken).toBe('tok-test-123');
        expect((draftCall?.body?.answers as Record<string, string>)['201']).toBe('19');
      },
      { timeout: 3500 },
    );
    expect(fetchRecords.some((r) => r.pathname.endsWith('/submit-part1'))).toBe(false);

    expect(JSON.parse(localStorage.getItem('ege_attempt_journal_v1') ?? '[]')).toEqual(
      expect.arrayContaining([expect.objectContaining({ attempt_id: 88, status: 'in_progress' })]),
    );

    fireEvent.click(screen.getByRole('button', { name: /Завершить и проверить/i }));
    await screen.findByText(/Протокол проверки варианта/i);

    expect(localStorage.getItem('ege_active_attempt_ABC123')).toBeNull();
    expect(localStorage.getItem('ege_attempt_draft_88')).toBeNull();
    expect(localStorage.getItem('ege_attempt_token_88')).toBe('tok-test-123');
    const journal = JSON.parse(localStorage.getItem('ege_attempt_journal_v1') ?? '[]') as Array<Record<string, unknown>>;
    expect(journal.find((e) => e.attempt_id === 88)).toMatchObject({
      status: 'completed',
      test_score_100: 86,
    });
  }, 10000);

  it('AC-11.10: protocol filters mistakes, builds exact mistake variant and resets cleanly to landing', async () => {
    const user = userEvent.setup();
    const firstRender = renderApp('/v/ABC123?attempt=88');

    expect(await screen.findByText(/Протокол проверки варианта/i)).toBeInTheDocument();
    expect(screen.getByText(/Задача АЛЬФА про числа/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Ошибки и недочёты/i }));
    expect(screen.queryByText('Задача АЛЬФА про числа.')).not.toBeInTheDocument();
    expect(screen.getByText('Задача БЕТА про производную.')).toBeInTheDocument();
    expect(screen.getByText('Задача ГАММА про логарифмы.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Собрать работу над ошибками/i }));
    await waitFor(() => expect(createVariantCalls).toHaveLength(1));
    expect(createVariantCalls[0].task_ids).toEqual([202, 203]);
    expect(createVariantCalls[0].is_full_kim).toBe(false);
    expect(createVariantCalls[0].time_limit_min).toBeNull();
    expect(await screen.findByText('Работа над ошибками — Пробник ЕГЭ №1')).toBeInTheDocument();

    firstRender.unmount();
    renderApp('/v/ABC123?attempt=88');
    await screen.findByText(/Протокол проверки варианта/i);
    await user.click(screen.getByRole('link', { name: /К странице варианта/i }));
    expect(await screen.findByRole('button', { name: /^Начать вариант$/i })).toBeInTheDocument();
    expect(screen.queryByText(/Протокол проверки варианта/i)).not.toBeInTheDocument();
  });

  it('AC-11.11: author sees class analytics and all review links, peer sees only authorized links', async () => {
    const submissions = [
      {
        attempt_id: 101,
        participant_name: 'alex_ege',
        is_guest: false,
        status: 'completed' as const,
        primary_score: 5,
        max_primary_score: 6,
        test_score_100: null,
        finished_at: '2026-12-01T12:00:00Z',
      },
      {
        attempt_id: 102,
        participant_name: 'maria_other',
        is_guest: false,
        status: 'completed' as const,
        primary_score: 4,
        max_primary_score: 6,
        test_score_100: null,
        finished_at: '2026-12-01T12:10:00Z',
      },
      {
        attempt_id: 103,
        participant_name: 'Гость без токена',
        is_guest: true,
        status: 'completed' as const,
        primary_score: 3,
        max_primary_score: 6,
        test_score_100: null,
        finished_at: '2026-12-01T12:20:00Z',
      },
    ];
    const analytics = {
      completed_count: 3,
      avg_primary_pct: 66.7,
      avg_test_score: null,
      hardest_tasks: [
        {
          task_id: 202,
          order_index: 2,
          kim_number: 8,
          part: 1,
          max_score_rate_pct: 33.3,
          avg_score_pct: 33.3,
        },
      ],
    };

    // Author view
    authAs('student', 'teacher_ivanov', 1);
    variantPayload = { ...BASE_VARIANT, is_author: true, submissions, class_analytics: analytics };
    const user = userEvent.setup();
    const authorRender = renderApp('/v/ABC123');
    expect(await screen.findByText(/Аналитика группы|Аналитика класса/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Таблица результатов/i }));
    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: /^Разбор$/i })).toHaveLength(3);
    });
    authorRender.unmount();
    localStorage.clear();

    // Non-author peer view
    currentUser = { id: 5, email: 'alex@example.com', username: 'alex_ege', role: 'student' };
    localStorage.setItem('ege_access_token', 'jwt-peer');
    localStorage.setItem('ege_attempt_token_103', 'tok-guest-103');
    variantPayload = { ...BASE_VARIANT, is_author: false, submissions, class_analytics: null };
    renderApp('/v/ABC123');
    expect(await screen.findByText('Пробник ЕГЭ №1')).toBeInTheDocument();
    expect(screen.queryByText(/Аналитика группы|Аналитика класса/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Таблица результатов/i }));

    const links = await screen.findAllByRole('link', { name: /^Разбор$/i });
    const hrefs = links.map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/v/ABC123?attempt=101');
    expect(hrefs).toContain('/v/ABC123?attempt=103');
    expect(hrefs).not.toContain('/v/ABC123?attempt=102');
  });

  it('AC-11.12 & Profile: /progress linked from navbar, home and profile without breaking existing links', async () => {
    const homeRender = renderApp('/');
    await screen.findByText('ЕГЭ — по номерам, а не наугад.');
    const desktopNav = screen.getByRole('navigation', { name: /Основная навигация/i });
    expect(within(desktopNav).getByRole('link', { name: /Прогресс/i })).toHaveAttribute(
      'href',
      '/progress',
    );
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: /История и прогресс/i })).toHaveAttribute(
      'href',
      '/progress',
    );
    expect(within(main).getByRole('link', { name: /Перейти в профиль/i })).toBeInTheDocument();

    homeRender.unmount();
    authAs('student');
    statsPayload = { ...EXTENDED_STATS, total_solved: 12, total_correct: 9, accuracy_pct: 75 };
    renderApp('/profile');
    const fullProgressLink = await screen.findByRole('link', { name: /Полная история и график пробников/i });
    expect(fullProgressLink).toHaveAttribute('href', '/progress');
    expect(screen.getByText(/Уникальных задач/i)).toBeInTheDocument();
  });
});
