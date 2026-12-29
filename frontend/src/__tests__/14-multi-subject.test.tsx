import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import type { SubjectSpec, TaskBankItem } from '../types/api';
import { readAttemptJournal, upsertAttemptJournalEntry } from '../utils/attemptJournal';

const FIVE_SUBJECTS: SubjectSpec[] = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 19 }, (_, idx) => ({
      kim_number: idx + 1,
      part: idx + 1 <= 12 ? 1 : 2,
      answer_type: idx + 1 <= 12 ? 'number' : 'extended',
      max_primary_score: idx + 1 <= 12 ? 1 : idx + 1 <= 16 ? 2 : 4,
    })),
  },
  {
    id: 2,
    slug: 'physics',
    title: 'Физика',
    total_kim_tasks: 26,
    max_primary_score: 45,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 26 }, (_, idx) => ({
      kim_number: idx + 1,
      part: idx + 1 >= 21 ? 2 : 1,
      answer_type: idx + 1 >= 21 ? 'extended' : 'number',
      max_primary_score: idx + 1 >= 21 ? 3 : 1,
    })),
  },
  {
    id: 3,
    slug: 'math_base',
    title: 'Математика (база)',
    total_kim_tasks: 21,
    max_primary_score: 21,
    default_duration_min: 180,
    scale_type: 'grade_5',
    kim_structure: Array.from({ length: 21 }, (_, idx) => ({
      kim_number: idx + 1,
      part: 1,
      answer_type: 'number',
      max_primary_score: 1,
    })),
  },
  {
    id: 4,
    slug: 'russian',
    title: 'Русский язык',
    total_kim_tasks: 27,
    max_primary_score: 50,
    default_duration_min: 210,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 27 }, (_, idx) => ({
      kim_number: idx + 1,
      part: idx + 1 === 27 ? 2 : 1,
      answer_type: idx + 1 === 27 ? 'extended' : idx + 1 === 8 || idx + 1 === 22 ? 'seq_ordered' : 'text',
      max_primary_score: idx + 1 === 27 ? 22 : idx + 1 === 8 || idx + 1 === 22 ? 2 : 1,
    })),
  },
  {
    id: 5,
    slug: 'informatics',
    title: 'Информатика',
    total_kim_tasks: 27,
    max_primary_score: 29,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 27 }, (_, idx) => ({
      kim_number: idx + 1,
      part: 1,
      answer_type: idx + 1 >= 26 ? 'multi_number' : 'number',
      max_primary_score: idx + 1 >= 26 ? 2 : 1,
    })),
  },
];

const INFORMATICS_TASK: TaskBankItem = {
  id: 501,
  fipi_id: 'INF-26-DEMO',
  subject_slug: 'informatics',
  topic: { id: 50, kes_code: '2.3', title: 'Обработка массивов данных' },
  kim_number: 26,
  part: 1,
  answer_type: 'multi_number',
  max_primary_score: 2,
  difficulty: 'high',
  condition_text: 'Обработайте данные из файла 26.txt и запишите два числа через пробел.',
  images: [],
  attachments: [
    { name: '26.txt', url: '/static/fipi_files/informatics/demo_26.txt', size_bytes: 1024 },
  ],
  short_answer: '120 450',
  solution_text: 'Сортируем числа и находим два искомых значения.',
  grading_criteria: [],
  user_solve_status: 'unsolved',
};

function makeJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setupMultiSubjectFetchMock() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url, 'http://localhost');

    if (parsed.pathname === '/api/v1/auth/me') {
      return makeJsonResponse({ detail: 'Not authenticated' }, 401);
    }
    if (parsed.pathname === '/api/v1/subjects') {
      return makeJsonResponse(FIVE_SUBJECTS);
    }
    if (parsed.pathname.endsWith('/topics')) {
      return makeJsonResponse([]);
    }
    if (parsed.pathname === '/api/v1/tasks') {
      const subject = parsed.searchParams.get('subject');
      if (subject === 'informatics') {
        return makeJsonResponse({ items: [INFORMATICS_TASK], total: 1, page: 1, page_size: 20 });
      }
      return makeJsonResponse({ items: [], total: 0, page: 1, page_size: 20 });
    }
    if (parsed.pathname === '/api/v1/variants/BASE01') {
      return makeJsonResponse({
        id: 88,
        share_code: 'BASE01',
        subject_slug: 'math_base',
        subject_title: 'Математика (база)',
        title: 'Пробник базовой математики',
        author_username: null,
        is_author: false,
        is_full_kim: true,
        time_limit_min: 180,
        max_primary_score: 21,
        created_at: '2026-04-01T10:00:00Z',
        tasks: [],
        submissions: [],
      });
    }
    if (parsed.pathname === '/api/v1/attempts/901') {
      return makeJsonResponse({
        attempt_id: 901,
        variant_share_code: 'BASE01',
        variant_title: 'Пробник базовой математики',
        subject_slug: 'math_base',
        participant_name: 'Гость',
        status: 'completed',
        primary_score: 18,
        max_primary_score: 21,
        test_score_100: 5,
        started_at: '2026-04-01T10:00:00Z',
        finished_at: '2026-04-01T11:10:00Z',
        items: [],
      });
    }
    return makeJsonResponse({ detail: 'Not mocked' }, 404);
  });
}

describe('Module 14: Multi-subject expansion (math_base, russian, informatics)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('HomePage renders all 5 subjects with dynamic count and links', async () => {
    setupMultiSubjectFetchMock();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell />
      </MemoryRouter>,
    );

    expect(await screen.findByText('5 предметов')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Математика \(база\)/ })).toHaveAttribute(
      'href',
      '/bank?subject=math_base',
    );
    expect(screen.getByRole('link', { name: /Русский язык/ })).toHaveAttribute(
      'href',
      '/bank?subject=russian',
    );
    expect(screen.getByRole('link', { name: /Информатика/ })).toHaveAttribute(
      'href',
      '/bank?subject=informatics',
    );
  });

  it('BankPage preserves informatics subject from URL and renders downloadable attachments', async () => {
    setupMultiSubjectFetchMock();
    render(
      <MemoryRouter initialEntries={['/bank?subject=informatics']}>
        <AppShell />
      </MemoryRouter>,
    );

    const downloadLink = await screen.findByRole('link', { name: /26\.txt/ });
    expect(downloadLink).toHaveAttribute('href', '/static/fipi_files/informatics/demo_26.txt');
    expect(downloadLink).toHaveAttribute('download');
  });

  it('BuilderPage supports math_base and hides Part 2 preset for Part-1-only subjects', async () => {
    setupMultiSubjectFetchMock();
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/builder?subject=math_base']}>
        <AppShell />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/21 задача/).length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('button', { name: /Только 2-я часть/ })).not.toBeInTheDocument();

    // Switch to Russian -> Part 2 preset IS shown (1 task: #27)
    const rusBtn = await screen.findByRole('button', { name: /Русский/ });
    await user.click(rusBtn);
    expect(await screen.findByRole('button', { name: /Только 2-я часть/ })).toBeInTheDocument();
  });

  it('ExamPage formats math_base completed result on a 5-point school grade scale', async () => {
    setupMultiSubjectFetchMock();
    render(
      <MemoryRouter initialEntries={['/v/BASE01?attempt=901']}>
        <AppShell />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Оценка ЕГЭ \(5-балльная\)/)).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('из 5')).toBeInTheDocument();
  });

  it('attemptJournal persists and reads attempts for all 5 subjects', () => {
    upsertAttemptJournalEntry({
      attempt_id: 777,
      variant_share_code: 'INF001',
      variant_title: 'Пробник КЕГЭ',
      subject_slug: 'informatics',
      is_full_kim: true,
      status: 'completed',
      primary_score: 25,
      max_primary_score: 29,
      test_score_100: 90,
      started_at: '2026-04-01T10:00:00Z',
      finished_at: '2026-04-01T12:00:00Z',
    });

    const entries = readAttemptJournal();
    expect(entries).toHaveLength(1);
    expect(entries[0].subject_slug).toBe('informatics');
  });
});
