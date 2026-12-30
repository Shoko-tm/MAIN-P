import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, LogIn, Mail, UserPlus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  invalid_state: 'Не удалось подтвердить сессию Google-входа (ошибка CSRF-проверки). Попробуйте ещё раз.',
  oauth_cancelled: 'Вход через Google был отменён.',
  oauth_disabled: 'Вход через Google сейчас не включён на сервере.',
  email_not_verified: 'Ваш email в Google не подтверждён.',
  admin_link_required:
    'Автопривязка Google к аккаунту администратора отключена из соображений безопасности. Войдите по паролю.',
  account_locked:
    'Аккаунт временно заблокирован после нескольких неудачных попыток входа. Попробуйте позже.',
  email_linked_other_google: 'Этот email уже связан с другим аккаунтом Google.',
};

function GoogleMark() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24A7.19 7.19 0 0 1 4.9 12c0-.78.14-1.53.38-2.24V6.62H1.29A11.98 11.98 0 0 0 0 12c0 1.92.45 3.74 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const oauthErrorCode = searchParams.get('oauth_error');
  const oauthErrorMessage = oauthErrorCode
    ? OAUTH_ERROR_MESSAGES[oauthErrorCode] ?? 'Не удалось выполнить вход через Google. Попробуйте ещё раз.'
    : null;

  const [loginValue, setLoginValue] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getAuthProviders()
      .then((res) => {
        if (active) setGoogleEnabled(Boolean(res.google_enabled));
      })
      .catch(() => {
        if (active) setGoogleEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginValue.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const loggedUser = await login(loginValue.trim(), password);
      navigate(loggedUser.role === 'admin' ? '/admin' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Неверный логин или пароль');
    } finally {
      setSubmitting(false);
    }
  };

  const shownError = error ?? oauthErrorMessage;

  return (
    <div className="auth-page">
      <aside className="auth-intro hero-dot-grid">
        <div>
          <span className="auth-intro-label">Личный прогресс</span>
          <h2>Возвращайтесь к подготовке с того же места.</h2>
          <p>Вход сохраняет решённые задачи, созданные варианты и точность по каждому номеру КИМ.</p>
        </div>
        <ul className="space-y-2.5 text-sm text-slate-200">
          <li className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>Автосохранение черновиков пробников</span>
          </li>
          <li className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>Защита от подбора пароля и журнал входов</span>
          </li>
          <li className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>Работа над ошибками в один клик</span>
          </li>
        </ul>
      </aside>
      <div className="auth-form-panel">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-container text-brand-on-container">
            <LogIn className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold text-ink-primary">Вход в аккаунт</h1>
            <p className="text-xs text-ink-muted">Сохранение прогресса, вариантов и статистики ЕГЭ</p>
          </div>
        </div>

        {shownError && (
          <div
            className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-800 dark:text-rose-200"
            role="alert"
          >
            {shownError}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="login-identifier" className="mb-1.5 block text-xs font-bold text-ink-secondary">
              Email или логин
            </label>
            <input
              id="login-identifier"
              type="text"
              required
              value={loginValue}
              onChange={(e) => setLoginValue(e.target.value)}
              placeholder="student@example.com"
              className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="login-password" className="block text-xs font-bold text-ink-secondary">
                Пароль
              </label>
              <Link to="/forgot-password" className="text-xs font-bold text-brand hover:underline">
                Забыли пароль?
              </Link>
            </div>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="ui-button ui-button-primary w-full disabled:opacity-50"
          >
            {submitting ? 'Вход...' : 'Войти'}
          </button>
        </form>

        {googleEnabled && (
          <div className="mt-4">
            <div className="mb-3 flex items-center gap-3 text-[11px] font-semibold text-ink-muted">
              <span className="h-px flex-1 bg-outline-variant/60" />
              <span>или</span>
              <span className="h-px flex-1 bg-outline-variant/60" />
            </div>
            <a
              href="/api/v1/auth/google/start"
              className="flex w-full items-center justify-center gap-2.5 rounded-full border border-outline-variant bg-surface-lowest px-4 py-2.5 text-sm font-bold text-ink-primary transition-colors hover:bg-surface-container"
            >
              <GoogleMark />
              <span>Войти через Google</span>
            </a>
          </div>
        )}

        <p className="mt-5 text-center text-xs text-ink-muted">
          Нет аккаунта?{' '}
          <Link to="/register" className="font-bold text-brand hover:underline">
            Зарегистрироваться
          </Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !username.trim() || password.length < 6) {
      setError('Укажите корректный email, логин и пароль не менее 6 символов');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await register(email.trim(), username.trim(), password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка регистрации');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-intro hero-dot-grid">
        <div>
          <span className="auth-intro-label">Ваша траектория</span>
          <h2>Превратите отдельные ответы в систему подготовки.</h2>
          <p>После регистрации статистика подскажет слабые номера и поможет собрать следующую тренировку.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {['Профмат', 'Физика', 'Мат. база', 'Русский', 'Информатика'].map((label) => (
            <span
              key={label}
              className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-slate-100"
            >
              {label}
            </span>
          ))}
        </div>
      </aside>
      <div className="auth-form-panel">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-200">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold text-ink-primary">Регистрация</h1>
            <p className="text-xs text-ink-muted">Создайте личный кабинет для подготовки к ЕГЭ-2026</p>
          </div>
        </div>

        {error && (
          <div
            className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-800 dark:text-rose-200"
            role="alert"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="register-email" className="mb-1.5 block text-xs font-bold text-ink-secondary">
              Email
            </label>
            <input
              id="register-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@example.com"
              className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="register-username" className="mb-1.5 block text-xs font-bold text-ink-secondary">
              Имя пользователя (логин)
            </label>
            <input
              id="register-username"
              type="text"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ivan_ege"
              className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="register-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
              Пароль (минимум 6 символов)
            </label>
            <input
              id="register-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="ui-button ui-button-primary w-full disabled:opacity-50"
          >
            {submitting ? 'Создание аккаунта...' : 'Зарегистрироваться'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-ink-muted">
          Уже есть аккаунт?{' '}
          <Link to="/login" className="font-bold text-brand hover:underline">
            Войти
          </Link>
        </p>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.forgotPassword(email.trim());
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить запрос');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-intro hero-dot-grid">
        <div>
          <span className="auth-intro-label">Восстановление доступа</span>
          <h2>Верните доступ за пару минут.</h2>
          <p>Мы отправим одноразовую ссылку для смены пароля. Если почта не подключена, администратор может выдать ссылку в панели безопасности.</p>
        </div>
      </aside>
      <div className="auth-form-panel">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-container text-brand-on-container">
            <Mail className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold text-ink-primary">Сброс пароля</h1>
            <p className="text-xs text-ink-muted">Укажите email, привязанный к вашему аккаунту</p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {message ? (
          <div
            role="status"
            className="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-100"
          >
            <p>{message}</p>
            <Link to="/login" className="inline-block text-xs font-bold text-brand hover:underline">
              Вернуться ко входу
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="forgot-email" className="mb-1.5 block text-xs font-bold text-ink-secondary">
                Email
              </label>
              <input
                id="forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.com"
                className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="ui-button ui-button-primary w-full disabled:opacity-50"
            >
              {submitting ? 'Отправляем...' : 'Отправить инструкцию'}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-xs text-ink-muted">
          Вспомнили пароль?{' '}
          <Link to="/login" className="font-bold text-brand hover:underline">
            Войти
          </Link>
        </p>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') ?? '').trim();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('В ссылке отсутствует токен сброса.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Новый пароль должен содержать минимум 8 символов.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Пароли не совпадают.');
      return;
    }
    setSubmitting(true);
    try {
      await api.resetPassword({ token, new_password: newPassword });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ссылка недействительна или устарела.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-intro hero-dot-grid">
        <div>
          <span className="auth-intro-label">Новый пароль</span>
          <h2>Все старые сессии будут сброшены.</h2>
          <p>После сохранения нового пароля прежние токены входа перестанут действовать, а блокировка аккаунта снимется автоматически.</p>
        </div>
      </aside>
      <div className="auth-form-panel">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-container text-brand-on-container">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold text-ink-primary">Новый пароль</h1>
            <p className="text-xs text-ink-muted">Задайте надёжный пароль от 8 символов</p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {done ? (
          <div
            role="status"
            className="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-100"
          >
            <p>Пароль обновлён! Теперь можно войти с новым паролем.</p>
            <Link to="/login" className="ui-button ui-button-primary inline-flex px-5 py-2 text-xs">
              Перейти ко входу
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="reset-new-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
                Новый пароль
              </label>
              <input
                id="reset-new-password"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="reset-confirm-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
                Повторите пароль
              </label>
              <input
                id="reset-confirm-password"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || !token}
              className="ui-button ui-button-primary w-full disabled:opacity-50"
            >
              {submitting ? 'Сохраняем...' : 'Сохранить пароль'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
