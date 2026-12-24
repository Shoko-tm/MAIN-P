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
import { useAuth } from '../context/AuthContext';
import { useSubjects } from '../context/SubjectsContext';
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
    return { label: 'Завершена', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  if (status === 'awaiting_self_check') {
    return { label: 'Самопроверка', className: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  return { label: 'В процессе', className: 'bg-blue-50 text-blue-700 border-blue-200' };
}

export function ProgressPage() {
  const { user, loading: authLoading } = useAuth();
  const { subjects } = useSubjects();

  const [subject, setSubject] = useState<SubjectSlug>('math_prof');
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

  const summary: ExamSummaryStats = user ? (stats?.exam_summary ?? EMPTY_SUMMARY) : (guestData?.summary ?? EMPTY_SUMMARY);
  const scoreHistory: ScoreHistoryPoint[] = user ? (stats?.score_history ?? []) : (guestData?.scoreHistory ?? []);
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

  const subjectTabs = [
    {
      slug: 'math_prof' as SubjectSlug,
      title: subjects.find((s) => s.slug === 'math_prof')?.title ?? 'Профильная математика',
    },
    {
      slug: 'physics' as SubjectSlug,
      title: subjects.find((s) => s.slug === 'physics')?.title ?? 'Физика',
    },
  ];

  const handleSubjectChange = (next: SubjectSlug) => {
    setSubject(next);
    setPage(1);
  };

  const handleStatusChange = (next: StatusFilter) => {
    setStatusFilter(next);
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6">
      <div className="page-intro">
        <div>
          <h1 className="page-heading text-slate-900">Прогресс и история пробников</h1>
          <p className="page-description">
            Динамика баллов, история всех попыток и темы, которые стоит подтянуть перед экзаменом.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Предмет">
          {subjectTabs.map((tab) => {
            const active = subject === tab.slug;
            return (
              <button
                key={tab.slug}
                type="button"
                aria-pressed={active}
                onClick={() => handleSubjectChange(tab.slug)}
                className={`rounded-xl border px-4 py-2 text-sm font-bold transition-colors ${
                  active
                    ? tab.slug === 'physics'
                      ? 'border-transparent bg-[var(--subject-physics)] text-white shadow'
                      : 'border-transparent bg-[var(--subject-math)] text-white shadow'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tab.title}
              </button>
            );
          })}
        </div>
      </div>

      {!user && !authLoading && (
        <section className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-blue-200 bg-blue-50/80 p-5">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Гостевой режим: история хранится в этом браузере
              </h2>
              <p className="mt-1 max-w-3xl text-xs text-slate-600">
                Здесь отображаются до 50 последних попыток с этого устройства без текстов решений. После входа в
                аккаунт новые работы будут привязываться к вашему профилю и доступны с любого устройства.
              </p>
            </div>
          </div>
          <Link
            to="/login"
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
          >
            Перейти ко входу
          </Link>
        </section>
      )}

      {statsError && user && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{statsError}</div>
      )}

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <History className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <span>Завершено работ</span>
          </div>
          <div className="mt-2 text-3xl font-black text-slate-900">{summary.completed_attempts}</div>
          <div className="mt-2 text-xs text-slate-500">
            Полных КИМ: {summary.full_kim_completed} · Незавершённых: {summary.unfinished_attempts}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Award className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Средний тестовый балл</span>
          </div>
          <div className="mt-2 text-3xl font-black text-blue-700">{formatDecimal(summary.avg_test_score)}</div>
          <div className="mt-2 text-xs text-slate-500">
            Лучший результат: {summary.best_test_score !== null && summary.best_test_score !== undefined ? `${summary.best_test_score} б.` : '—'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <TrendingUp className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <span>Динамика к первому</span>
          </div>
          <div
            className={`mt-2 text-3xl font-black ${
              (summary.test_score_delta ?? 0) > 0
                ? 'text-emerald-600'
                : (summary.test_score_delta ?? 0) < 0
                  ? 'text-rose-600'
                  : 'text-slate-900'
            }`}
          >
            {formatDelta(summary.test_score_delta)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Последний тестовый балл: {summary.last_test_score !== null && summary.last_test_score !== undefined ? summary.last_test_score : '—'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <LineChart className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <span>Средний первичный балл</span>
          </div>
          <div className="mt-2 text-3xl font-black text-slate-900">
            {summary.avg_primary_pct === null || summary.avg_primary_pct === undefined
              ? '—'
              : `${formatDecimal(summary.avg_primary_pct)}%`}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Среднее время:{' '}
            {summary.avg_duration_min === null || summary.avg_duration_min === undefined
              ? '—'
              : `${formatDecimal(summary.avg_duration_min)} мин`}
          </div>
        </div>
      </div>

      {/* Score Dynamics Chart */}
      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Динамика баллов на пробниках</h2>
            <p className="text-xs text-slate-500">
              Полные КИМ показывают тестовый балл (0–100), тематические подборки — долю первичного балла.
            </p>
          </div>
          <Link to="/builder" className="text-xs font-bold text-blue-600 hover:underline">
            Собрать новый пробник
          </Link>
        </div>
        <ScoreTrendChart points={scoreHistory} />
      </section>

      {/* Topic Weak Spots (authenticated) */}
      {user && (
        <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="h-5 w-5 text-rose-500" aria-hidden="true" />
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Темы, которые стоит подтянуть</h2>
                <p className="text-xs text-slate-500">{topicListHint}</p>
              </div>
            </div>
          </div>

          {weakTopics.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500">
              Пока недостаточно данных по темам КЭС. Решите задания в{' '}
              <Link to={`/bank?subject=${subject}`} className="font-bold text-blue-600 underline">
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
                    className={`rounded-xl border p-4 ${
                      weak ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      КЭС {topic.kes_code} · точность {formatDecimal(topic.accuracy_pct)}%
                    </div>
                    <Link
                      to={`/bank?subject=${subject}&topic_id=${topic.topic_id}`}
                      className="mt-1 block text-sm font-extrabold text-slate-900 hover:text-blue-700"
                    >
                      {topic.title}
                    </Link>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
                      <span>
                        Верно {topic.correct} из {topic.attempted}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-600">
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

      {/* Attempt History List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">История работ</h2>
            <p className="text-xs text-slate-500">
              Всего записей по фильтру: {historyTotal}
              {historyLoading ? ' · Обновляем список…' : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Фильтр по статусу работы">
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
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {historyError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{historyError}</div>
        )}

        {historyItems.length === 0 && !historyLoading ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center">
            <p className="text-sm font-bold text-slate-700">Пока нет работ в этом разделе</p>
            <p className="mt-1 text-xs text-slate-500">
              Здесь появятся ваши пробники и незаконченные черновики по выбранному предмету.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Link
                to="/builder"
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Собрать вариант
              </Link>
              <Link
                to={`/bank?subject=${subject}`}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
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
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900">{item.variant_title}</h3>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}>
                        {badge.label}
                      </span>
                      {item.is_full_kim && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          Полный КИМ
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Начата: {formatDateTime(item.started_at)}</span>
                      {item.finished_at && <span>Завершена: {formatDateTime(item.finished_at)}</span>}
                      {duration !== null && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {formatDecimal(duration)} мин
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-right">
                      <div className="text-sm font-extrabold text-slate-900">
                        {item.primary_score} / {item.max_primary_score}
                        <span className="ml-1 text-xs font-normal text-slate-500">первичных</span>
                      </div>
                      {item.test_score_100 !== null && (
                        <div className="text-xs font-extrabold text-blue-700">
                          {item.test_score_100} тестовых баллов
                        </div>
                      )}
                    </div>

                    {completed ? (
                      <Link
                        to={`/v/${item.variant_share_code}?attempt=${item.attempt_id}`}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                      >
                        Разбор
                      </Link>
                    ) : (
                      <Link
                        to={`/v/${item.variant_share_code}?resume=${item.attempt_id}`}
                        className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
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
          <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Назад
            </button>
            <span className="text-xs font-semibold text-slate-500">
              Страница {page} из {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((prev) => (prev < totalPages ? prev + 1 : prev))}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Вперёд
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
