import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import indexHtml from '../../index.html?raw';
import { AppShell } from '../App';
import type { StudentStatsResponse, SubjectSpec } from '../types/api';

const SUBJECTS: SubjectSpec[] = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: [
      { kim_number: 1, part: 1, answer_type: 'number', max_primary_score: 1 },
      { kim_number: 2, part: 1, answer_type: 'number', max_primary_score: 1 },
    ],
  },
  {
    id: 2,
    slug: 'math_base',
    title: 'Математика (база)',
    total_kim_tasks: 21,
    max_primary_score: 21,
    default_duration_min: 180,
    scale_type: 'grade_5',
    kim_structure: [
      { kim_number: 1, part: 1, answer_type: 'number', max_primary_score: 1 },
    ],
  },
];

const STATS_MATH_PROF: StudentStatsResponse = {
  subject_slug: 'math_prof',
  total_solved: 18,
  total_correct: 14,
  accuracy_pct: 77.8,
  by_kim: [
    { kim_number: 1, part: 1, attempted: 10, correct: 8, accuracy_pct: 80 },
    { kim_number: 2, part: 1, attempted: 8, correct: 6, accuracy_pct: 75 },
  ],
  recent_attempts: [],
  my_variants: [],
  exam_summary: {
    completed_attempts: 2,
    unfinished_attempts: 0,
    full_kim_completed: 2,
    avg_test_score: 76,
    best_test_score: 82,
    last_test_score: 82,
    test_score_delta: 6,
    avg_primary_pct: 70,
    avg_duration_min: 150,
  },
};

function makeJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderApp(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppShell />
    </MemoryRouter>,
  );
}

describe('Spec 15: Material 3 Expressive x Axioma Grid redesign', () => {
  let authed = false;

  beforeEach(() => {
    authed = false;
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.documentElement.classList.remove('dark');
    vi.restoreAllMocks();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(url, 'http://localhost');
      if (parsed.pathname === '/api/v1/auth/me') {
        return authed
          ? makeJson({ id: 7, email: 'student@example.com', username: 'm3_student', role: 'student' })
          : makeJson({ detail: 'Unauthorized' }, 401);
      }
      if (parsed.pathname === '/api/v1/subjects') {
        return makeJson(SUBJECTS);
      }
      if (parsed.pathname.endsWith('/topics')) {
        return makeJson([]);
      }
      if (parsed.pathname === '/api/v1/stats/me') {
        const slug = parsed.searchParams.get('subject') ?? 'math_prof';
        return makeJson({
          ...STATS_MATH_PROF,
          subject_slug: slug,
          exam_summary: {
            ...STATS_MATH_PROF.exam_summary,
            last_test_score: slug === 'math_base' ? 4 : 82,
          },
        });
      }
      if (parsed.pathname === '/api/v1/tasks') {
        return makeJson({ items: [], total: 0, page: 1, page_size: 20 });
      }
      return makeJson({ detail: 'Not found' }, 404);
    });
  });

  it('AC-15.1: theme toggle switches light/dark, persists to localStorage and survives remount', async () => {
    const user = userEvent.setup();
    const first = renderApp('/');

    const toggle = screen.getAllByRole('button', { name: /Переключить тему/i })[0];
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    await user.click(toggle);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('ege_theme_v1')).toBe('dark');

    first.unmount();
    renderApp('/');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('AC-15.2: ScoreGoal on home opens a native <dialog> supporting both 1-100 and grade_5 (3-5) scales', async () => {
    authed = true;
    localStorage.setItem('ege_access_token', 'jwt-m3');
    const user = userEvent.setup();

    renderApp('/');
    const setGoalBtn = await screen.findByRole('button', { name: 'Поставить цель' });
    await user.click(setGoalBtn);

    const dialog = document.querySelector('dialog[open]') as HTMLDialogElement | null;
    expect(dialog).not.toBeNull();
    const input = within(dialog!).getByLabelText('Цель в баллах') as HTMLInputElement;
    expect(input.min).toBe('1');
    expect(input.max).toBe('100');

    fireEvent.change(input, { target: { value: '94' } });
    await user.click(within(dialog!).getByRole('button', { name: 'Сохранить цель' }));

    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(await screen.findByText('До цели — 12 баллов')).toBeInTheDocument();

    // Switch to math_base -> 5-point grade scale
    await user.click(screen.getByRole('button', { name: 'Математика (база)' }));
    await user.click(await screen.findByRole('button', { name: 'Поставить цель' }));

    const baseDialog = document.querySelector('dialog[open]') as HTMLDialogElement | null;
    expect(baseDialog).not.toBeNull();
    const baseInput = within(baseDialog!).getByLabelText('Целевая оценка (3–5)') as HTMLInputElement;
    expect(baseInput.min).toBe('3');
    expect(baseInput.max).toBe('5');

    fireEvent.change(baseInput, { target: { value: '5' } });
    await user.click(within(baseDialog!).getByRole('button', { name: 'Сохранить цель' }));
    expect(await screen.findByText('До оценки «5» — 1')).toBeInTheDocument();
  });

  it('AC-15.3: Navbar renders floating 3-pill structure with aria-current and mobile Escape drawer', async () => {
    const user = userEvent.setup();
    renderApp('/bank');

    const header = screen.getByRole('banner');
    expect(header.querySelector('.header-pill-brand')).not.toBeNull();
    expect(header.querySelector('.header-pill-nav')).not.toBeNull();
    expect(header.querySelector('.header-pill-account')).not.toBeNull();

    const mainNav = within(header).getByRole('navigation', { name: 'Основная навигация' });
    expect(within(mainNav).getByRole('link', { name: /Банк заданий/i })).toHaveAttribute('aria-current', 'page');

    const menuBtn = screen.getByRole('button', { name: 'Открыть меню' });
    expect(menuBtn).toHaveAttribute('aria-controls', 'mobile-navigation');
    await user.click(menuBtn);
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
  });

  it('AC-15.4: AppShell uses axioma-grid-bg and StudyDashboard renders hero-dot-grid Bento layout', async () => {
    authed = true;
    localStorage.setItem('ege_access_token', 'jwt-m3');
    const { container } = renderApp('/');

    const shell = container.querySelector('.app-shell');
    expect(shell).not.toBeNull();
    expect(shell?.classList.contains('axioma-grid-bg')).toBe(true);

    expect(await screen.findByRole('heading', { name: /Здравствуйте, m3_student/i })).toBeVisible();
    expect(await screen.findByText('Уникальных задач')).toBeVisible();
    expect(container.querySelector('.hero-dot-grid')).not.toBeNull();
    expect(screen.getByText('Решены верно сейчас')).toBeVisible();
    expect(screen.getByText('Точность последних решений')).toBeVisible();
    expect(screen.getByLabelText('Код варианта')).toBeVisible();
  });

  it('AC-15.5: preloads Manrope, Golos Text and JetBrains Mono locally with zero external CDN refs', () => {
    expect(indexHtml).toContain('href="/fonts/Manrope-Variable.ttf"');
    expect(indexHtml).toContain('href="/fonts/GolosText-Variable.ttf"');
    expect(indexHtml).toContain('href="/fonts/JetBrainsMono-Variable.ttf"');

    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com/i);
    expect(indexHtml).not.toMatch(/cdn\.tailwindcss\.com/i);
    expect(indexHtml).not.toMatch(/material\+symbols/i);
    expect(indexHtml).toMatch(/name="color-scheme"\s+content="light dark"/i);
    expect(indexHtml).toMatch(/src="\/theme-init\.js"/i);
  });
});
