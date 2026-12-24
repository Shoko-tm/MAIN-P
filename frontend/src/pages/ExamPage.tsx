import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Play,
  Trophy,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { MathContent } from '../components/MathContent';
import { useAuth } from '../context/AuthContext';
import type {
  AttemptResult,
  AttemptStartResponse,
  MatchStatus,
  Part2SelfCheckTask,
  VariantDetail,
} from '../types/api';
import { getSubjectTheme, pluralizePoints, pluralizeTasks } from '../utils/egeLabels';

interface StoredActiveAttempt {
  attempt: AttemptStartResponse;
  attempt_token?: string;
  stage: 'in_progress' | 'awaiting_self_check';
  part2Tasks: Part2SelfCheckTask[];
}

function formatRemainingSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function getStatusColorClasses(status: MatchStatus): string {
  switch (status) {
    case 'correct':
      return 'bg-emerald-600 text-white border-emerald-600';
    case 'partial':
      return 'bg-amber-500 text-white border-amber-500';
    case 'self_checked':
      return 'bg-blue-600 text-white border-blue-600';
    case 'wrong':
    default:
      return 'bg-rose-600 text-white border-rose-600';
  }
}

export function ExamPage() {
  const { code = '' } = useParams<{ code: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const [variant, setVariant] = useState<VariantDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [guestName, setGuestName] = useState<string>('');
  const [leaderboardOpen, setLeaderboardOpen] = useState<boolean>(false);

  const [activeAttempt, setActiveAttempt] = useState<AttemptStartResponse | null>(null);
  const [stage, setStage] = useState<'landing' | 'in_progress' | 'awaiting_self_check' | 'completed'>(
    'landing',
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [part2Tasks, setPart2Tasks] = useState<Part2SelfCheckTask[]>([]);
  const [selfScores, setSelfScores] = useState<Record<string, number>>({});
  const [result, setResult] = useState<AttemptResult | null>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const autoSubmittedRef = useRef<boolean>(false);

  const activeAttemptKey = `ege_active_attempt_${code.toUpperCase()}`;

  // Load variant metadata and optional completed attempt (?attempt=ID) or saved active session
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const variantData = await api.getVariant(code);
        if (!mounted) return;
        setVariant(variantData);

        const attemptParam = searchParams.get('attempt');
        if (attemptParam && Number(attemptParam) > 0) {
          const attemptId = Number(attemptParam);
          const storedAttemptToken = localStorage.getItem(`ege_attempt_token_${attemptId}`) ?? undefined;
          const loadedResult = await api.getAttempt(attemptId, storedAttemptToken);
          if (!mounted) return;
          setResult(loadedResult);
          setStage('completed');
          return;
        }

        // Restore active in-progress session from localStorage if present
        const rawActive = localStorage.getItem(activeAttemptKey);
        if (rawActive) {
          const parsed = JSON.parse(rawActive) as StoredActiveAttempt;
          if (parsed?.attempt?.attempt_id) {
            const restoredToken =
              parsed.attempt.attempt_token ||
              parsed.attempt_token ||
              localStorage.getItem(`ege_attempt_token_${parsed.attempt.attempt_id}`) ||
              '';
            setActiveAttempt({ ...parsed.attempt, attempt_token: restoredToken });
            setStage(parsed.stage);
            setPart2Tasks(parsed.part2Tasks ?? []);
            const rawDraft = localStorage.getItem(`ege_attempt_draft_${parsed.attempt.attempt_id}`);
            if (rawDraft) {
              setAnswers(JSON.parse(rawDraft) as Record<string, string>);
            }
          }
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Вариант не найден');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void load();
    return () => {
      mounted = false;
    };
  }, [code, searchParams, activeAttemptKey]);

  const handleStartAttempt = async () => {
    if (!variant || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const started = await api.startAttempt(
        variant.share_code,
        user ? undefined : guestName.trim() || 'Гость',
      );
      setActiveAttempt(started);
      setAnswers({});
      setStage('in_progress');
      autoSubmittedRef.current = false;
      localStorage.setItem(
        activeAttemptKey,
        JSON.stringify({
          attempt: started,
          attempt_token: started.attempt_token,
          stage: 'in_progress',
          part2Tasks: [],
        } satisfies StoredActiveAttempt),
      );
      if (started.attempt_token) {
        localStorage.setItem(`ege_attempt_token_${started.attempt_id}`, started.attempt_token);
      }
      localStorage.setItem(`ege_attempt_draft_${started.attempt_id}`, JSON.stringify({}));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось начать попытку');
    } finally {
      setSubmitting(false);
    }
  };

  const updateAnswer = (taskId: number, value: string) => {
    setAnswers((prev) => {
      const next = { ...prev, [String(taskId)]: value };
      if (activeAttempt) {
        try {
          localStorage.setItem(`ege_attempt_draft_${activeAttempt.attempt_id}`, JSON.stringify(next));
        } catch {
          // ignore quota error
        }
      }
      return next;
    });
  };

  const handleSubmitPart1 = useCallback(async () => {
    if (!activeAttempt || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.submitPart1(
        activeAttempt.attempt_id,
        answers,
        activeAttempt.attempt_token || undefined,
      );
      if (res.status === 'completed' && res.result) {
        setResult(res.result);
        setStage('completed');
        localStorage.removeItem(activeAttemptKey);
      } else {
        setPart2Tasks(res.part2_tasks);
        const initialScores: Record<string, number> = {};
        for (const p2 of res.part2_tasks) {
          initialScores[String(p2.task_id)] = 0;
        }
        setSelfScores(initialScores);
        setStage('awaiting_self_check');
        localStorage.setItem(
          activeAttemptKey,
          JSON.stringify({
            attempt: activeAttempt,
            attempt_token: activeAttempt.attempt_token,
            stage: 'awaiting_self_check',
            part2Tasks: res.part2_tasks,
          } satisfies StoredActiveAttempt),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отправки ответов 1-й части');
    } finally {
      setSubmitting(false);
    }
  }, [activeAttempt, answers, activeAttemptKey, submitting]);

  // Countdown timer during in_progress
  useEffect(() => {
    if (stage !== 'in_progress' || !activeAttempt || !activeAttempt.time_limit_min) {
      setRemainingSec(null);
      return;
    }

    const startMs = new Date(activeAttempt.started_at).getTime();
    const limitMs = activeAttempt.time_limit_min * 60 * 1000;
    const deadlineMs = Number.isNaN(startMs) ? Date.now() + limitMs : startMs + limitMs;

    const tick = () => {
      const diff = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setRemainingSec(diff);
      if (diff === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmitPart1();
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [stage, activeAttempt, handleSubmitPart1]);

  const handleFinalize = async () => {
    if (!activeAttempt || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const finalResult = await api.finalizeAttempt(
        activeAttempt.attempt_id,
        selfScores,
        activeAttempt.attempt_token || undefined,
      );
      setResult(finalResult);
      setStage('completed');
      localStorage.removeItem(activeAttemptKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось завершить самопроверку');
    } finally {
      setSubmitting(false);
    }
  };

  const theme = useMemo(
    () => getSubjectTheme(variant?.subject_slug ?? result?.subject_slug ?? 'math_prof'),
    [variant?.subject_slug, result?.subject_slug],
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-slate-500">
        Загрузка варианта...
      </div>
    );
  }

  if (error && !variant && !result) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
          <div className="text-base font-bold text-rose-800">{error}</div>
          <Link
            to="/bank"
            className="mt-4 inline-block rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
          >
            Вернуться в банк заданий
          </Link>
        </div>
      </div>
    );
  }

  /* ========================== STAGE 3: COMPLETED PROTOCOL ========================== */
  if (stage === 'completed' && result) {
    return (
      <div className="mx-auto max-w-5xl px-4 pb-20 pt-6 sm:px-6">
        <section className="mb-6 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div
            className="subject-banner px-6 py-6 text-white"
            style={{ backgroundColor: result.subject_slug === 'physics' ? 'var(--subject-physics)' : 'var(--subject-math)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-white">
                  Протокол проверки варианта #{result.variant_share_code}
                </div>
                <h1 className="mt-1 text-2xl font-extrabold">{result.variant_title}</h1>
                <div className="mt-1 text-sm text-white">
                  Участник: <strong>{result.participant_name}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded-2xl bg-white/15 px-5 py-3 text-center backdrop-blur">
                  <div className="text-xs text-white">Первичный балл</div>
                  <div className="text-2xl font-extrabold">
                    {result.primary_score} / {result.max_primary_score}
                  </div>
                </div>

                {result.test_score_100 !== null && (
                  <div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-3 text-slate-900 shadow-lg">
                    <Award className="h-8 w-8 text-amber-500" />
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Тестовый балл ЕГЭ
                      </div>
                      <div className="text-3xl font-black text-blue-700">
                        {result.test_score_100}
                        <span className="text-sm font-semibold text-slate-400"> / 100</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Color-coded KIM Map */}
          <div className="p-6">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Карта выполнения заданий
            </div>
            <div className="flex flex-wrap gap-2">
              {result.items.map((item, idx) => (
                <a
                  key={item.task_id}
                  href={`#review-task-${item.task_id}`}
                  className={`inline-flex h-10 min-w-11 flex-col items-center justify-center rounded-xl border px-2 text-xs font-bold shadow-sm ${getStatusColorClasses(
                    item.match_status,
                  )}`}
                  title={`КИМ №${item.kim_number}: ${item.awarded_primary_score}/${item.max_primary_score}`}
                >
                  <span>№{item.kim_number || idx + 1}</span>
                  <span className="text-[10px] opacity-90">
                    {item.awarded_primary_score}/{item.max_primary_score}
                  </span>
                </a>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-emerald-600" /> Верно
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-amber-500" /> Частично верно
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-rose-600" /> Неверно
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-blue-600" /> Самопроверка (2-я часть)
              </span>
            </div>
          </div>
        </section>

        {/* Detailed Task-by-Task Review */}
        <div className="space-y-4">
          {result.items.map((item, idx) => (
            <article
              id={`review-task-${item.task_id}`}
              key={item.task_id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                    #{idx + 1} • КИМ №{item.kim_number}
                  </span>
                  <span className="font-mono text-xs text-slate-400">{item.fipi_id}</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-bold ${getStatusColorClasses(
                    item.match_status,
                  )}`}
                >
                  {item.match_status === 'correct' && <CheckCircle2 className="h-3.5 w-3.5" />}
                  {item.match_status === 'partial' && <AlertTriangle className="h-3.5 w-3.5" />}
                  {item.match_status === 'wrong' && <XCircle className="h-3.5 w-3.5" />}
                  <span>
                    {item.awarded_primary_score} из {pluralizePoints(item.max_primary_score)}
                  </span>
                </span>
              </div>

              <MathContent content={item.condition_text} images={item.images} className="mb-4 text-sm" />

              {item.part === 1 && (
                <div className="mb-3 flex flex-wrap gap-4 rounded-xl bg-slate-50 px-4 py-2.5 text-sm">
                  <div>
                    Ваш ответ:{' '}
                    <strong className="font-mono">{item.user_answer || '— (нет ответа)'}</strong>
                  </div>
                  {item.correct_answer && (
                    <div>
                      Правильный ответ:{' '}
                      <strong className="font-mono text-emerald-700">{item.correct_answer}</strong>
                    </div>
                  )}
                </div>
              )}

              {item.solution_text && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Решение
                  </div>
                  <MathContent content={item.solution_text} className="text-sm" />
                </div>
              )}

              {item.grading_criteria && item.grading_criteria.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                  <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Критерии ФИПИ
                  </div>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {item.grading_criteria.map((c, cIdx) => (
                      <li key={cIdx} className="flex justify-between gap-3 border-b border-slate-100 py-1 last:border-0">
                        <MathContent content={c.description} />
                        <span className="shrink-0 font-bold">{pluralizePoints(c.score)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    );
  }

  /* ========================== STAGE 2: PART 2 SELF-CHECK ========================== */
  if (stage === 'awaiting_self_check') {
    return (
      <div className="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-6">
        <div className="mb-6 rounded-2xl border border-blue-200 bg-blue-50 p-5">
          <h1 className="text-xl font-extrabold text-slate-900">
            Шаг 2: Самопроверка заданий 2-й части по критериям ФИПИ
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Ответы 1-й части сохранены и проверены автоматически. Сверьте свои письменные решения на черновике с эталонными критериями и выставьте баллы за каждое задание.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-5">
          {part2Tasks.map((task) => {
            const currentScore = selfScores[String(task.task_id)] ?? 0;
            const scoreOptions = Array.from({ length: task.max_primary_score + 1 }, (_, i) => i);

            return (
              <article
                key={task.task_id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
                  <span className="rounded-lg bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
                    Задание №{task.kim_number} (максимум {pluralizePoints(task.max_primary_score)})
                  </span>
                </div>

                <MathContent content={task.condition_text} images={task.images} className="mb-4 text-sm" />

                {task.solution_text && (
                  <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Эталонное решение
                    </div>
                    <MathContent content={task.solution_text} className="text-sm" />
                  </div>
                )}

                {task.grading_criteria && task.grading_criteria.length > 0 && (
                  <div className="mb-4 overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Критерии оценивания ФИПИ</th>
                          <th className="w-20 px-3 py-2 text-center">Баллы</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {task.grading_criteria.map((c, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2">
                              <MathContent content={c.description} />
                            </td>
                            <td className="px-3 py-2 text-center font-bold">{c.score}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div>
                  <div className="mb-2 text-xs font-bold text-slate-700">Ваша самооценка по критериям:</div>
                  <div className="flex flex-wrap gap-2">
                    {scoreOptions.map((pts) => {
                      const active = currentScore === pts;
                      return (
                        <button
                          key={pts}
                          type="button"
                          onClick={() =>
                            setSelfScores((prev) => ({ ...prev, [String(task.task_id)]: pts }))
                          }
                          className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-600 text-white shadow'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {pluralizePoints(pts)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleFinalize()}
            className="rounded-2xl bg-blue-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Расчёт итогового балла...' : 'Завершить самопроверку и рассчитать балл'}
          </button>
        </div>
      </div>
    );
  }

  /* ========================== STAGE 1: ACTIVE EXAM RUNNER ========================== */
  if (stage === 'in_progress' && variant) {
    return (
      <div className="mx-auto max-w-5xl px-4 pb-24 pt-6 sm:px-6">
        {/* Sticky Exam Bar: Timer + KIM Navigation Matrix */}
        <div className="sticky top-16 z-20 mb-6 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-md backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-500">{variant.subject_title}</div>
              <h1 className="text-base font-extrabold text-slate-900">{variant.title}</h1>
            </div>

            <div className="flex items-center gap-3">
              {remainingSec !== null && (
                <div
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-mono text-sm font-extrabold ${
                    remainingSec < 300 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  <Clock className="h-4 w-4" />
                  <span>{formatRemainingSeconds(remainingSec)}</span>
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitPart1()}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? 'Отправка...' : 'Сдать работу'}
              </button>
            </div>
          </div>

          {/* Clickable KIM Number Matrix */}
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
            {variant.tasks.map((task, idx) => {
              const hasDraft = Boolean(answers[String(task.id)]?.trim());
              return (
                <a
                  key={task.id}
                  href={`#exam-task-${task.id}`}
                  className={`inline-flex h-8 min-w-9 items-center justify-center rounded-lg border px-2 text-xs font-bold transition-colors ${
                    hasDraft
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : task.part === 2
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  №{task.kim_number || idx + 1}
                </a>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {/* Exam Tasks */}
        <div className="space-y-4">
          {variant.tasks.map((task, idx) => (
            <article
              id={`exam-task-${task.id}`}
              key={task.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className={`rounded-lg px-2.5 py-1 text-xs font-bold ${theme.badge}`}>
                    #{idx + 1} • Задание №{task.kim_number}
                  </span>
                  <span className="text-xs text-slate-500">
                    Часть {task.part} ({pluralizePoints(task.max_primary_score)})
                  </span>
                </div>
                <span className="font-mono text-xs text-slate-400">{task.fipi_id}</span>
              </div>

              <MathContent content={task.condition_text} images={task.images} className="mb-4 text-[15px]" />

              {task.part === 1 ? (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label htmlFor={`answer-input-${task.id}`} className="text-xs font-bold text-slate-600">
                    Ответ:
                  </label>
                  <input
                    id={`answer-input-${task.id}`}
                    type="text"
                    value={answers[String(task.id)] ?? ''}
                    onChange={(e) => updateAnswer(task.id, e.target.value)}
                    placeholder="Введите краткий ответ..."
                    className="w-60 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  {task.answer_unit && (
                    <span
                      data-testid="answer-unit"
                      className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700"
                      title="Единица измерения ответа"
                    >
                      {task.answer_unit}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-xs text-indigo-900">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <span>
                    Решите на черновике — после завершения откроются критерии ФИПИ для самопроверки.
                  </span>
                </div>
              )}
            </article>
          ))}
        </div>

        <div className="mt-8 flex justify-center">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmitPart1()}
            className="rounded-2xl bg-blue-600 px-8 py-3.5 text-base font-extrabold text-white shadow-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Проверка...' : 'Завершить и проверить'}
          </button>
        </div>
      </div>
    );
  }

  /* ========================== STAGE 0: VARIANT LANDING ========================== */
  if (!variant) return null;

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6">
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div
          className="subject-banner px-6 py-7 text-white"
          style={{ backgroundColor: variant.subject_slug === 'physics' ? 'var(--subject-physics)' : 'var(--subject-math)' }}
        >
          <div className="text-xs font-bold uppercase tracking-wider text-white">
            {variant.subject_title} • Код варианта #{variant.share_code}
          </div>
          <h1 className="mt-1 text-2xl font-extrabold">{variant.title}</h1>
          {variant.author_username && (
            <div className="mt-1 text-xs text-white">Автор: {variant.author_username}</div>
          )}
        </div>

        <div className="p-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-slate-50 p-3.5">
              <div className="text-xs text-slate-500">Количество заданий</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {pluralizeTasks(variant.tasks.length)}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 p-3.5">
              <div className="text-xs text-slate-500">Максимум баллов</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {pluralizePoints(variant.max_primary_score)}
                {variant.is_full_kim ? ' (100 б.)' : ''}
              </div>
            </div>
            <div className="col-span-2 rounded-2xl bg-slate-50 p-3.5 sm:col-span-1">
              <div className="text-xs text-slate-500">Время на выполнение</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {variant.time_limit_min ? `${variant.time_limit_min} мин` : 'Без таймера'}
              </div>
            </div>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              {error}
            </div>
          )}

          {!user && (
            <div className="mt-6">
              <label htmlFor="guest-name-input" className="mb-1.5 block text-xs font-bold text-slate-700">
                Ваше имя (для таблицы результатов варианта)
              </label>
              <input
                id="guest-name-input"
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Например: Иван Петров, 11А"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleStartAttempt()}
            className={`mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-base font-extrabold text-white shadow-md disabled:opacity-50 ${theme.accentBg} ${theme.accentHover}`}
          >
            <Play className="h-5 w-5" />
            <span>{submitting ? 'Запуск...' : 'Начать вариант'}</span>
          </button>
        </div>
      </section>

      {/* Collapsible Participant Leaderboard */}
      {variant.submissions && variant.submissions.length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <button
            type="button"
            onClick={() => setLeaderboardOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-left"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Trophy className="h-4 w-4 text-amber-500" />
              <span>Таблица результатов ({variant.submissions.length})</span>
            </div>
            {leaderboardOpen ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {leaderboardOpen && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">Участник</th>
                    <th className="py-2 pr-3">Первичный балл</th>
                    <th className="py-2 pr-3">Тестовый балл</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {variant.submissions.map((sub, idx) => (
                    <tr key={sub.attempt_id}>
                      <td className="py-2.5 pr-3 font-bold text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">
                        {sub.participant_name}
                        {sub.is_guest && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                            гость
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-bold text-slate-900">
                        {sub.primary_score} / {sub.max_primary_score}
                      </td>
                      <td className="py-2.5 pr-3 font-extrabold text-blue-700">
                        {sub.test_score_100 !== null ? `${sub.test_score_100} / 100` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
