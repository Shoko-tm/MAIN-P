import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { LoginEventItem, SecuritySummaryResponse } from '../types/api';
import { describeEventType, formatSecurityTime } from '../utils/securityHelpers';

export function SecurityAlertBanner({
  summary,
  onAcknowledged,
  onOpenPasswordChange,
}: {
  summary: SecuritySummaryResponse | null;
  onAcknowledged: () => void;
  onOpenPasswordChange?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  if (!summary || summary.unacknowledged_failed_count <= 0) {
    return null;
  }

  const handleAck = async () => {
    setBusy(true);
    try {
      await api.acknowledgeSecurityAlerts();
      onAcknowledged();
    } catch {
      // keep banner visible on transient network error
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="alert"
      className="mb-5 rounded-bento border border-amber-500/40 bg-amber-500/10 p-4 text-ink-primary shadow-bento sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-sm font-extrabold text-amber-950 dark:text-amber-100">
              Зафиксированы неудачные попытки входа ({summary.unacknowledged_failed_count})
            </h2>
            <p className="mt-0.5 text-xs text-amber-900/90 dark:text-amber-200/90">
              Если это были не вы, рекомендуем сменить пароль прямо сейчас.
            </p>
            {summary.recent_failed_events.length > 0 && (
              <ul className="mt-2.5 space-y-1 text-xs text-amber-950/90 dark:text-amber-100/90">
                {summary.recent_failed_events.slice(0, 3).map((ev: LoginEventItem) => (
                  <li key={ev.id} className="font-mono text-[11px]">
                    {formatSecurityTime(ev.created_at)} · IP {ev.ip_address} · {ev.user_agent.slice(0, 60)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenPasswordChange && (
            <button
              type="button"
              onClick={onOpenPasswordChange}
              className="ui-button ui-button-primary px-3.5 py-2 text-xs"
            >
              Сменить пароль
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAck()}
            className="rounded-full border border-amber-700/30 bg-surface-lowest px-3.5 py-2 text-xs font-bold text-ink-primary transition-colors hover:bg-surface-container disabled:opacity-50"
          >
            {busy ? 'Сохранение...' : 'Это был я / Скрыть'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AccountSecurityCard({
  summary,
  onReloadSummary,
}: {
  summary: SecuritySummaryResponse | null;
  onReloadSummary: () => Promise<void>;
}) {
  const { user, setSession } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPassword.length < 8) {
      setError('Новый пароль должен содержать минимум 8 символов');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Новые пароли не совпадают');
      return;
    }
    setSaving(true);
    try {
      const res = await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setSession(res);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Пароль успешно изменён. Все старые сессии сброшены.');
      await onReloadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось изменить пароль');
    } finally {
      setSaving(false);
    }
  };

  const googleLinked = Boolean(summary?.google_linked || user?.has_google);

  return (
    <section
      id="account-security"
      className="mt-6 rounded-bento border border-outline-variant/60 bg-surface-low p-5 shadow-bento sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-container text-brand-on-container">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-ink-primary">
              Безопасность аккаунта
            </h2>
            <p className="text-xs text-ink-muted">
              Смена пароля с выходом со всех устройств и журнал последних входов
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
            googleLinked
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-surface-container text-ink-secondary'
          }`}
        >
          {googleLinked ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Google подключён
            </>
          ) : (
            <>
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              Вход по паролю
            </>
          )}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-800 dark:text-rose-200"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="mb-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-800 dark:text-emerald-200"
        >
          {success}
        </div>
      )}

      <form
        onSubmit={(e) => void handleChangePassword(e)}
        className="grid gap-3 md:grid-cols-4 md:items-end"
      >
        <div>
          <label htmlFor="sec-current-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
            Текущий пароль
          </label>
          <input
            id="sec-current-password"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-2xl border border-outline-variant bg-surface-lowest px-3.5 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sec-new-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
            Новый пароль (от 8 симв.)
          </label>
          <input
            id="sec-new-password"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-2xl border border-outline-variant bg-surface-lowest px-3.5 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sec-confirm-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
            Повторите новый пароль
          </label>
          <input
            id="sec-confirm-password"
            type="password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-2xl border border-outline-variant bg-surface-lowest px-3.5 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="ui-button ui-button-primary w-full disabled:opacity-50"
        >
          {saving ? 'Сохраняем...' : 'Изменить пароль'}
        </button>
      </form>

      {summary && summary.recent_events.length > 0 && (
        <div className="mt-5 border-t border-outline-variant/50 pt-4">
          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            className="flex items-center gap-1.5 text-xs font-bold text-ink-secondary transition-colors hover:text-ink-primary"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>История входов ({summary.recent_events.length})</span>
            {historyOpen ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {historyOpen && (
            <ul className="mt-3 divide-y divide-outline-variant/40 rounded-2xl border border-outline-variant/50 bg-surface-lowest">
              {summary.recent_events.map((ev) => (
                <li
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        ev.success ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-ink-primary">
                      {describeEventType(ev.event_type)}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">IP {ev.ip_address}</span>
                  </div>
                  <span className="text-[11px] text-ink-muted">
                    {formatSecurityTime(ev.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
