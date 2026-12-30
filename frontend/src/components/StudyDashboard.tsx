import './study.css';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChartNoAxesCombined,
  CheckCircle2,
  HelpCircle,
  Layers3,
  Sparkles,
} from 'lucide-react';
import { api } from '../api/client';
import { useSubjects } from '../context/SubjectsContext';
import { useVariantCart } from '../context/VariantCartContext';
import type { AttemptHistoryItem, StudentStatsResponse, SubjectSlug, User } from '../types/api';
import { AccountHistory } from './AccountHistory';
import { ScoreGoal } from './ScoreGoal';
import { AccountSecurityCard, SecurityAlertBanner } from './SecurityPanel';
import { SubjectSwitcher } from './SubjectSwitcher';
import { VariantCode } from './VariantCode';
import { useSecuritySummary } from '../utils/securityHelpers';

interface Props {
  user: User;
  home?: boolean;
}

export function StudyDashboard({ user, home = false }: Props) {
  const { activeSubject, setActiveSubject } = useVariantCart();
  const { subjects } = useSubjects();
  const { summary: securitySummary, reload: reloadSecurity } = useSecuritySummary(!home);
  return (
    <div className="study" data-subject={activeSubject}>
      {!home && (
        <SecurityAlertBanner
          summary={securitySummary}
          onAcknowledged={() => void reloadSecurity()}
          onOpenPasswordChange={() => {
            const section = document.getElementById('account-security');
            section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const input = document.getElementById('sec-current-password');
            if (input instanceof HTMLInputElement) input.focus();
          }}
        />
      )}
      <header className="study-head">
        <div>
          <h1>{home ? `Здравствуйте, ${user.username}!` : `Личный кабинет — ${user.username}`}</h1>
          {!home && <p>{user.email}</p>}
        </div>
        <SubjectSwitcher subjects={subjects} value={activeSubject} onChange={setActiveSubject} />
      </header>
      <SubjectPlan key={`${user.id}-${activeSubject}`} subject={activeSubject} home={home} user={user} />
      {!home && (
        <AccountSecurityCard summary={securitySummary} onReloadSummary={reloadSecurity} />
      )}
    </div>
  );
}

function SubjectPlan({ subject, user, home }: Props & { subject: SubjectSlug; home: boolean }) {
  const { getSubjectSpec } = useSubjects();
  const subjectSpec = getSubjectSpec(subject);
  const [stats, setStats] = useState<StudentStatsResponse | null>(null);
  const [draft, setDraft] = useState<AttemptHistoryItem | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    let current = true;
    async function load() {
      const data = await api.getMyStats(subject);
      if (!current) return;
      setStats(data);
      if (data.exam_summary?.unfinished_attempts) {
        const response = await api.getAttemptHistory({ subject, status: 'unfinished', page: 1, page_size: 1 });
        if (!current) return;
        if (response.items[0]) setDraft(response.items[0]);
        else setError(true);
      }
    }
    load().catch(() => {
      if (current) setError(true);
    });
    return () => {
      current = false;
    };
  }, [subject, retry]);

  if (!stats) {
    if (!error) {
      return (
        <div className="ui-panel p-6 text-sm text-ink-muted" role="status">
          Загружаем результаты…
        </div>
      );
    }
    return (
      <div className="space-y-4">
        <div
          className="rounded-bento border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-800 dark:text-rose-200"
          role="alert"
        >
          Не удалось загрузить результаты.{' '}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => {
              setError(false);
              setRetry(retry + 1);
            }}
          >
            Повторить
          </button>
        </div>
        {home && <VariantCode />}
      </div>
    );
  }

  const weak = stats.by_kim
    .filter((item) => item.attempted && item.accuracy_pct < 60)
    .sort((a, b) => a.accuracy_pct - b.accuracy_pct);
  const fresh = stats.by_kim.filter((item) => !item.attempted);
  const numbers = (weak.length ? weak : fresh).slice(0, 5).map((item) => item.kim_number);
  const builder = `/builder?subject=${subject}`;
  const bank = `/bank?subject=${subject}`;
  const practice =
    stats.total_solved === 0
      ? builder + '&kim=1,2,3,4,5'
      : numbers.length
        ? builder + '&kim=' + numbers.join(',')
        : builder;
  const last = stats.recent_attempts[0];
  const recommendation =
    stats.total_solved === 0
      ? 'Пять заданий для старта'
      : weak.length
        ? 'Повторите сложные номера'
        : fresh.length
          ? 'Попробуйте новые номера'
          : 'Проверьте себя на пробнике';

  return (
    <>
      <div className="study-lead">
        <section className="study-next hero-dot-grid">
          {Boolean(stats.exam_summary?.unfinished_attempts) && !draft && !error ? (
            <p role="status">Ищем сохранённую работу…</p>
          ) : (
            <>
              <div>
                <span className="study-next-badge">
                  <Sparkles size={14} aria-hidden="true" />
                  {draft ? 'Незавершённая работа' : 'План на сегодня'}
                </span>
                <h2>{draft?.variant_title ?? recommendation}</h2>
                <p>
                  {draft
                    ? draft.status === 'awaiting_self_check'
                      ? 'Осталось сверить решения второй части.'
                      : 'Продолжите с сохранёнными ответами.'
                    : !stats.total_solved
                      ? 'Начните с номеров 1–5 без таймера. После проверки получите разбор ошибок.'
                      : numbers.length
                        ? 'В подборке ' + numbers.map((n) => '№' + n).join(', ')
                        : 'Соберите полный вариант с таймером.'}
                </p>
              </div>
              <div className="flex flex-col items-start gap-2">
                {draft ? (
                  <Link className="ui-button" to={`/v/${draft.variant_share_code}?resume=${draft.attempt_id}`}>
                    Продолжить работу <ArrowRight aria-hidden="true" />
                  </Link>
                ) : (
                  <Link className="ui-button" to={practice}>
                    Начать тренировку <ArrowRight aria-hidden="true" />
                  </Link>
                )}
                {error && (
                  <Link className="mt-1 text-xs font-semibold text-blue-200 underline" to="/progress">
                    Проверить незавершённые работы в истории
                  </Link>
                )}
              </div>
            </>
          )}
        </section>
        <ScoreGoal
          home={home}
          storageKey={`ege_goal_v1_${user.id}_${subject}`}
          score={stats.exam_summary?.last_test_score ?? null}
          scaleType={subjectSpec.scale_type}
        />
      </div>

      {(!home || stats.total_solved > 0) && (
        <dl className="study-metrics">
          <div className="study-metric-card">
            <span
              className="study-metric-icon bg-brand-container text-brand-on-container"
              aria-hidden="true"
            >
              <HelpCircle size={22} />
            </span>
            <div className="study-metric-copy">
              <dt>Уникальных задач</dt>
              <dd>{stats.total_solved}</dd>
            </div>
          </div>

          <div className="study-metric-card">
            <span
              className="study-metric-icon bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              aria-hidden="true"
            >
              <CheckCircle2 size={22} />
            </span>
            <div className="study-metric-copy">
              <dt>Решены верно сейчас</dt>
              <dd>{stats.total_correct}</dd>
            </div>
          </div>

          <div className="study-metric-card">
            <span
              className="study-metric-icon bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
              aria-hidden="true"
            >
              <BarChart3 size={22} />
            </span>
            <div className="study-metric-copy">
              <dt>Точность последних решений</dt>
              <dd>{stats.total_solved ? Math.round(stats.accuracy_pct) + '%' : '—'}</dd>
            </div>
          </div>
        </dl>
      )}

      {home ? (
        <div className="study-links">
          <section className="study-quick-card">
            <h3>Быстрый переход</h3>
            <div className="study-quick-list">
              {draft && (
                <Link to={practice}>
                  <Layers3 aria-hidden="true" />
                  <span>{recommendation}</span>
                  <ArrowRight aria-hidden="true" />
                </Link>
              )}
              {last && (
                <Link to={`/v/${last.variant_share_code}?attempt=${last.attempt_id}`}>
                  <BookOpen aria-hidden="true" />
                  <span>Разбор последней работы</span>
                  <ArrowRight aria-hidden="true" />
                </Link>
              )}
              <Link to={bank}>
                <BookOpen aria-hidden="true" />
                <span>Открыть банк заданий</span>
                <ArrowRight aria-hidden="true" />
              </Link>
              <Link to={builder}>
                <Layers3 aria-hidden="true" />
                <span>Собрать вариант</span>
                <ArrowRight aria-hidden="true" />
              </Link>
              <Link to="/profile">
                <ChartNoAxesCombined aria-hidden="true" />
                <span>Мои результаты по номерам</span>
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          </section>
          <VariantCode />
        </div>
      ) : (
        <>
          <section className="mastery">
            <h2>Освоение по номерам КИМ ЕГЭ</h2>
            <p>Для каждой задачи учитывается последний ответ. Выберите номер, чтобы открыть его в банке.</p>
            <div className="mastery-grid">
              {stats.by_kim.map((item) => (
                <Link
                  key={item.kim_number}
                  to={bank + '&kim=' + item.kim_number}
                  aria-label={`Задание №${item.kim_number}, ${item.correct} из ${item.attempted} верно`}
                  data-weak={item.attempted > 0 && item.accuracy_pct < 60}
                >
                  <strong>№{item.kim_number}</strong>
                  <span>{item.attempted ? Math.round(item.accuracy_pct) + '%' : '—'}</span>
                  <i style={{ width: item.attempted ? item.accuracy_pct + '%' : 0 }} />
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {weak.length > 0 && (
                <button
                  type="button"
                  className="ui-button ui-button-primary"
                  onClick={() => navigate(practice)}
                >
                  Тренировать слабые номера
                </button>
              )}
              <Link
                className="inline-flex min-h-[44px] items-center rounded-full border border-outline-variant px-4 text-sm font-bold text-ink-primary hover:bg-surface-low"
                to="/progress"
              >
                Полная история и график пробников
              </Link>
            </div>
          </section>
          <AccountHistory stats={stats} />
        </>
      )}
    </>
  );
}
