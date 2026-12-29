import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import type { SubjectSpec, TaskBankItem, TopicNode } from '../types/api';

const MOCK_SUBJECTS: SubjectSpec[] = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    kim_structure: Array.from({ length: 19 }, (_, idx) => {
      const kim = idx + 1;
      return {
        kim_number: kim,
        part: kim <= 12 ? 1 : 2,
        answer_type: kim <= 12 ? 'number' : 'extended',
        max_primary_score: kim <= 12 ? 1 : kim <= 16 ? 2 : 4,
      };
    }),
  },
  {
    id: 2,
    slug: 'physics',
    title: 'Физика',
    total_kim_tasks: 26,
    max_primary_score: 45,
    default_duration_min: 235,
    kim_structure: Array.from({ length: 26 }, (_, idx) => {
      const kim = idx + 1;
      const isPart2 = kim >= 21;
      return {
        kim_number: kim,
        part: isPart2 ? 2 : 1,
        answer_type: isPart2 ? 'extended' : kim === 5 ? 'seq_unordered' : 'number',
        max_primary_score: isPart2 ? 3 : kim === 5 ? 2 : 1,
      };
    }),
  },
];

const MOCK_TOPICS: TopicNode[] = [
  {
    id: 10,
    kes_code: '1',
    title: 'Алгебра и уравнения',
    parent_id: null,
    children: [
      { id: 11, kes_code: '1.1', title: 'Логарифмические уравнения', parent_id: 10, children: [] },
    ],
  },
];

const TASK_PART1: TaskBankItem = {
  id: 101,
  fipi_id: 'FIPI-M01',
  subject_slug: 'math_prof',
  topic: { id: 11, kes_code: '1.1', title: 'Логарифмические уравнения' },
  kim_number: 1,
  part: 1,
  answer_type: 'number',
  max_primary_score: 1,
  difficulty: 'basic',
  condition_text: 'Найдите корень уравнения $2x + 1 = 0$.',
  images: [],
  short_answer: '-0.5',
  solution_text: 'Перенесём 1 вправо: $2x = -1 \\Rightarrow x = -0.5$.',
  grading_criteria: [],
  user_solve_status: null,
};

const TASK_PART1_SEQ: TaskBankItem = {
  id: 102,
  fipi_id: 'FIPI-P05',
  subject_slug: 'math_prof',
  topic: { id: 10, kes_code: '1', title: 'Алгебра и уравнения' },
  kim_number: 5,
  part: 1,
  answer_type: 'seq_unordered',
  max_primary_score: 2,
  difficulty: 'medium',
  condition_text: 'Выберите все верные утверждения.',
  images: [],
  short_answer: '14',
  solution_text: 'Верны утверждения 1 и 4.',
  grading_criteria: [],
  user_solve_status: null,
};

const TASK_PART2: TaskBankItem = {
  id: 113,
  fipi_id: 'FIPI-M13',
  subject_slug: 'math_prof',
  topic: { id: 11, kes_code: '1.1', title: 'Логарифмические уравнения' },
  kim_number: 13,
  part: 2,
  answer_type: 'extended',
  max_primary_score: 2,
  difficulty: 'high',
  condition_text: 'а) Решите уравнение $\\cos 2x = 1$. б) Найдите корни на $[0; \\pi]$.',
  images: [],
  short_answer: null,
  solution_text: 'Решение: $2x = 2\\pi k \\Rightarrow x = \\pi k$.',
  grading_criteria: [
    { score: 2, description: 'Обоснованно получены верные ответы в обоих пунктах' },
    { score: 1, description: 'Верно решён только пункт а)' },
  ],
  user_solve_status: null,
};

function renderWithRouter(initialEntries: string[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppShell />
    </MemoryRouter>,
  );
}

describe('Module 07: FIPI Task Bank (/bank) and Variant Builder (/builder)', () => {
  const fetchCalls: Array<{ url: string; method: string; body?: unknown }> = [];

  beforeEach(() => {
    fetchCalls.length = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const parsedBody =
        typeof init?.body === 'string' && init.body.length > 0 ? JSON.parse(init.body) : undefined;
      fetchCalls.push({ url, method, body: parsedBody });

      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
      }
      if (url.endsWith('/api/v1/subjects')) {
        return new Response(JSON.stringify(MOCK_SUBJECTS), { status: 200 });
      }
      if (url.includes('/api/v1/subjects/') && url.endsWith('/topics')) {
        return new Response(JSON.stringify(MOCK_TOPICS), { status: 200 });
      }
      if (url.includes('/api/v1/tasks/101/check') && method === 'POST') {
        return new Response(
          JSON.stringify({
            is_correct: true,
            match_status: 'correct',
            awarded_primary_score: 1,
            max_primary_score: 1,
            correct_answer: '-0.5',
            solution_text: TASK_PART1.solution_text,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/tasks/102/check') && method === 'POST') {
        return new Response(
          JSON.stringify({
            is_correct: false,
            match_status: 'partial',
            awarded_primary_score: 1,
            max_primary_score: 2,
            correct_answer: '14',
            solution_text: TASK_PART1_SEQ.solution_text,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/tasks')) {
        return new Response(
          JSON.stringify({
            items: [TASK_PART1, TASK_PART1_SEQ, TASK_PART2],
            total: 3,
            page: 1,
            page_size: 20,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/variants/generate-preview') && method === 'POST') {
        const fullTasks: TaskBankItem[] = Array.from({ length: 19 }, (_, idx) => ({
          ...TASK_PART1,
          id: 500 + idx + 1,
          fipi_id: `FIPI-FULL-${idx + 1}`,
          kim_number: idx + 1,
          part: idx + 1 <= 12 ? 1 : 2,
          answer_type: idx + 1 <= 12 ? 'number' : 'extended',
          max_primary_score: idx + 1 <= 12 ? 1 : idx + 1 <= 16 ? 2 : 4,
          condition_text: `Сгенерированная задача №${idx + 1}`,
        }));
        return new Response(JSON.stringify({ tasks: fullTasks, warnings: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/variants/swap-task') && method === 'POST') {
        const req = parsedBody as { kim_number: number };
        const swapped: TaskBankItem = {
          ...TASK_PART1,
          id: 999,
          fipi_id: 'FIPI-SWAPPED-999',
          kim_number: req.kim_number,
          condition_text: 'Новая заменённая задача $x = 42$',
        };
        return new Response(JSON.stringify(swapped), { status: 200 });
      }
      if (url.endsWith('/api/v1/variants') && method === 'POST') {
        const req = parsedBody as { title: string; is_full_kim: boolean; time_limit_min: number | null; task_ids: number[] };
        return new Response(
          JSON.stringify({
            id: 77,
            share_code: 'K9P4M2',
            subject_slug: 'math_prof',
            title: req.title,
            is_full_kim: req.is_full_kim,
            time_limit_min: req.time_limit_min,
            task_count: req.task_ids.length,
            max_primary_score: 32,
            created_at: '2026-05-01T10:00:00Z',
          }),
          { status: 201 },
        );
      }

      return new Response(JSON.stringify({ detail: `Unhandled ${method} ${url}` }), { status: 404 });
    });
  });

  it('AC-12.2: collapsible filters and removable numbers', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/bank']);
    const toggle = await screen.findByRole('button', { name: 'Фильтры' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('button', { name: '№1' }));
    await user.click(screen.getByRole('button', { name: 'Снять №1' }));
    expect(screen.getByRole('button', { name: '№1' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('AC-12.2: batches search keystrokes', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/bank']);
    await user.type(await screen.findByPlaceholderText(/Поиск|ФИПИ/i), 'abc');
    await waitFor(() => expect(fetchCalls.some(c => c.url.includes('q=abc'))).toBe(true));
    expect(fetchCalls.filter(c => c.url.includes('q='))).toHaveLength(1);
  });

  it('AC-12.3: quick plan with adjustable counts', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/builder']);
    await user.click(await screen.findByRole('button', { name: /Быстрая тренировка/ }));
    expect(screen.getByRole('button', { name: /Подобрать задачи .5./ })).toBeEnabled();
    expect(screen.getByLabelText('Состав варианта')).toHaveTextContent('№5');
    expect(screen.queryByText(/Опубликовать вариант/)).toBeNull();
    await user.click(screen.getByText('Настроить номера'));
    await user.click(screen.getByLabelText('Увеличить №1'));
    expect(screen.getByRole('button', { name: /Подобрать задачи .6./ })).toBeEnabled();
  });

  it('AC-07.2: switches subjects, applies KIM/difficulty/search filters, shows total count, and resets filters', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/bank']);

    expect(await screen.findByText(/Найдено задач:\s*3/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '№19' })).toBeInTheDocument();

    // Switch to Physics -> 26 KIM chips appear
    await user.click(screen.getByRole('button', { name: /Физика/i }));
    expect(await screen.findByRole('button', { name: '№26' })).toBeInTheDocument();

    // Switch back to Math, select KIM №1 and difficulty Базовый, type search query
    await user.click(screen.getByRole('button', { name: /Профильная математика/i }));
    await user.click(await screen.findByRole('button', { name: '№1' }));
    await user.click(screen.getByLabelText(/Базовый/i));

    const searchInput = screen.getByPlaceholderText(/Поиск|ФИПИ/i);
    await user.type(searchInput, 'FIPI-M01');

    await waitFor(() => {
      const matchingCall = fetchCalls.find(
        (c) =>
          c.url.includes('/api/v1/tasks') &&
          c.url.includes('kim_numbers=1') &&
          c.url.includes('difficulty=basic') &&
          c.url.includes('FIPI-M01'),
      );
      expect(matchingCall).toBeDefined();
    });

    await user.click(screen.getByRole('button', { name: /Сбросить фильтры/i }));
    expect(searchInput).toHaveValue('');
  });

  it('AC-07.3: checks Part 1 answers inline with exact and partial credit feedback and toggles solution spoilers', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/bank']);

    const card1 = (await screen.findByText('FIPI-M01')).closest('article');
    expect(card1).not.toBeNull();

    const input1 = within(card1!).getByPlaceholderText(/ответ/i);
    await user.type(input1, '-0,5');
    await user.click(within(card1!).getByRole('button', { name: /Проверить/i }));

    expect(await within(card1!).findByText(/Верно/i)).toBeInTheDocument();

    // Partial credit check on Task 102
    const card2 = screen.getByText('FIPI-P05').closest('article');
    expect(card2).not.toBeNull();
    const input2 = within(card2!).getByPlaceholderText(/ответ/i);
    await user.type(input2, '1');
    await user.click(within(card2!).getByRole('button', { name: /Проверить/i }));
    expect(await within(card2!).findByText(/Частично верно/i)).toBeInTheDocument();

    // Toggle spoiler on Part 2 task card -> shows grading criteria
    const card3 = screen.getByText('FIPI-M13').closest('article');
    expect(card3).not.toBeNull();
    await user.click(within(card3!).getByRole('button', { name: /Показать ответ и решение/i }));
    expect(await within(card3!).findByText(/Обоснованно получены верные ответы/i)).toBeInTheDocument();
  });

  it('AC-07.4: adds tasks to persistent Variant Cart and shows floating bottom cart bar', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/bank']);

    const card1 = (await screen.findByText('FIPI-M01')).closest('article')!;
    const card2 = screen.getByText('FIPI-P05').closest('article')!;

    await user.click(within(card1).getByRole('button', { name: /В вариант/i }));
    await user.click(within(card2).getByRole('button', { name: /В вариант/i }));

    expect(within(card1).getByRole('button', { name: /В варианте/i })).toBeInTheDocument();
    expect(screen.getByText(/В варианте:\s*2/i)).toBeInTheDocument();

    const stored = JSON.parse(localStorage.getItem('ege_variant_cart_v1') ?? '{}');
    expect(stored.math_prof).toHaveLength(2);

    // Navigate directly from floating bar to /builder
    await user.click(screen.getByRole('button', { name: /Открыть в конструкторе/i }));
    expect(await screen.findByText(/Конструктор варианта/i)).toBeInTheDocument();
    expect(screen.getByText('FIPI-M01')).toBeInTheDocument();
  });

  it('AC-07.5, AC-07.6 & AC-07.7: generates full-KIM preset, swaps task via swap-task, publishes variant, and renders QR Share Modal', async () => {
    const user = userEvent.setup();
    renderWithRouter(['/builder']);

    expect(await screen.findByText(/Конструктор варианта/i)).toBeInTheDocument();

    // Select 1-click Full KIM preset and generate tasks
    const fullPresetBtn = screen.getByRole('button', { name: /Полный вариант ЕГЭ-2026/i });
    const part1PresetBtn = screen.getByRole('button', { name: /Только 1-я часть/i });
    const part2PresetBtn = screen.getByRole('button', { name: /Только 2-я часть/i });

    await user.click(part1PresetBtn);
    expect(part1PresetBtn).toHaveAttribute('aria-pressed', 'true');
    expect(fullPresetBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(part2PresetBtn);
    expect(part2PresetBtn).toHaveAttribute('aria-pressed', 'true');
    expect(part1PresetBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(fullPresetBtn);
    expect(fullPresetBtn).toHaveAttribute('aria-pressed', 'true');
    expect(part2PresetBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: /Подобрать задачи/i }));

    expect(await screen.findByText('FIPI-FULL-1')).toBeInTheDocument();
    expect(screen.getByText('FIPI-FULL-19')).toBeInTheDocument();

    // Auto-detected full KIM checkbox is checked
    const fullKimCheckbox = screen.getByRole('checkbox', {
      name: /Полный вариант КИМ/i,
    });
    expect(fullKimCheckbox).toBeChecked();

    // Click Заменить on task #1
    const firstPreviewCard = screen.getByText('FIPI-FULL-1').closest('article')!;
    await user.click(within(firstPreviewCard).getByRole('button', { name: /Заменить/i }));

    expect(await screen.findByText('FIPI-SWAPPED-999')).toBeInTheDocument();
    const swapCall = fetchCalls.find((c) => c.url.endsWith('/api/v1/variants/swap-task'));
    expect(swapCall).toBeDefined();
    expect((swapCall?.body as { exclude_task_ids: number[] }).exclude_task_ids).toContain(501);

    // Enter variant title and publish
    const titleInput = screen.getByLabelText(/Название варианта/i);
    await user.clear(titleInput);
    await user.type(titleInput, 'Тренировочный вариант №1');
    await user.click(screen.getByRole('button', { name: /Создать вариант/i }));

    // Verify Share Modal with /v/K9P4M2, Copy button, QR SVG, and Start button
    const modal = await screen.findByRole('dialog');
    expect(within(modal).getByText(/\/v\/K9P4M2/)).toBeInTheDocument();
    expect(within(modal).getByRole('button', { name: /Скопировать ссылку/i })).toBeInTheDocument();
    expect(modal.querySelector('svg')).not.toBeNull();
    expect(within(modal).getByRole('link', { name: /Начать решение/i })).toHaveAttribute(
      'href',
      '/v/K9P4M2',
    );
  });

  it('displays answer_unit next to the Part 1 answer input on TaskCard when provided', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/v1/subjects')) {
        return new Response(JSON.stringify(MOCK_SUBJECTS), { status: 200 });
      }
      if (url.includes('/topics')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/v1/tasks')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                ...TASK_PART1,
                fipi_id: 'FIPI-UNIT-1',
                subject_slug: 'physics',
                answer_unit: 'кПа',
              },
            ],
            total: 1,
            page: 1,
            page_size: 20,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    renderWithRouter(['/bank']);
    const card = (await screen.findByText('FIPI-UNIT-1')).closest('article')!;
    expect(within(card).getByTestId('answer-unit')).toHaveTextContent('кПа');
  });
});
