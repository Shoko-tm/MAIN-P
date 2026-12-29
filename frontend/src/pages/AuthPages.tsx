import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [loginValue, setLoginValue] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
            <span>Цели и статистика по всем 5 предметам</span>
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
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-bold text-ink-secondary">
              Пароль
            </label>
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
