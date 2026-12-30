import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SUBJECTS = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: [{ kim_number: 1, part: 1, answer_type: 'number', max_primary_score: 1 }],
    score_scale: { '0': 0, '1': 6 },
  },
];

describe('Spec 16: account security alerts, password reset, Google OAuth & admin security tab', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('AC-16.8: /login shows forgot-password link, OAuth error banner, and Google button only when enabled', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/subjects')) return jsonResp(SUBJECTS);
      if (url.includes('/api/v1/auth/providers')) {
        return jsonResp({ google_enabled: true, smtp_enabled: true });
      }
      return jsonResp({ detail: 'Not found' }, 404);
    });

    render(
      <MemoryRouter initialEntries={['/login?oauth_error=invalid_state']}>
        <AppShell />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: /забыли пароль/i })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(await screen.findByRole('link', { name: /войти через google/i })).toHaveAttribute(
      'href',
      '/api/v1/auth/google/start',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/google/i);
  });

  it('AC-16.8: /forgot-password and /reset-password submit and display confirmation states', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/subjects')) return jsonResp(SUBJECTS);
      if (url.includes('/api/v1/auth/forgot-password')) {
        return jsonResp({
          message: 'Если аккаунт с таким email существует, мы отправили инструкцию по сбросу пароля.',
        });
      }
      if (url.includes('/api/v1/auth/reset-password')) {
        return jsonResp({ ok: true });
      }
      return jsonResp({ detail: 'Not found' }, 404);
    });

    const first = render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <AppShell />
      </MemoryRouter>,
    );
    await user.type(screen.getByLabelText(/email/i), 'student@example.com');
    await user.click(screen.getByRole('button', { name: /отправить/i }));
    expect(await screen.findByText(/если аккаунт с таким email существует/i)).toBeInTheDocument();
    first.unmount();

    render(
      <MemoryRouter initialEntries={['/reset-password?token=tok123']}>
        <AppShell />
      </MemoryRouter>,
    );
    await user.type(screen.getByLabelText(/^новый пароль/i), 'newStrongPass99');
    await user.type(screen.getByLabelText(/повторите пароль/i), 'newStrongPass99');
    await user.click(screen.getByRole('button', { name: /сохранить пароль/i }));
    expect(await screen.findByText(/пароль обновлён/i)).toBeInTheDocument();
  });

  it('AC-16.8: /profile displays unread failed-login warning banner, acknowledges it, and changes password', async () => {
    const user = userEvent.setup();
    localStorage.setItem('ege_access_token', 'jwt-student');
    let acknowledged = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/subjects')) return jsonResp(SUBJECTS);
      if (url.includes('/api/v1/auth/me')) {
        return jsonResp({
          id: 2,
          email: 'student@example.com',
          username: 'ivan_ege',
          role: 'student',
          has_google: false,
        });
      }
      if (url.includes('/stats/me')) {
        return jsonResp({
          subject_slug: 'math_prof',
          total_solved: 0,
          total_correct: 0,
          overall_accuracy_pct: 0,
          weak_kim_numbers: [],
          by_kim: [],
          recent_attempts: [],
          my_variants: [],
        });
      }
      if (url.includes('/api/v1/auth/security/summary')) {
        return jsonResp({
          unacknowledged_failed_count: acknowledged ? 0 : 2,
          recent_failed_events: acknowledged
            ? []
            : [
                {
                  id: 1,
                  identifier_tried: 'ivan_ege',
                  event_type: 'password_login',
                  success: false,
                  failure_reason: 'invalid_credentials',
                  ip_address: '203.0.113.42',
                  user_agent: 'Mozilla/5.0',
                  created_at: '2026-12-29T10:00:00Z',
                  acknowledged_at: null,
                },
              ],
          recent_events: [],
          google_linked: false,
          locked_until: null,
        });
      }
      if (url.includes('/api/v1/auth/security/acknowledge') && init?.method === 'POST') {
        acknowledged = true;
        return jsonResp({ ok: true, acknowledged_count: 2 });
      }
      if (url.includes('/api/v1/auth/change-password') && init?.method === 'POST') {
        return jsonResp({
          access_token: 'jwt-student-rotated',
          token_type: 'bearer',
          user: {
            id: 2,
            email: 'student@example.com',
            username: 'ivan_ege',
            role: 'student',
            has_google: false,
          },
        });
      }
      return jsonResp({ detail: 'Not found' }, 404);
    });

    render(
      <MemoryRouter initialEntries={['/profile']}>
        <AppShell />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/203\.0\.113\.42/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /это был я|скрыть/i }));
    await waitFor(() => {
      expect(screen.queryByText(/203\.0\.113\.42/)).not.toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/текущий пароль/i), 'oldPass123');
    await user.type(screen.getByLabelText(/^новый пароль/i), 'newStrongPass99');
    await user.type(screen.getByLabelText(/повторите новый пароль/i), 'newStrongPass99');
    await user.click(screen.getByRole('button', { name: /изменить пароль/i }));
    expect(await screen.findByText(/пароль успешно изменён/i)).toBeInTheDocument();
    expect(localStorage.getItem('ege_access_token')).toBe('jwt-student-rotated');
  });

  it('AC-16.8: /admin Security tab lists failed attempts, unlocks locked user, and generates reset link', async () => {
    const user = userEvent.setup();
    localStorage.setItem('ege_access_token', 'jwt-admin');
    let locked = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/subjects')) return jsonResp(SUBJECTS);
      if (url.includes('/api/v1/auth/me')) {
        return jsonResp({
          id: 1,
          email: 'admin@example.com',
          username: 'admin',
          role: 'admin',
          has_google: false,
        });
      }
      if (url.includes('/api/v1/auth/providers')) {
        return jsonResp({ google_enabled: false, smtp_enabled: false });
      }
      if (url.includes('/api/v1/auth/security/summary')) {
        return jsonResp({
          unacknowledged_failed_count: 0,
          recent_failed_events: [],
          recent_events: [],
          google_linked: false,
          locked_until: null,
        });
      }
      if (url.includes('/api/v1/admin/tasks')) {
        return jsonResp({ items: [], total: 0, page: 1, page_size: 20 });
      }
      if (url.includes('/api/v1/admin/security/login-events')) {
        return jsonResp({
          items: [
            {
              id: 10,
              user_id: 2,
              identifier_tried: 'locked_student',
              event_type: 'password_login',
              success: false,
              failure_reason: 'invalid_credentials',
              ip_address: '198.51.100.7',
              user_agent: 'Curl/8.0',
              created_at: '2026-12-29T12:00:00Z',
              acknowledged_at: null,
            },
          ],
          total: 1,
          page: 1,
          page_size: 20,
          total_failed_24h: 5,
          locked_users_count: locked ? 1 : 0,
        });
      }
      if (url.includes('/api/v1/admin/security/users') && url.endsWith('/unlock') && init?.method === 'POST') {
        locked = false;
        return jsonResp({ ok: true });
      }
      if (url.includes('/api/v1/admin/security/users') && url.endsWith('/reset-link') && init?.method === 'POST') {
        return jsonResp({
          reset_url: 'https://test.example.com/reset-password?token=one-time-tok',
          expires_at: '2026-12-29T13:00:00Z',
        });
      }
      if (url.includes('/api/v1/admin/security/users')) {
        return jsonResp({
          items: [
            {
              id: 2,
              username: 'locked_student',
              email: 'locked@example.com',
              role: 'student',
              failed_login_count: locked ? 5 : 0,
              locked_until: locked ? '2026-12-29T14:00:00Z' : null,
              google_linked: false,
              created_at: '2026-12-20T10:00:00Z',
            },
          ],
          total: 1,
        });
      }
      return jsonResp({ detail: 'Not found' }, 404);
    });

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppShell />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: /безопасность/i }));
    expect(await screen.findByText(/198\.51\.100\.7/)).toBeInTheDocument();
    expect(screen.getAllByText('locked_student').length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole('button', { name: /разблокировать/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /разблокировать/i })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /ссылка сброса/i }));
    expect(
      await screen.findByDisplayValue('https://test.example.com/reset-password?token=one-time-tok'),
    ).toBeInTheDocument();
  });
});
