import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Minus,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { MathContent } from '../components/MathContent';
import { useSubjects } from '../context/SubjectsContext';
import { useVariantCart } from '../context/VariantCartContext';
import type { CreateVariantResponse, SubjectSlug, SubjectSpec, TaskBankItem } from '../types/api';
import {
  DIFFICULTY_BADGE_CLASSES,
  DIFFICULTY_LABELS,
  getSubjectTheme,
  pluralizePoints,
  pluralizeTasks,
} from '../utils/egeLabels';

function checkMatchesFullKim(tasks: TaskBankItem[], spec: SubjectSpec): boolean {
  if (tasks.length !== spec.kim_structure.length || spec.kim_structure.length === 0) {
    return false;
  }
  const counts = new Map<number, number>();
  for (const t of tasks) {
    counts.set(t.kim_number, (counts.get(t.kim_number) ?? 0) + 1);
  }
  return spec.kim_structure.every((slot) => counts.get(slot.kim_number) === 1);
}

export function BuilderPage() {
  const [searchParams] = useSearchParams();
  const { subjects, getSubjectSpec } = useSubjects();
  const {
    activeSubject,
    setActiveSubject,
    getTasks,
    setSubjectTasks,
    replaceTask,
    removeTask,
    moveTask,
    clearSubjectCart,
  } = useVariantCart();

  const paramSubject = searchParams.get('subject');
  const initialSubject: SubjectSlug =
    paramSubject === 'physics' || paramSubject === 'math_prof' ? paramSubject : activeSubject;

  const [subject, setSubject] = useState<SubjectSlug>(initialSubject);
  const subjectSpec = getSubjectSpec(subject);
  const theme = getSubjectTheme(subject);
  const previewTasks = getTasks(subject);

  const [countsByKim, setCountsByKim] = useState<Record<number, number>>({});
  const [preferUnsolved, setPreferUnsolved] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [swappingId, setSwappingId] = useState<number | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);

  const [variantTitle, setVariantTitle] = useState<string>('Тренировочный вариант ЕГЭ-2026');
  const isAutoFullKim = useMemo(
    () => checkMatchesFullKim(previewTasks, subjectSpec),
    [previewTasks, subjectSpec],
  );
  const [isFullKim, setIsFullKim] = useState<boolean>(isAutoFullKim);
  const [timerMode, setTimerMode] = useState<'standard' | 'custom' | 'none'>('standard');
  const [customMinutes, setCustomMinutes] = useState<number>(60);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [publishedVariant, setPublishedVariant] = useState<CreateVariantResponse | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Sync auto full-KIM detection whenever previewTasks changes
  useEffect(() => {
    setIsFullKim(isAutoFullKim);
  }, [isAutoFullKim]);

  // Initialize countsByKim from URL ?kim=8,13 or existing cart tasks
  useEffect(() => {
    setActiveSubject(subject);
    const kimQuery = searchParams.get('kim');
    if (kimQuery) {
      const next: Record<number, number> = {};
      for (const part of kimQuery.split(',')) {
        const num = Number(part);
        if (Number.isInteger(num) && num > 0) {
          next[num] = 1;
        }
      }
      if (Object.keys(next).length > 0) {
        setCountsByKim(next);
        return;
      }
    }

    if (previewTasks.length > 0) {
      const fromCart: Record<number, number> = {};
      for (const t of previewTasks) {
        fromCart[t.kim_number] = (fromCart[t.kim_number] ?? 0) + 1;
      }
      setCountsByKim(fromCart);
    } else {
      const full: Record<number, number> = {};
      for (const slot of subjectSpec.kim_structure) {
        full[slot.kim_number] = 1;
      }
      setCountsByKim(full);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, subjectSpec.kim_structure.length]);

  const activePreset = useMemo<'full' | 'part1' | 'part2' | 'clear' | null>(() => {
    const slots = subjectSpec.kim_structure;
    if (slots.length === 0) return null;
    if (slots.every((s) => (countsByKim[s.kim_number] ?? 0) === 1)) return 'full';
    if (slots.every((s) => (countsByKim[s.kim_number] ?? 0) === (s.part === 1 ? 1 : 0))) return 'part1';
    if (slots.every((s) => (countsByKim[s.kim_number] ?? 0) === (s.part === 2 ? 1 : 0))) return 'part2';
    if (slots.every((s) => (countsByKim[s.kim_number] ?? 0) === 0)) return 'clear';
    return null;
  }, [countsByKim, subjectSpec.kim_structure]);

  const applyPreset = (preset: 'full' | 'part1' | 'part2' | 'clear') => {
    const next: Record<number, number> = {};
    for (const slot of subjectSpec.kim_structure) {
      if (preset === 'full') next[slot.kim_number] = 1;
      else if (preset === 'part1') next[slot.kim_number] = slot.part === 1 ? 1 : 0;
      else if (preset === 'part2') next[slot.kim_number] = slot.part === 2 ? 1 : 0;
      else next[slot.kim_number] = 0;
    }
    setCountsByKim(next);
  };

  const adjustKimCount = (kimNumber: number, delta: number) => {
    setCountsByKim((prev) => {
      const current = prev[kimNumber] ?? 0;
      const updated = Math.max(0, Math.min(10, current + delta));
      return { ...prev, [kimNumber]: updated };
    });
  };

  const handleGeneratePreview = async () => {
    setGenerating(true);
    setActionError(null);
    setWarnings([]);

    try {
      // Keep already carted tasks up to requested per-KIM counts, and request only missing delta
      const keptTasks: TaskBankItem[] = [];
      const keptPerKim: Record<number, number> = {};

      for (const existing of previewTasks) {
        const target = countsByKim[existing.kim_number] ?? 0;
        const already = keptPerKim[existing.kim_number] ?? 0;
        if (already < target) {
          keptTasks.push(existing);
          keptPerKim[existing.kim_number] = already + 1;
        }
      }

      const deltaCounts: Record<string, number> = {};
      let totalNeeded = 0;
      for (const slot of subjectSpec.kim_structure) {
        const target = countsByKim[slot.kim_number] ?? 0;
        const have = keptPerKim[slot.kim_number] ?? 0;
        const need = Math.max(0, target - have);
        if (need > 0) {
          deltaCounts[String(slot.kim_number)] = need;
          totalNeeded += need;
        }
      }

      const isExactFullRequest =
        keptTasks.length === 0 &&
        subjectSpec.kim_structure.every((slot) => (countsByKim[slot.kim_number] ?? 0) === 1);

      if (totalNeeded === 0) {
        setSubjectTasks(
          [...keptTasks].sort((a, b) => a.kim_number - b.kim_number),
          subject,
        );
        return;
      }

      const response = await api.generatePreview({
        subject_slug: subject,
        full_kim: isExactFullRequest ? true : false,
        counts_by_kim: isExactFullRequest ? undefined : deltaCounts,
        prefer_unsolved: preferUnsolved,
        exclude_task_ids: keptTasks.map((t) => t.id),
      });

      const merged = [...keptTasks, ...response.tasks].sort((a, b) => a.kim_number - b.kim_number);
      setSubjectTasks(merged, subject);
      setWarnings(response.warnings ?? []);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось подобрать задачи');
    } finally {
      setGenerating(false);
    }
  };

  const handleSwapTask = async (task: TaskBankItem) => {
    setSwappingId(task.id);
    setActionError(null);
    try {
      const replacement = await api.swapTask({
        subject_slug: subject,
        kim_number: task.kim_number,
        exclude_task_ids: previewTasks.map((t) => t.id),
        prefer_unsolved: preferUnsolved,
      });
      replaceTask(task.id, replacement, subject);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? `№${task.kim_number}: ${err.message}`
          : `Нет других доступных задач для №${task.kim_number}`,
      );
    } finally {
      setSwappingId(null);
    }
  };

  const resolvedTimeLimitMin =
    timerMode === 'none'
      ? null
      : timerMode === 'standard'
        ? subjectSpec.default_duration_min || 235
        : Math.max(5, customMinutes);

  const handleCreateVariant = async () => {
    if (previewTasks.length === 0 || publishing) return;
    setPublishing(true);
    setActionError(null);
    try {
      const created = await api.createVariant({
        subject_slug: subject,
        title: variantTitle.trim() || `Вариант ${subjectSpec.title}`,
        task_ids: previewTasks.map((t) => t.id),
        is_full_kim: isFullKim,
        time_limit_min: resolvedTimeLimitMin,
      });
      setPublishedVariant(created);
      setCopiedLink(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось создать вариант');
    } finally {
      setPublishing(false);
    }
  };

  const totalRequestedCount = Object.values(countsByKim).reduce((acc, n) => acc + n, 0);
  const totalMaxScore = previewTasks.reduce((acc, t) => acc + (t.max_primary_score || 1), 0);

  const sharePath = publishedVariant ? `/v/${publishedVariant.share_code}` : '';
  const fullShareUrl =
    publishedVariant && typeof window !== 'undefined'
      ? `${window.location.origin}/v/${publishedVariant.share_code}`
      : sharePath;

  const handleCopyShareLink = async () => {
    if (!fullShareUrl) return;
    try {
      await navigator.clipboard?.writeText(fullShareUrl);
      setCopiedLink(true);
    } catch {
      setCopiedLink(true);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
      {/* Header & Subject Selector */}
      <div className="page-intro">
        <div>
          <h1 className="page-heading text-slate-900">Конструктор варианта</h1>
          <p className="page-description">
            Соберите полный экзаменационный КИМ ЕГЭ-2026 или тематическую подборку с QR-ссылкой для класса
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {subjects.map((subj) => {
            const isSelected = subj.slug === subject;
            const subjTheme = getSubjectTheme(subj.slug);
            return (
              <button
                key={subj.slug}
                type="button"
                onClick={() => setSubject(subj.slug)}
                className={`rounded-xl border px-4 py-2 text-sm font-bold transition-all ${
                  isSelected
                    ? `${subjTheme.accentBg} border-transparent text-white shadow`
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {subj.title}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Structure generator & Publish settings */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-slate-900">1. Структура подборки по номерам КИМ</h2>

            {/* 1-click presets */}
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={activePreset === 'full'}
                onClick={() => applyPreset('full')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-[0.98] ${
                  activePreset === 'full'
                    ? `${theme.chipActive} ring-2 ring-offset-1 ${subject === 'physics' ? 'ring-emerald-200' : 'ring-blue-200'}`
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Полный вариант ЕГЭ-2026
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'part1'}
                onClick={() => applyPreset('part1')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-[0.98] ${
                  activePreset === 'part1'
                    ? `${theme.chipActive} ring-2 ring-offset-1 ${subject === 'physics' ? 'ring-emerald-200' : 'ring-blue-200'}`
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Только 1-я часть
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'part2'}
                onClick={() => applyPreset('part2')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-[0.98] ${
                  activePreset === 'part2'
                    ? `${theme.chipActive} ring-2 ring-offset-1 ${subject === 'physics' ? 'ring-emerald-200' : 'ring-blue-200'}`
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Только 2-я часть
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'clear'}
                onClick={() => applyPreset('clear')}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all active:scale-[0.98] ${
                  activePreset === 'clear'
                    ? 'border-slate-800 bg-slate-800 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'
                }`}
              >
                Обнулить
              </button>
            </div>

            {/* Per-KIM [- N +] counters */}
            <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {subjectSpec.kim_structure.map((slot) => {
                const count = countsByKim[slot.kim_number] ?? 0;
                return (
                  <div
                    key={slot.kim_number}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-1.5"
                  >
                    <div className="text-xs">
                      <span className="font-bold text-slate-800">Задание №{slot.kim_number}</span>{' '}
                      <span className="text-slate-500">
                        (Ч.{slot.part}, {pluralizePoints(slot.max_primary_score)})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Уменьшить №${slot.kim_number}`}
                        onClick={() => adjustKimCount(slot.kim_number, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold text-slate-900">{count}</span>
                      <button
                        type="button"
                        aria-label={`Увеличить №${slot.kim_number}`}
                        onClick={() => adjustKimCount(slot.kim_number, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={preferUnsolved}
                onChange={(e) => setPreferUnsolved(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Приоритет нерешённым задачам</span>
            </label>

            <button
              type="button"
              disabled={generating || totalRequestedCount === 0}
              onClick={() => void handleGeneratePreview()}
              className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-sm disabled:opacity-50 ${theme.accentBg} ${theme.accentHover}`}
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {generating ? 'Подбираем задачи...' : `Подобрать задачи (${totalRequestedCount})`}
              </span>
            </button>
          </section>

          {/* Publish Variant Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-slate-900">2. Параметры и публикация варианта</h2>

            <div className="space-y-4">
              <div>
                <label htmlFor="variant-title-input" className="mb-1 block text-xs font-semibold text-slate-600">
                  Название варианта
                </label>
                <input
                  id="variant-title-input"
                  type="text"
                  value={variantTitle}
                  onChange={(e) => setVariantTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="variant-timer-select" className="mb-1 block text-xs font-semibold text-slate-600">
                  Ограничение по времени
                </label>
                <select
                  id="variant-timer-select"
                  value={timerMode}
                  onChange={(e) => setTimerMode(e.target.value as 'standard' | 'custom' | 'none')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="standard">
                    {subjectSpec.default_duration_min || 235} мин (стандарт ЕГЭ)
                  </option>
                  <option value="custom">Своё время (в минутах)</option>
                  <option value="none">Без таймера</option>
                </select>
                {timerMode === 'custom' && (
                  <input
                    type="number"
                    min={5}
                    max={480}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(Number(e.target.value) || 45)}
                    aria-label="Длительность в минутах"
                    className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                )}
              </div>

              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={isFullKim}
                  onChange={(e) => setIsFullKim(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong>Полный вариант КИМ (перевод в 100 баллов)</strong>
                  <span className="mt-0.5 block text-slate-500">
                    {isAutoFullKim
                      ? 'Структура полностью соответствует официальному КИМ ЕГЭ-2026.'
                      : 'Доступно при наличии ровно 1 задачи каждого номера КИМ.'}
                  </span>
                </span>
              </label>

              <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
                <span>В варианте: {pluralizeTasks(previewTasks.length)}</span>
                <span>Максимум: {pluralizePoints(totalMaxScore)}</span>
              </div>

              <button
                type="button"
                disabled={previewTasks.length === 0 || publishing}
                onClick={() => void handleCreateVariant()}
                className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white shadow hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {publishing ? 'Создание варианта...' : 'Создать вариант'}
              </button>
            </div>
          </section>
        </div>

        {/* Right column: Selected Tasks Preview List */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Предпросмотр заданий варианта ({previewTasks.length})
              </h2>
              <p className="text-xs text-slate-500">
                Вы можете поменять порядок, удалить карточку или заменить задачу на другой прототип того же номера
              </p>
            </div>
            {previewTasks.length > 0 && (
              <button
                type="button"
                onClick={() => clearSubjectCart(subject)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Очистить список</span>
              </button>
            )}
          </div>

          {actionError && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {actionError}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              {warnings.map((w, idx) => (
                <div key={idx}>• {w}</div>
              ))}
            </div>
          )}

          {previewTasks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <div className="text-base font-bold text-slate-800">Список задач пока пуст</div>
              <p className="mt-1 text-sm text-slate-500">
                Выберите пресет слева и нажмите «Подобрать задачи», либо добавьте карточки из{' '}
                <Link to="/bank" className="font-semibold text-blue-600 underline">
                  Банка заданий
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {previewTasks.map((task, idx) => (
                <article
                  key={task.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                        {idx + 1}
                      </span>
                      <span className={`rounded-lg px-2.5 py-1 text-xs font-bold ${theme.badge}`}>
                        КИМ №{task.kim_number}
                      </span>
                      <span
                        className={`rounded-lg border px-2 py-0.5 text-xs font-medium ${DIFFICULTY_BADGE_CLASSES[task.difficulty]}`}
                      >
                        {DIFFICULTY_LABELS[task.difficulty]}
                      </span>
                      <span className="font-mono text-xs text-slate-400">{task.fipi_id}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={swappingId === task.id}
                        onClick={() => void handleSwapTask(task)}
                        className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${swappingId === task.id ? 'animate-spin' : ''}`}
                        />
                        <span>Заменить</span>
                      </button>

                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label="Переместить выше"
                        onClick={() => moveTask(idx, 'up', subject)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === previewTasks.length - 1}
                        aria-label="Переместить ниже"
                        onClick={() => moveTask(idx, 'down', subject)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        aria-label="Удалить из варианта"
                        onClick={() => removeTask(task.id, subject)}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <MathContent content={task.condition_text} images={task.images} className="text-sm" />
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Classroom QR Share Modal */}
      {publishedVariant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-variant-modal-title"
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 id="share-variant-modal-title" className="text-lg font-extrabold text-slate-900">
                  Вариант готов к проведению!
                </h3>
                <p className="text-xs text-slate-500">{publishedVariant.title}</p>
              </div>
              <button
                type="button"
                aria-label="Закрыть окно"
                onClick={() => setPublishedVariant(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div className="rounded-2xl bg-white p-3 shadow-sm">
                <QRCodeSVG value={fullShareUrl} size={176} level="M" />
              </div>
              <div className="mt-3 text-center text-xs text-slate-500">
                Отсканируйте QR-код с экрана или проектора
              </div>
              <div className="mt-2 rounded-lg bg-white px-3 py-1.5 font-mono text-sm font-bold text-blue-700 shadow-sm">
                {sharePath}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                <span>{copiedLink ? 'Ссылка скопирована' : 'Скопировать ссылку'}</span>
              </button>

              <Link
                to={sharePath}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-blue-700"
              >
                <span>Начать решение</span>
                <ExternalLink className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
