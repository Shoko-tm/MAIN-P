import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Mail,
  Search,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AdminLoginEventsResponse,
  AdminSecurityUserItem,
  AuthProvidersResponse,
} from '../types/api';
import { describeEventType } from '../utils/securityHelpers';

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AdminSecurityTab({
  onMetricsLoaded,
}: {
  onMetricsLoaded?: (failed24h: number, lockedCount: number) => void;
}) {
  const [eventsData, setEventsData] = useState<AdminLoginEventsResponse | null>(null);
  const [users, setUsers] = useState<AdminSecurityUserItem[]>([]);
  const [providers, setProviders] = useState<AuthProvidersResponse | null>(null);
  const [successFilter, setSuccessFilter] = useState<boolean | null>(null);
  const [eventQuery, setEventQuery] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [generatedLink, setGeneratedLink] = useState<{
    username: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ev, us, pr] = await Promise.all([
        api.getAdminLoginEvents({
          success: successFilter,
          q: eventQuery,
          page,
          page_size: 20,
        }),
        api.getAdminSecurityUsers(userQuery),
        api.getAuthProviders().catch(() => null),
      ]);
      setEventsData(ev);
      setUsers(us.items);
      setProviders(pr);
      onMetricsLoaded?.(ev.total_failed_24h, ev.locked_users_count);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить данные безопасности');
    } finally {
      setLoading(false);
    }
  }, [successFilter, eventQuery, page, userQuery, onMetricsLoaded]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUnlock = async (userId: number) => {
    try {
      await api.unlockAdminUser(userId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка разблокировки');
    }
  };

  const handleResetLink = async (u: AdminSecurityUserItem) => {
    try {
      const res = await api.createAdminResetLink(u.id);
      setGeneratedLink({ username: u.username, url: res.reset_url, expiresAt: res.expires_at });
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка генерации ссылки сброса');
    }
  };

  const handleCopy = async () => {
    if (!generatedLink) return;
    try {
      await navigator.clipboard.writeText(generatedLink.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard API may be restricted in non-HTTPS contexts
    }
  };

  const totalPages = eventsData ? Math.max(1, Math.ceil(eventsData.total / eventsData.page_size)) : 1;

  return (
    <div className="space-y-6">
      {/* KPI row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-bento border border-outline-variant/60 bg-surface-low p-4 shadow-bento">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-muted">
            <ShieldAlert className="h-4 w-4 text-rose-500" aria-hidden="true" />
            <span>Неудачных за 24 ч</span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-ink-primary">
            {eventsData?.total_failed_24h ?? 0}
          </p>
        </div>

        <div className="rounded-bento border border-outline-variant/60 bg-surface-low p-4 shadow-bento">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-muted">
            <Lock className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Заблокировано аккаунтов</span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-ink-primary">
            {eventsData?.locked_users_count ?? 0}
          </p>
        </div>

        <div className="rounded-bento border border-outline-variant/60 bg-surface-low p-4 shadow-bento">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-muted">
            <Mail className="h-4 w-4 text-brand" aria-hidden="true" />
            <span>SMTP-почта</span>
          </div>
          <p className="mt-2 text-sm font-extrabold text-ink-primary">
            {providers?.smtp_enabled ? 'Подключена' : 'Резерв через админку'}
          </p>
        </div>

        <div className="rounded-bento border border-outline-variant/60 bg-surface-low p-4 shadow-bento">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-muted">
            <KeyRound className="h-4 w-4 text-emerald-500" aria-hidden="true" />
            <span>Google OAuth</span>
          </div>
          <p className="mt-2 text-sm font-extrabold text-ink-primary">
            {providers?.google_enabled ? 'Включён' : 'Не настроен (.env)'}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-800 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {/* One-time reset link box */}
      {generatedLink && (
        <div className="rounded-bento border border-brand/40 bg-brand-container/30 p-4 shadow-bento">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-extrabold text-ink-primary">
                Одноразовая ссылка сброса для «{generatedLink.username}»
              </h3>
              <p className="text-xs text-ink-muted">
                Действует до {formatDateTime(generatedLink.expiresAt)}. Передайте пользователю по защищённому каналу.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="ui-button ui-button-primary px-3.5 py-2 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{copied ? 'Скопировано' : 'Копировать'}</span>
            </button>
          </div>
          <input
            type="text"
            readOnly
            value={generatedLink.url}
            aria-label="Одноразовая ссылка сброса пароля"
            className="mt-3 w-full rounded-2xl border border-outline-variant bg-surface-lowest px-3.5 py-2 font-mono text-xs text-ink-primary focus:outline-none"
          />
        </div>
      )}

      {/* Users & recovery */}
      <section className="rounded-bento border border-outline-variant/60 bg-surface-low p-4 shadow-bento sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-extrabold text-ink-primary">
            Пользователи и блокировки ({users.length})
          </h2>
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Поиск по логину или email..."
              className="w-full rounded-full border border-outline-variant bg-surface-lowest py-2 pl-9 pr-3 text-xs text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        <ul className="divide-y divide-outline-variant/40">
          {users.map((u) => (
            <li
              key={u.id}
              className="flex flex-col gap-3 py-3.5 text-xs md:grid md:grid-cols-[minmax(0,1.4fr)_auto_auto_minmax(0,1.1fr)_auto] md:items-center md:gap-4"
            >
              <div className="min-w-0">
                <div className="truncate font-bold text-ink-primary">{u.username}</div>
                <div className="truncate text-[11px] text-ink-muted">{u.email}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2 md:contents">
                <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[11px] font-bold text-ink-secondary md:justify-self-start">
                  {u.role === 'admin' ? 'Админ' : 'Ученик'}
                </span>
                <span className="text-[11px] text-ink-muted md:text-right">
                  Ошибок: <strong className="font-mono text-ink-primary">{u.failed_login_count}</strong>
                </span>
                <div className="md:justify-self-start">
                  {u.locked_until ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      До {formatDateTime(u.locked_until)}
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Активен
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 md:justify-end">
                {u.locked_until && (
                  <button
                    type="button"
                    onClick={() => void handleUnlock(u.id)}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                  >
                    <Unlock className="h-3 w-3" aria-hidden="true" />
                    Разблокировать
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleResetLink(u)}
                  className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-lowest px-3 py-1.5 text-[11px] font-bold text-ink-primary hover:bg-surface-container"
                >
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  Ссылка сброса
                </button>
              </div>
            </li>
          ))}
          {!loading && users.length === 0 && (
            <li className="py-6 text-center text-xs text-ink-muted">Пользователи не найдены</li>
          )}
        </ul>
      </section>

      {/* Login events audit */}
      <section className="rounded-bento border border-outline-variant/60 bg-surface-low p-4 shadow-bento sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 rounded-full bg-surface-container p-1">
            {[
              { value: null as boolean | null, label: 'Все события' },
              { value: false, label: 'Неудачные' },
              { value: true, label: 'Успешные' },
            ].map((pill) => (
              <button
                key={pill.label}
                type="button"
                onClick={() => {
                  setSuccessFilter(pill.value);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                  successFilter === pill.value
                    ? 'bg-ink-primary text-surface-lowest shadow-sm'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={eventQuery}
              onChange={(e) => {
                setEventQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Логин, IP или браузер..."
              className="w-full rounded-full border border-outline-variant bg-surface-lowest py-2 pl-9 pr-3 text-xs text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        <ul className="divide-y divide-outline-variant/40">
          {(eventsData?.items ?? []).map((ev) => (
            <li
              key={ev.id}
              className="flex flex-col gap-1.5 py-3 text-xs md:grid md:grid-cols-[auto_minmax(0,1.1fr)_minmax(0,1fr)_auto_minmax(0,1.2fr)_auto] md:items-center md:gap-3"
            >
              <div className="flex items-center justify-between gap-2 md:contents">
                <span className="whitespace-nowrap text-[11px] text-ink-muted">
                  {formatDateTime(ev.created_at)}
                </span>
                <span className="font-semibold text-ink-primary">
                  {describeEventType(ev.event_type)}
                </span>
                <span className="md:order-last md:justify-self-end">
                  {ev.success ? (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      Успех
                    </span>
                  ) : (
                    <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      {ev.failure_reason === 'account_locked' ? 'Блок' : 'Отказ'}
                    </span>
                  )}
                </span>
              </div>
              <span className="truncate font-mono text-[11px] text-ink-primary">
                {ev.identifier_tried}
              </span>
              <span className="whitespace-nowrap font-mono text-[11px] text-ink-secondary">
                {ev.ip_address}
              </span>
              <span className="truncate text-[11px] text-ink-muted">
                {ev.user_agent}
              </span>
            </li>
          ))}
          {!loading && (eventsData?.items.length ?? 0) === 0 && (
            <li className="py-6 text-center text-xs text-ink-muted">События не найдены</li>
          )}
        </ul>

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2 text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-full border border-outline-variant px-3 py-1 font-bold disabled:opacity-40"
            >
              Назад
            </button>
            <span className="text-ink-muted">
              Стр. {page} из {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-full border border-outline-variant px-3 py-1 font-bold disabled:opacity-40"
            >
              Вперёд
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
