import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Play,
  RotateCcw,
  Trophy,
  Wrench,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { MathContent } from '../components/MathContent';
import { useAuth } from '../context/AuthContext';
import type {
  AttemptDraftPayload,
  AttemptResult,
  AttemptSessionResponse,
  AttemptStartResponse,
  MatchStatus,
  Part2SelfCheckTask,
  VariantDetail,
  VariantSubmissionSummary,
} from '../types/api';
import { getSubjectTheme, pluralizePoints, pluralizeTasks } from '../utils/egeLabels';
import {
  computeDurationMinutes,
  getAttemptJournalEntry,
  getStoredAttemptToken,
  upsertAttemptJournalEntry,
} from '../utils/attemptJournal';

interface StoredActiveAttempt {
  attempt: AttemptStartResponse;
  attempt_token?: string;
  stage: 'in_progress' | 'awaiting_self_check';
  part2Tasks: Part2SelfCheckTask[];
  selfScores?: Record<string, number>;
}

function formatRemainingSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatDateTime(value: string | null | undefined): string {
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

function formatDuration(minutes: number | null): string {
  if (minutes === null) return '—';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} мин`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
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

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function readLocalDraft(attemptId: number): Record<string, string> {
  try {
    const parsed = safeParseJson<Record<string, unknown>>(localStorage.getItem(`ege_attempt_draft_${attemptId}`));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

function writeLocalDraft(attemptId: number, draft: Record<string, string>): void {
  try {
    localStorage.setItem(`ege_attempt_draft_${attemptId}`, JSON.stringify(draft));
  } catch {
    // ignore storage quota / availability errors
  }
}

function persistActiveSession(key: string, data: StoredActiveAttempt): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore storage quota / availability errors
  }
}

function persistAttemptToken(attemptId: number, token: string): void {
  if (!token) return;
  try {
    localStorage.setItem(`ege_attempt_token_${attemptId}`, token);
  } catch {
    // ignore storage quota / availability errors
  }
}

export function ExamPage() {
  const { code = '' } = useParams<{ code: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const attemptParam = searchParams.get('attempt');
  const resumeParam = searchParams.get('resume');

  const [variant, setVariant] = useState<VariantDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [guestName, setGuestName] = useState<string>('');
  const [leaderboardOpen, setLeaderboardOpen] = useState<boolean>(false);

  const [activeAttempt, setActiveAttempt] = useState<AttemptStartResponse | null>(null);
  const [savedLocal, setSavedLocal] = useState<StoredActiveAttempt | null>(null);
  const [stage, setStage] = useState<'landing' | 'in_progress' | 'awaiting_self_check' | 'completed'>(
    'landing',
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [part2Tasks, setPart2Tasks] = useState<Part2SelfCheckTask[]>([]);
  const [selfScores, setSelfScores] = useState<Record<string, number>>({});
  const [result, setResult] = useState<AttemptResult | null>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [resuming, setResuming] = useState<boolean>(false);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'local'>('idle');
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const autoSubmittedRef = useRef<boolean>(false);

  const [protocolFilter, setProtocolFilter] = useState<'all' | 'mistakes'>('all');
  const [buildingMistakes, setBuildingMistakes] = useState<boolean>(false);

  const activeAttemptKey = `ege_active_attempt_${code.toUpperCase()}`;

  const writeCompletedJournal = useCallback((completed: AttemptResult, isFullKim: boolean, fallbackToken?: string) => {
    const token = fallbackToken || getStoredAttemptToken(completed.attempt_id);
    if (token) persistAttemptToken(completed.attempt_id, token);
    upsertAttemptJournalEntry({
      attempt_id: completed.attempt_id,
      ...(token ? { attempt_token: token } : {}),
      variant_share_code: completed.variant_share_code,
      variant_title: completed.variant_title,
      subject_slug: completed.subject_slug,
      is_full_kim: isFullKim,
      status: 'completed',
      primary_score: completed.primary_score,
      max_primary_score: completed.max_primary_score,
      test_score_100: completed.test_score_100,
      started_at: completed.started_at,
      finished_at: completed.finished_at ?? new Date().toISOString(),
    });
  }, []);

  const cleanCompletedStorage = useCallback(
    (attemptId: number, shareCode: string) => {
      try {
        localStorage.removeItem(`ege_active_attempt_${shareCode.toUpperCase()}`);
        localStorage.removeItem(activeAttemptKey);
        localStorage.removeItem(`ege_attempt_draft_${attemptId}`);
      } catch {
        // ignore storage availability errors
      }
      setSavedLocal(null);
    },
    [activeAttemptKey],
  );

  const applySession = useCallback(
    (session: AttemptSessionResponse, variantData: VariantDetail | null) => {
      const token = session.attempt_token || getStoredAttemptToken(session.attempt_id) || '';
      persistAttemptToken(session.attempt_id, token);

      const attemptStart: AttemptStartResponse = {
        attempt_id: session.attempt_id,
        attempt_token: token,
        variant_share_code: session.variant_share_code,
        status: session.status,
        started_at: session.started_at,
        time_limit_min: session.time_limit_min,
      };

      if (session.status === 'completed' && session.result) {
        cleanCompletedStorage(session.attempt_id, session.variant_share_code);
        writeCompletedJournal(session.result, variantData?.is_full_kim ?? false, token);
        setActiveAttempt(attemptStart);
        setResult(session.result);
        setStage('completed');
        setProtocolFilter('all');
        return;
      }

      const mergedAnswers: Record<string, string> = {
        ...readLocalDraft(session.attempt_id),
        ...(session.answers ?? {}),
      };
      const p2Tasks = session.part2_tasks ?? [];
      const nextScores: Record<string, number> = { ...(session.self_scores ?? {}) };
      for (const task of p2Tasks) {
        if (nextScores[String(task.task_id)] === undefined) nextScores[String(task.task_id)] = 0;
      }
      const nextStage = session.status === 'awaiting_self_check' ? 'awaiting_self_check' : 'in_progress';

      setActiveAttempt(attemptStart);
      setAnswers(mergedAnswers);
      setPart2Tasks(p2Tasks);
      setSelfScores(nextScores);
      setResult(null);
      setStage(nextStage);
      setSavedLocal(null);
      setDraftStatus('idle');
      autoSubmittedRef.current = false;

      writeLocalDraft(session.attempt_id, mergedAnswers);
      persistActiveSession(activeAttemptKey, {
        attempt: attemptStart,
        attempt_token: token,
        stage: nextStage,
        part2Tasks: p2Tasks,
        selfScores: nextScores,
      });

      upsertAttemptJournalEntry({
        attempt_id: session.attempt_id,
        ...(token ? { attempt_token: token } : {}),
        variant_share_code: session.variant_share_code,
        variant_title: variantData?.title ?? `Вариант #${session.variant_share_code}`,
        subject_slug: variantData?.subject_slug ?? 'math_prof',
        is_full_kim: variantData?.is_full_kim ?? false,
        status: nextStage,
        primary_score: getAttemptJournalEntry(session.attempt_id)?.primary_score ?? 0,
        max_primary_score: variantData?.max_primary_score ?? 0,
        test_score_100: null,
        started_at: session.started_at,
        finished_at: null,
      });
    },
    [activeAttemptKey, cleanCompletedStorage, writeCompletedJournal],
  );

  // Load variant metadata, completed protocol (?attempt=ID), session resume (?resume=ID) or landing choice
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setResult(null);
      setActiveAttempt(null);
      setStage('landing');
      setSavedLocal(null);
      setProtocolFilter('all');
      setDraftStatus('idle');
      autoSubmittedRef.current = false;

      try {
        const variantData = await api.getVariant(code);
        if (!mounted) return;
        setVariant(variantData);

        const attemptId = attemptParam && Number(attemptParam) > 0 ? Number(attemptParam) : null;
        const resumeId = resumeParam && Number(resumeParam) > 0 ? Number(resumeParam) : null;

        if (attemptId) {
          try {
            const loadedResult = await api.getAttempt(attemptId, getStoredAttemptToken(attemptId));
            if (!mounted) return;
            writeCompletedJournal(loadedResult, variantData.is_full_kim);
            setResult(loadedResult);
            setStage('completed');
          } catch (err) {
            if (mounted) {
              setError(err instanceof Error ? err.message : 'Не удалось загрузить протокол работы');
            }
          }
          return;
        }

        if (resumeId) {
          try {
            const session = await api.getAttemptSession(resumeId, getStoredAttemptToken(resumeId));
            if (!mounted) return;
            applySession(session, variantData);
          } catch (err) {
            if (mounted) {
              setError(err instanceof Error ? err.message : 'Не удалось восстановить сохранённую сессию');
            }
          }
          return;
        }

        // Plain /v/:code never auto-enters an active exam: offer explicit choice if local draft exists
        let rawActive: string | null = null;
        try {
          rawActive = localStorage.getItem(activeAttemptKey);
        } catch {
          rawActive = null;
        }
        const parsed = safeParseJson<StoredActiveAttempt>(rawActive);
        if (
          parsed &&
          parsed.attempt &&
          Number.isInteger(parsed.attempt.attempt_id) &&
          parsed.attempt.attempt_id > 0 &&
          (parsed.stage === 'in_progress' || parsed.stage === 'awaiting_self_check')
        ) {
          setSavedLocal(parsed);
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
  }, [code, attemptParam, resumeParam, activeAttemptKey, applySession, writeCompletedJournal]);

  const resumeAttemptById = async (attemptId: number, fallback?: StoredActiveAttempt | null) => {
    if (resuming || submitting) return;
    setResuming(true);
    setError(null);
    try {
      const session = await api.getAttemptSession(attemptId, getStoredAttemptToken(attemptId));
      applySession(session, variant);
    } catch (err) {
      if (fallback) {
        const localToken =
          fallback.attempt.attempt_token ||
          fallback.attempt_token ||
          getStoredAttemptToken(attemptId) ||
          '';
        const localAttempt: AttemptStartResponse = {
          ...fallback.attempt,
          attempt_token: localToken,
        };
        setActiveAttempt(localAttempt);
        setAnswers(readLocalDraft(attemptId));
        setPart2Tasks(fallback.part2Tasks ?? []);
        setSelfScores(fallback.selfScores ?? {});
        setStage(fallback.stage === 'awaiting_self_check' ? 'awaiting_self_check' : 'in_progress');
        setSavedLocal(null);
        setError('Сервер сейчас недоступен — открыта локальная копия черновика. Отправка станет доступна при восстановлении связи.');
      } else {
        setStage('landing');
        setError(err instanceof Error ? err.message : 'Не удалось продолжить сохранённую работу');
      }
    } finally {
      setResuming(false);
    }
  };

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
      setPart2Tasks([]);
      setSelfScores({});
      setResult(null);
      setStage('in_progress');
      setSavedLocal(null);
      setDraftStatus('idle');
      autoSubmittedRef.current = false;

      persistActiveSession(activeAttemptKey, {
        attempt: started,
        attempt_token: started.attempt_token,
        stage: 'in_progress',
        part2Tasks: [],
      });
      persistAttemptToken(started.attempt_id, started.attempt_token);
      writeLocalDraft(started.attempt_id, {});

      upsertAttemptJournalEntry({
        attempt_id: started.attempt_id,
        ...(started.attempt_token ? { attempt_token: started.attempt_token } : {}),
        variant_share_code: started.variant_share_code || variant.share_code,
        variant_title: variant.title,
        subject_slug: variant.subject_slug,
        is_full_kim: variant.is_full_kim,
        status: 'in_progress',
        primary_score: 0,
        max_primary_score: variant.max_primary_score,
        test_score_100: null,
        started_at: started.started_at,
        finished_at: null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось начать попытку');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartFreshInsteadOfLocal = async () => {
    if (savedLocal) {
      writeLocalDraft(savedLocal.attempt.attempt_id, {});
    }
    try {
      localStorage.removeItem(activeAttemptKey);
    } catch {
      // ignore storage errors
    }
    setSavedLocal(null);
    await handleStartAttempt();
  };

  const updateAnswer = (taskId: number, value: string) => {
    setAnswers((prev) => {
      const next = { ...prev, [String(taskId)]: value };
      if (activeAttempt) {
        writeLocalDraft(activeAttempt.attempt_id, next);
      }
      return next;
    });
    setDraftStatus('idle');
  };

  const handleSubmitPart1 = useCallback(async () => {
    if (!activeAttempt || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.submitPart1(
        activeAttempt.attempt_id,
        answers,
        activeAttempt.attempt_token || getStoredAttemptToken(activeAttempt.attempt_id),
      );
      if (res.status === 'completed' && res.result) {
        cleanCompletedStorage(res.result.attempt_id, res.result.variant_share_code);
        writeCompletedJournal(res.result, variant?.is_full_kim ?? false, activeAttempt.attempt_token);
        setResult(res.result);
        setStage('completed');
        setProtocolFilter('all');
      } else {
        const initialScores: Record<string, number> = { ...selfScores };
        for (const p2 of res.part2_tasks) {
          if (initialScores[String(p2.task_id)] === undefined) initialScores[String(p2.task_id)] = 0;
        }
        setPart2Tasks(res.part2_tasks);
        setSelfScores(initialScores);
        setStage('awaiting_self_check');
        setDraftStatus('idle');
        persistActiveSession(activeAttemptKey, {
          attempt: activeAttempt,
          attempt_token: activeAttempt.attempt_token,
          stage: 'awaiting_self_check',
          part2Tasks: res.part2_tasks,
          selfScores: initialScores,
        });

        const existing = getAttemptJournalEntry(activeAttempt.attempt_id);
        upsertAttemptJournalEntry({
          attempt_id: activeAttempt.attempt_id,
          attempt_token: activeAttempt.attempt_token || existing?.attempt_token,
          variant_share_code: existing?.variant_share_code || variant?.share_code || activeAttempt.variant_share_code,
          variant_title: existing?.variant_title || variant?.title || 'Пробник ЕГЭ',
          subject_slug: existing?.subject_slug || variant?.subject_slug || 'math_prof',
          is_full_kim: existing?.is_full_kim ?? variant?.is_full_kim ?? false,
          status: 'awaiting_self_check',
          primary_score: existing?.primary_score ?? 0,
          max_primary_score: existing?.max_primary_score || variant?.max_primary_score || 0,
          test_score_100: null,
          started_at: existing?.started_at || activeAttempt.started_at,
          finished_at: null,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отправки ответов 1-й части');
    } finally {
      setSubmitting(false);
    }
  }, [activeAttempt, answers, selfScores, activeAttemptKey, submitting, cleanCompletedStorage, writeCompletedJournal, variant]);

  // Debounced server draft autosave (1.5 s after last edit), never blocks submission
  const draftPayload = useMemo<AttemptDraftPayload | null>(() => {
    if (stage === 'in_progress') return { answers };
    if (stage === 'awaiting_self_check') return { self_scores: selfScores };
    return null;
  }, [stage, answers, selfScores]);

  useEffect(() => {
    if (!activeAttempt || !draftPayload) return;
    const timer = window.setTimeout(() => {
      const token = activeAttempt.attempt_token || getStoredAttemptToken(activeAttempt.attempt_id);
      setDraftStatus('saving');
      api
        .saveAttemptDraft(activeAttempt.attempt_id, draftPayload, token || undefined)
        .then(() => setDraftStatus('saved'))
        .catch(() => setDraftStatus('local'));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [activeAttempt, draftPayload]);

  // Persist self-check scores locally as well
  useEffect(() => {
    if (stage !== 'awaiting_self_check' || !activeAttempt) return;
    persistActiveSession(activeAttemptKey, {
      attempt: activeAttempt,
      attempt_token: activeAttempt.attempt_token,
      stage: 'awaiting_self_check',
      part2Tasks,
      selfScores,
    });
  }, [stage, selfScores, activeAttempt, part2Tasks, activeAttemptKey]);

  // Countdown timer during in_progress
  useEffect(() => {
    if (stage !== 'in_progress' || !activeAttempt || !activeAttempt.time_limit_min) {
      setRemainingSec(null);
      return;
    }

    const startMs = new Date(activeAttempt.started_at).getTime();
    const limitMs = activeAttempt.time_limit_min * 60 * 1000;
    const deadlineMs = Number.isNaN(startMs) ? Date.now() + limitMs : startMs + limitMs;

    if (deadlineMs - Date.now() <= 0) {
      // Deadline already passed before this screen was opened/restored: never silently auto-submit.
      setRemainingSec(0);
      return;
    }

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
        activeAttempt.attempt_token || getStoredAttemptToken(activeAttempt.attempt_id),
      );
      cleanCompletedStorage(finalResult.attempt_id, finalResult.variant_share_code);
      writeCompletedJournal(finalResult, variant?.is_full_kim ?? false, activeAttempt.attempt_token);
      setResult(finalResult);
      setStage('completed');
      setProtocolFilter('all');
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

  const missedItems = useMemo(
    () => (result ? result.items.filter((item) => item.awarded_primary_score < item.max_primary_score) : []),
    [result],
  );

  const protocolSummary = useMemo(() => {
    if (!result) return { full: 0, partial: 0, zero: 0 };
    let full = 0;
    let partial = 0;
    let zero = 0;
    for (const item of result.items) {
      if (item.awarded_primary_score >= item.max_primary_score) full += 1;
      else if (item.awarded_primary_score > 0) partial += 1;
      else zero += 1;
    }
    return { full, partial, zero };
  }, [result]);

  const missedKimNumbers = useMemo(() => {
    return Array.from(new Set(missedItems.map((item) => item.kim_number))).sort((a, b) => a - b);
  }, [missedItems]);

  const handleBuildMistakeVariant = async () => {
    if (!result || missedItems.length === 0 || buildingMistakes) return;
    setBuildingMistakes(true);
    setError(null);
    try {
      const taskIds = Array.from(new Set(missedItems.map((item) => item.task_id)));
      const created = await api.createVariant({
        subject_slug: result.subject_slug,
        title: `Работа над ошибками — ${result.variant_title}`.slice(0, 255),
        task_ids: taskIds,
        is_full_kim: false,
        time_limit_min: null,
      });
      navigate(`/v/${created.share_code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось собрать вариант по ошибкам');
      setBuildingMistakes(false);
    }
  };

  const canReviewSubmission = (sub: VariantSubmissionSummary): boolean => {
    if (sub.status !== 'completed') return false;
    if (variant?.is_author || user?.role === 'admin') return true;
    if (!sub.is_guest && user && user.username === sub.participant_name) return true;
    return Boolean(getStoredAttemptToken(sub.attempt_id));
  };

  const draftIndicatorText =
    draftStatus === 'saving'
      ? 'Сохраняем…'
      : draftStatus === 'saved'
        ? 'Черновик сохранён'
        : draftStatus === 'local'
          ? 'Локальная копия сохранена'
          : 'Автосохранение включено';

  if (loading || authLoading) {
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
    const visibleItems = protocolFilter === 'mistakes' ? missedItems : result.items;
    const durationMin = computeDurationMinutes(result.started_at, result.finished_at);

    return (
      <div className="mx-auto max-w-5xl px-4 pb-20 pt-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Link to={`/v/${result.variant_share_code}`} className="text-xs font-bold text-blue-600 hover:underline">
            ← К странице варианта
          </Link>
          <Link
            to="/progress"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <BarChart3 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            <span>История и прогресс</span>
          </Link>
        </div>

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
                <div className="mt-1 text-xs text-white/90">
                  Завершена: {formatDateTime(result.finished_at)} · Время выполнения: {formatDuration(durationMin)}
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

          {/* Summary breakdown */}
          <div className="grid grid-cols-3 gap-3 border-b border-slate-100 px-6 pt-5">
            <div className="rounded-xl bg-emerald-50 px-3 py-2.5 text-center">
              <div className="text-lg font-black text-emerald-700">{protocolSummary.full}</div>
              <div className="text-[11px] font-semibold text-emerald-800">На полный балл</div>
            </div>
            <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-center">
              <div className="text-lg font-black text-amber-700">{protocolSummary.partial}</div>
              <div className="text-[11px] font-semibold text-amber-800">Частичный балл</div>
            </div>
            <div className="rounded-xl bg-rose-50 px-3 py-2.5 text-center">
              <div className="text-lg font-black text-rose-700">{protocolSummary.zero}</div>
              <div className="text-[11px] font-semibold text-rose-800">Без балла</div>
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

        {/* Error filter & Study-loop actions */}
        <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Фильтр заданий протокола">
              <button
                type="button"
                aria-pressed={protocolFilter === 'all'}
                onClick={() => setProtocolFilter('all')}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                  protocolFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Все задания
              </button>
              <button
                type="button"
                aria-pressed={protocolFilter === 'mistakes'}
                onClick={() => setProtocolFilter('mistakes')}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                  protocolFilter === 'mistakes' ? 'bg-white text-rose-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ошибки и недочёты ({missedItems.length})
              </button>
            </div>

            {missedItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={buildingMistakes}
                  onClick={() => void handleBuildMistakeVariant()}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{buildingMistakes ? 'Собираем вариант…' : 'Собрать работу над ошибками'}</span>
                </button>
                <Link
                  to={`/builder?subject=${result.subject_slug}&kim=${missedKimNumbers.join(',')}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Тренировать эти номера новыми задачами</span>
                </Link>
              </div>
            )}
          </div>

          {missedItems.length === 0 && (
            <p className="mt-3 text-xs font-semibold text-emerald-700">
              Отличный результат — ни одной ошибки, все задания выполнены на максимальный балл!
            </p>
          )}
        </section>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>
        )}

        {/* Detailed Task-by-Task Review */}
        {visibleItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Ошибок и частичных баллов нет — все задания решены верно.
          </div>
        ) : (
          <div className="space-y-4">
            {visibleItems.map((item) => {
              const originalIdx = result.items.findIndex((entry) => entry.task_id === item.task_id);
              return (
                <article
                  id={`review-task-${item.task_id}`}
                  key={item.task_id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                        #{originalIdx >= 0 ? originalIdx + 1 : item.order_index} • КИМ №{item.kim_number}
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
              );
            })}
          </div>
        )}
      </div>
    );
  }

  /* ========================== STAGE 2: PART 2 SELF-CHECK ========================== */
  if (stage === 'awaiting_self_check') {
    return (
      <div className="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-6">
        <div className="mb-6 rounded-2xl border border-blue-200 bg-blue-50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">
                Шаг 2: Самопроверка заданий 2-й части по критериям ФИПИ
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Ответы 1-й части сохранены и проверены автоматически. Сверьте свои письменные решения на черновике с эталонными критериями и выставьте баллы за каждое задание.
              </p>
            </div>
            <span className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm">
              {draftIndicatorText}
            </span>
          </div>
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
                          onClick={() => {
                            setDraftStatus('idle');
                            setSelfScores((prev) => ({ ...prev, [String(task.task_id)]: pts }));
                          }}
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
              <div className="mt-0.5 text-[11px] font-medium text-slate-500">{draftIndicatorText}</div>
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
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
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

  const classAnalytics = variant.class_analytics ?? null;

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

          {savedLocal && (
            <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Найдена незавершённая работа на этом устройстве
              </div>
              <p className="mt-1 text-xs text-slate-700">
                Начата {formatDateTime(savedLocal.attempt.started_at)} ·{' '}
                {savedLocal.stage === 'awaiting_self_check'
                  ? 'этап самопроверки 2-й части'
                  : 'выполнение 1-й части'}
                . Таймер не запущен, пока вы не нажмёте «Продолжить работу».
              </p>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={resuming || submitting}
                  onClick={() => void resumeAttemptById(savedLocal.attempt.attempt_id, savedLocal)}
                  className="rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
                >
                  {resuming ? 'Восстанавливаем…' : 'Продолжить работу'}
                </button>
                <button
                  type="button"
                  disabled={resuming || submitting}
                  onClick={() => void handleStartFreshInsteadOfLocal()}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Начать новую работу
                </button>
              </div>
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
            disabled={submitting || resuming}
            onClick={() => void handleStartAttempt()}
            className={`mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-base font-extrabold text-white shadow-md disabled:opacity-50 ${theme.accentBg} ${theme.accentHover}`}
          >
            <Play className="h-5 w-5" />
            <span>{submitting ? 'Запуск...' : 'Начать вариант'}</span>
          </button>
        </div>
      </section>

      {/* Author / Admin Group Analytics */}
      {classAnalytics && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <BarChart3 className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <span>Аналитика группы</span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <div className="text-lg font-black text-slate-900">{classAnalytics.completed_count}</div>
              <div className="text-[11px] font-semibold text-slate-500">Завершили</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <div className="text-lg font-black text-slate-900">
                {Number(classAnalytics.avg_primary_pct.toFixed(1)).toLocaleString('ru-RU')}%
              </div>
              <div className="text-[11px] font-semibold text-slate-500">Средний первичный</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <div className="text-lg font-black text-blue-700">
                {classAnalytics.avg_test_score !== null
                  ? Number(classAnalytics.avg_test_score.toFixed(1)).toLocaleString('ru-RU')
                  : '—'}
              </div>
              <div className="text-[11px] font-semibold text-slate-500">Средний тестовый</div>
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-2 text-xs font-bold text-slate-700">
              Самые сложные задания варианта (до 5)
            </div>
            {classAnalytics.hardest_tasks.length === 0 ? (
              <p className="text-xs text-slate-500">Пока нет завершённых попыток участников — статистика появится после первых проверок.</p>
            ) : (
              <ul className="space-y-2.5">
                {classAnalytics.hardest_tasks.map((task) => (
                  <li key={task.task_id} className="text-xs">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">
                        Задание {task.order_index} · КИМ №{task.kim_number} (Ч.{task.part})
                        <span className="ml-2 font-normal text-slate-500">
                          На полный балл решили {Number(task.max_score_rate_pct.toFixed(1)).toLocaleString('ru-RU')}%
                        </span>
                      </span>
                      <span className="font-extrabold text-slate-900">
                        {Number(task.avg_score_pct.toFixed(1)).toLocaleString('ru-RU')}% балла
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-rose-500"
                        style={{ width: `${Math.min(100, Math.max(0, task.avg_score_pct))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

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
                    <th className="py-2 pr-3">Протокол</th>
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
                        {sub.status === 'completed' ? (
                          `${sub.primary_score} / ${sub.max_primary_score}`
                        ) : (
                          <span className="text-xs font-normal text-slate-400">ещё решает</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-extrabold text-blue-700">
                        {sub.test_score_100 !== null ? `${sub.test_score_100} / 100` : '—'}
                      </td>
                      <td className="py-2.5 pr-3">
                        {canReviewSubmission(sub) ? (
                          <Link
                            to={`/v/${variant.share_code}?attempt=${sub.attempt_id}`}
                            className="inline-block rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-bold text-blue-700 hover:bg-slate-100"
                          >
                            Разбор
                          </Link>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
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
