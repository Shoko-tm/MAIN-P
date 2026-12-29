import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Clock,
  History,
  Info,
  LineChart,
  Target,
  TrendingUp,
} from 'lucide-react';
import { api } from '../api/client';
import { ScoreTrendChart } from '../components/ScoreTrendChart';
import { SubjectSwitcher } from '../components/SubjectSwitcher';
import { useAuth } from '../context/AuthContext';
import { useSubjects } from '../context/SubjectsContext';
import { useVariantCart } from '../context/VariantCartContext';
import type {
  AttemptHistoryItem,
  ExamSummaryStats,
  ScoreHistoryPoint,
  StudentStatsResponse,
  SubjectSlug,
} from '../types/api';
import {
  computeDurationMinutes,
  computeExamSummaryFromRecords,
  computeScoreHistoryFromRecords,
  readAttemptJournal,
} from '../utils/attemptJournal';
import { isGrade5Scale } from '../utils/subjectMeta';

const PAGE_SIZE = 10;

type StatusFilter = 'all' | 'completed' | 'unfinished';

const EMPTY_SUMMARY: ExamSummaryStats = {
  completed_attempts: 0,
  unfinished_attempts: 0,
  full_kim_completed: 0,
  avg_test_score: null,
  best_test_score: null,
  last_test_score: null,
  test_score_delta: null,
  avg_primary_pct: null,
  avg_duration_min: null,
};

function formatDecimal(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value.toFixed(1)).toLocaleString('ru-RU');
}

function formatDelta(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (value > 0) return `+${value}`;
  return String(value);
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadge(status: string): { label: string; className: string } {
  if (status === 'completed') {
    return {
      label: 'Завершена',
      className:
        'bg-emerald-500/12 text-emerald-800 border-emerald-500/30 dark:bg-emerald-400/15 dark:text-emerald-200',
    };
  }
  if (status === 'awaiting_self_check') {
    return {
      label: 'Самопроверка',
      className:
        'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:bg-amber-400/15 dark:text-amber-200',
    };
  }
  return {
    label: 'В процессе',
    className:
      'bg-brand-container text-brand-on-container border-brand/25',
  };
}

export function ProgressPage() {
  const { user, loading: authLoading } = useAuth();
  const { subjects, getSubjectSpec } = useSubjects();

  const { activeSubject: subject, setActiveSubject: setSubject } = useVariantCart();
  const currentSpec = getSubjectSpec(subject);
  const grade5 = isGrade5Scale(currentSpec);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState<number>(1);

  const [stats, setStats] = useState<StudentStatsResponse | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [history, setHistory] = useState<{
    items: AttemptHistoryItem[];
    total: number;
  } | null>(null);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !user) {
      setStats(null);
      setStatsError(null);
      return;
    }
    let mounted = true;
    setStatsError(null);
    api
      .getMyStats(subject)
      .then((data) => {
        if (mounted) setStats(data);
      })
      .catch((err) => {
        if (mounted) {
          setStats(null);
          setStatsError(err instanceof Error ? err.message : 'Не удалось загрузить статистику');
        }
      });
    return () => {
      mounted = false;
    };
  }, [subject, user, authLoading]);

  useEffect(() => {
    if (authLoading || !user) {
      setHistory(null);
      setHistoryLoading(false);
      return;
    }
    let mounted = true;
    setHistoryLoading(true);
    setHistoryError(null);
    api
      .getAttemptHistory({ subject, status: statusFilter, page, page_size: PAGE_SIZE })
      .then((data) => {
        if (mounted) {
          setHistory({ items: data.items, total: data.total });
          setHistoryLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          setHistory(null);
          setHistoryError(err instanceof Error ? err.message : 'Не удалось загрузить историю работ');
          setHistoryLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [subject, statusFilter, page, user, authLoading]);

  const guestData = useMemo(() => {
    if (authLoading || user) return null;
    const subjectRecords = readAttemptJournal().filter((record) => record.subject_slug === subject);
    const summary = computeExamSummaryFromRecords(subjectRecords);
    const scoreHistory = computeScoreHistoryFromRecords(subjectRecords);
    const filtered = subjectRecords.filter((record) => {
      if (statusFilter === 'completed') return record.status === 'completed';
      if (statusFilter === 'unfinished') return record.status !== 'completed';
      return true;
    });
    const items: AttemptHistoryItem[] = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((r) => ({
      attempt_id: r.attempt_id,
      variant_share_code: r.variant_share_code,
      variant_title: r.variant_title,
      subject_slug: r.subject_slug,
      is_full_kim: r.is_full_kim,
      status: r.status,
      primary_score: r.primary_score,
      max_primary_score: r.max_primary_score,
      test_score_100: r.test_score_100 ?? null,
      started_at: r.started_at,
      finished_at: r.finished_at,
      duration_min: computeDurationMinutes(r.started_at, r.finished_at),
    }));
    return { summary, scoreHistory, total: filtered.length, items };
  }, [authLoading, user, subject, statusFilter, page]);

  const summary: ExamSummaryStats = user
    ? (stats?.exam_summary ?? EMPTY_SUMMARY)
    : (guestData?.summary ?? EMPTY_SUMMARY);
  const scoreHistory: ScoreHistoryPoint[] = user
    ? (stats?.score_history ?? [])
    : (guestData?.scoreHistory ?? []);
  const historyItems: AttemptHistoryItem[] = user ? (history?.items ?? []) : (guestData?.items ?? []);
  const historyTotal: number = user ? (history?.total ?? 0) : (guestData?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(historyTotal / PAGE_SIZE));

  const weakTopics = useMemo(() => {
    const topics = stats?.by_topic ?? [];
    const below80 = topics.filter((topic) => topic.accuracy_pct < 80);
    return (below80.length > 0 ? below80 : topics).slice(0, 5);
  }, [stats]);

  const topicListHint =
    weakTopics.length > 0 && weakTopics.every((topic) => topic.accuracy_pct >= 80)
      ? 'По освоенным темам точность уже высокая — эти направления можно повторить для поддержания формы.'
      : 'Сначала показаны темы с точностью ниже 80% (слабые в начале списка).';

  const subjectTabs = subjects.map((s) => ({
    slug: s.slug,
    title: s.title,
  }));

  const handleSubjectChange = (next: SubjectSlug) => {
    setSubject(next);
    setPage(1);
  };

  const handleStatusChange = (next: StatusFilter) => {
    setStatusFilter(next);
    setPage(1);
  };

  const firstVisit =
    !authLoading &&
    (!user || stats?.subject_slug === subject) &&
    summary.completed_attempts === 0 &&
    summary.unfinished_attempts === 0;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-5 sm:px-6" data-subject={subject}>
      <div className="page-intro">
        <div>
          <h1 className="page-heading">Прогресс и история пробников</h1>
          <p className="page-description">
            Динамика баллов, история всех попыток и темы, которые стоит подтянуть перед экзаменом.
          </p>
        </div>

        <SubjectSwitcher subjects={subjectTabs} value={subject} onChange={handleSubjectChange} />
      </div>

      {firstVisit && (
        <section className="first-practice">
          <h2>Пока нет пробников</h2>
          <p>Решите задания №1–5 без таймера. После проверки здесь появятся результат и разбор ошибок.</p>
          <Link className="ui-button ui-button-primary" to={`/builder?subject=${subject}&kim=1,2,3,4,5`}>
            Начать с пяти заданий
          </Link>
          <Link className="ui-button ui-button-secondary" to={`/builder?subject=${subject}`}>
            Собрать вариант
          </Link>
        </section>
      )}

      {!user && !authLoading && (
        <section className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-hero border border-brand/25 bg-brand-container/50 p-5 dark:border-brand/30 dark:bg-brand-container/25">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-lowest text-brand shadow-sm">
              <Info className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-extrabold text-ink-primary">
                Гостевой режим: история хранится в этом браузере
              </h2>
              <p className="mt-1 max-w-3xl text-xs text-ink-secondary">
                Здесь отображаются до 50 последних попыток с этого устройства без текстов решений. После входа в
                аккаунт новые работы будут привязываться к вашему профилю и доступны с любого устройства.
              </p>
            </div>
          </div>
          <Link to="/login" className="ui-button ui-button-primary">
            Перейти ко входу
          </Link>
        </section>
      )}

      {statsError && user && (
        <div
          className="mb-4 rounded-bento border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs font-semibold text-rose-800 dark:text-rose-200"
          role="alert"
        >
          {statsError}
        </div>
      )}

      {summary.completed_attempts > 0 && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                <History className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>Завершено работ</span>
              </div>
              <div className="mt-2 font-display text-3xl font-extrabold tabular-nums text-ink-primary">
                {summary.completed_attempts}
              </div>
              <div className="mt-2 text-xs text-ink-muted">
                Полных КИМ: {summary.full_kim_completed} · Незавершённых: {summary.unfinished_attempts}
              </div>
            </div>

            <div className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                <Award className="h-4 w-4 text-amber-500" aria-hidden="true" />
                <span>{grade5 ? 'Средняя оценка ЕГЭ' : 'Средний тестовый балл'}</span>
              </div>
              <div
                className="mt-2 font-display text-3xl font-extrabold tabular-nums"
                style={{ color: 'var(--subject-color)' }}
              >
                {formatDecimal(summary.avg_test_score)}
              </div>
              <div className="mt-2 text-xs text-ink-muted">
                Лучший результат:{' '}
                {summary.best_test_score !== null && summary.best_test_score !== undefined
                  ? grade5
                    ? `оценка ${summary.best_test_score}`
                    : `${summary.best_test_score} б.`
                  : '—'}
              </div>
            </div>

            <div className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                <span>Динамика к первому</span>
              </div>
              <div
                className={`mt-2 font-display text-3xl font-extrabold tabular-nums ${
                  (summary.test_score_delta ?? 0) > 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : (summary.test_score_delta ?? 0) < 0
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-ink-primary'
                }`}
              >
                {formatDelta(summary.test_score_delta)}
              </div>
              <div className="mt-2 text-xs text-ink-muted">
                {grade5 ? 'Последняя оценка:' : 'Последний тестовый балл:'}{' '}
                {summary.last_test_score !== null && summary.last_test_score !== undefined
                  ? summary.last_test_score
                  : '—'}
              </div>
            </div>

            <div className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                <LineChart className="h-4 w-4 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
                <span>Средний первичный балл</span>
              </div>
              <div className="mt-2 font-display text-3xl font-extrabold tabular-nums text-ink-primary">
                {summary.avg_primary_pct === null || summary.avg_primary_pct === undefined
                  ? '—'
                  : `${formatDecimal(summary.avg_primary_pct)}%`}
              </div>
              <div className="mt-2 text-xs text-ink-muted">
                Среднее время:{' '}
                {summary.avg_duration_min === null || summary.avg_duration_min === undefined
                  ? '—'
                  : `${formatDecimal(summary.avg_duration_min)} мин`}
              </div>
            </div>
          </div>

          <section className="mb-6 rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-extrabold text-ink-primary">
                  Динамика баллов на пробниках
                </h2>
                <p className="text-xs text-ink-muted">
                  {grade5
                    ? 'Показана доля первичного балла (0–100%) с итоговой 5-балльной оценкой в описании.'
                    : 'Полные КИМ показывают тестовый балл (0–100), тематические подборки — долю первичного балла.'}
                </p>
              </div>
              <Link to="/builder" className="text-xs font-bold text-brand hover:underline">
                Собрать новый пробник
              </Link>
            </div>
            <ScoreTrendChart points={scoreHistory} scaleType={currentSpec.scale_type} />
          </section>
        </>
      )}

      {user && (
        <section className="mb-6 rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/12 text-rose-700 dark:text-rose-300">
                <Target className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-lg font-extrabold text-ink-primary">
                  Темы, которые стоит подтянуть
                </h2>
                <p className="text-xs text-ink-muted">{topicListHint}</p>
              </div>
            </div>
          </div>

          {weakTopics.length === 0 ? (
            <div className="rounded-bento border border-dashed border-outline-variant bg-surface-low p-5 text-center text-xs text-ink-muted">
              Пока недостаточно данных по темам КЭС. Решите задания в{' '}
              <Link to={`/bank?subject=${subject}`} className="font-bold text-brand underline">
                банке заданий
              </Link>
              , чтобы увидеть разбор по темам.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {weakTopics.map((topic) => {
                const weak = topic.accuracy_pct < 80;
                return (
                  <div
                    key={topic.topic_id}
                    className={`rounded-bento border p-4 ${
                      weak
                        ? 'border-rose-500/30 bg-rose-500/8 dark:bg-rose-400/10'
                        : 'border-outline-variant/60 bg-surface-low'
                    }`}
                  >
                    <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      КЭС {topic.kes_code} · точность {formatDecimal(topic.accuracy_pct)}%
                    </div>
                    <Link
                      to={`/bank?subject=${subject}&topic_id=${topic.topic_id}`}
                      className="mt-1.5 block font-display text-sm font-extrabold text-ink-primary hover:text-brand"
                    >
                      {topic.title}
                    </Link>
                    <div className="mt-2.5 flex items-center justify-between text-xs text-ink-secondary">
                      <span>
                        Верно {topic.correct} из {topic.attempted}
                      </span>
                      <span className="inline-flex items-center gap-1 font-bold text-brand">
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Тренировать
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {!firstVisit && (
        <section className="rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-extrabold text-ink-primary">История работ</h2>
              <p className="text-xs text-ink-muted">
                Всего записей по фильтру: {historyTotal}
                {historyLoading ? ' · Обновляем список…' : ''}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-full bg-surface-container p-1" role="group" aria-label="Фильтр по статусу работы">
              {(
                [
                  { value: 'completed', label: 'Завершённые' },
                  { value: 'unfinished', label: 'Незавершённые' },
                  { value: 'all', label: 'Все работы' },
                ] as Array<{ value: StatusFilter; label: string }>
              ).map((option) => {
                const active = statusFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleStatusChange(option.value)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      active
                        ? 'bg-ink-primary text-surface-lowest shadow-sm'
                        : 'text-ink-secondary hover:bg-surface-lowest hover:text-ink-primary'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {historyError && (
            <div
              className="mb-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-800 dark:text-rose-200"
              role="alert"
            >
              {historyError}
            </div>
          )}

          {historyItems.length === 0 && !historyLoading ? (
            <div className="rounded-bento border border-dashed border-outline-variant bg-surface-low px-4 py-10 text-center">
              <p className="font-display text-sm font-bold text-ink-primary">Пока нет работ в этом разделе</p>
              <p className="mt-1 text-xs text-ink-muted">
                Здесь появятся ваши пробники и незаконченные черновики по выбранному предмету.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <Link to="/builder" className="ui-button ui-button-primary">
                  Собрать вариант
                </Link>
                <Link to={`/bank?subject=${subject}`} className="ui-button ui-button-secondary">
                  Перейти в банк задач
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {historyItems.map((item) => {
                const badge = statusBadge(item.status);
                const completed = item.status === 'completed';
                const duration =
                  item.duration_min ?? computeDurationMinutes(item.started_at, item.finished_at);
                return (
                  <article
                    key={item.attempt_id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-bento border border-outline-variant/60 bg-surface-low p-4 transition-colors hover:bg-surface-container/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-extrabold text-ink-primary">
                          {item.variant_title}
                        </h3>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {item.is_full_kim && (
                          <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
                            Полный КИМ
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                        <span>Начата: {formatDateTime(item.started_at)}</span>
                        {item.finished_at && <span>Завершена: {formatDateTime(item.finished_at)}</span>}
                        {duration !== null && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatDecimal(duration)} мин
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-right">
                        <div className="font-display text-sm font-extrabold tabular-nums text-ink-primary">
                          {item.primary_score} / {item.max_primary_score}
                          <span className="ml-1 font-sans text-xs font-normal text-ink-muted">
                            первичных
                          </span>
                        </div>
                        {item.test_score_100 !== null && (
                          <div className="text-xs font-extrabold text-brand">
                            {grade5
                              ? `Оценка ${item.test_score_100} из 5`
                              : `${item.test_score_100} тестовых баллов`}
                          </div>
                        )}
                      </div>

                      {completed ? (
                        <Link
                          to={`/v/${item.variant_share_code}?attempt=${item.attempt_id}`}
                          className="ui-button ui-button-secondary"
                        >
                          Разбор
                        </Link>
                      ) : (
                        <Link
                          to={`/v/${item.variant_share_code}?resume=${item.attempt_id}`}
                          className="ui-button ui-button-primary"
                        >
                          Продолжить
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {historyTotal > PAGE_SIZE && (
            <div className="mt-6 flex items-center justify-between gap-3 border-t border-outline-variant/40 pt-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                className="ui-button ui-button-secondary disabled:cursor-not-allowed disabled:opacity-40"
              >
                Назад
              </button>
              <span className="text-xs font-semibold text-ink-muted">
                Страница {page} из {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((prev) => (prev < totalPages ? prev + 1 : prev))}
                className="ui-button ui-button-secondary disabled:cursor-not-allowed disabled:opacity-40"
              >
                Вперёд
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
