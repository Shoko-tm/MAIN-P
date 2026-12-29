import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import type { SubjectSpec, VariantDetail } from '../types/api';

const MOCK_SUBJECTS: SubjectSpec[] = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    kim_structure: [],
  },
  {
    id: 2,
    slug: 'physics',
    title: 'Физика',
    total_kim_tasks: 26,
    max_primary_score: 45,
    default_duration_min: 235,
    kim_structure: [],
  },
];

const MOCK_VARIANT: VariantDetail = {
  id: 1,
  share_code: 'ABC123',
  subject_slug: 'math_prof',
  subject_title: 'Профильная математика',
  title: 'Вариант по коду',
  author_username: null,
  is_author: false,
  is_full_kim: false,
  time_limit_min: 60,
  max_primary_score: 1,
  created_at: '2026-12-24T09:00:00Z',
  tasks: [],
  submissions: [],
};

function renderApp(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppShell />
    </MemoryRouter>,
  );
}

describe('Module 09: Product Home, responsive navigation and Open UI-informed design', () => {
  const fetchCalls: Array<{ url: string; method: string }> = [];

  beforeEach(() => {
    fetchCalls.length = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      fetchCalls.push({ url, method });

      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
      }
      if (url.endsWith('/api/v1/subjects')) {
        return new Response(JSON.stringify(MOCK_SUBJECTS), { status: 200 });
      }
      if (url.includes('/api/v1/subjects/') && url.endsWith('/topics')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/api/v1/variants/ABC123')) {
        return new Response(JSON.stringify(MOCK_VARIANT), { status: 200 });
      }
      if (url.includes('/api/v1/tasks')) {
        return new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ detail: `Unhandled ${method} ${url}` }), { status: 404 });
    });
  });

  it('AC-12.1: code entry precedes subject choices in the hero', () => {
    renderApp('/');
    const code = screen.getByLabelText('Код варианта');
    expect(code.closest('.home-hero')).toBeTruthy();
    expect(code.compareDocumentPosition(screen.getByLabelText('Выбор предмета')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('AC-09.1: renders a real home page with links to all key product destinations', () => {
    renderApp('/');
    const main = screen.getByRole('main');

    expect(within(main).getByRole('heading', { level: 1 })).toHaveTextContent(/ЕГЭ/i);
    expect(within(main).getByRole('link', { name: /Открыть банк заданий/i })).toHaveAttribute('href', '/bank');
    expect(within(main).getByRole('link', { name: /Собрать вариант/i })).toHaveAttribute('href', '/builder');
    expect(within(main).getByRole('link', { name: /Перейти в профиль/i })).toHaveAttribute('href', '/profile');
    expect(within(main).getByRole('link', { name: /Профильная математика/i })).toHaveAttribute(
      'href',
      '/bank?subject=math_prof',
    );
    expect(within(main).getByRole('link', { name: /Физика/i })).toHaveAttribute(
      'href',
      '/bank?subject=physics',
    );
  });

  it('AC-09.2: validates and normalizes the shared variant code', async () => {
    const user = userEvent.setup();
    renderApp('/');

    const codeInput = screen.getByLabelText(/Код варианта/i);
    await user.click(screen.getByRole('button', { name: /Открыть вариант/i }));
    expect(await screen.findByText(/латинскими буквами и цифрами/i)).toBeInTheDocument();
    expect(fetchCalls.some((call) => call.url.includes('/api/v1/variants/'))).toBe(false);

    await user.type(codeInput, ' abc123 ');
    await user.click(screen.getByRole('button', { name: /Открыть вариант/i }));
    expect(await screen.findByText('Вариант по коду')).toBeInTheDocument();
    expect(fetchCalls.some((call) => call.url.endsWith('/api/v1/variants/ABC123'))).toBe(true);
  });

  it('AC-09.3: opens, navigates and closes the mobile menu with keyboard support', async () => {
    const user = userEvent.setup();
    renderApp('/');

    const menuButton = screen.getByRole('button', { name: /Открыть меню/i });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');

    const mobileNav = screen.getByRole('navigation', { name: /Мобильная навигация/i });
    await user.click(within(mobileNav).getByRole('link', { name: /Банк заданий/i }));
    expect(await screen.findByText(/Открытый банк заданий ФИПИ ЕГЭ-2026/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Открыть меню/i })).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', { name: /Открыть меню/i }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: /Открыть меню/i })).toHaveAttribute('aria-expanded', 'false');
  });
});
