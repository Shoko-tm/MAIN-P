import { useEffect, useId, useMemo, useRef, useState } from 'react';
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
import { SubjectSwitcher } from '../components/SubjectSwitcher';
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
import { isGrade5Scale } from '../utils/subjectMeta';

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

  const paramSubject = searchParams.get('subject')?.trim();
  const initialSubject: SubjectSlug = paramSubject || activeSubject || 'math_prof';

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
  const shareDialogRef = useRef<HTMLDialogElement | null>(null);
  const shareTitleId = useId();

  useEffect(() => {
    const el = shareDialogRef.current;
    if (!el) return;
    if (publishedVariant) {
      if (!el.hasAttribute('open')) {
        if (typeof el.showModal === 'function') {
          el.showModal();
        } else {
          el.setAttribute('open', '');
        }
      }
    } else if (el.hasAttribute('open')) {
      if (typeof el.close === 'function') {
        el.close();
      } else {
        el.removeAttribute('open');
      }
    }
  }, [publishedVariant]);

  useEffect(() => {
    setIsFullKim(isAutoFullKim);
  }, [isAutoFullKim]);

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
        if (kimQuery === '1,2,3,4,5') setTimerMode('none');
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

  const slots = subjectSpec.kim_structure;
  const part1Slots = slots.filter((slot) => slot.part === 1);
  const part2Slots = slots.filter((slot) => slot.part === 2);
  const presets = [
    { title: 'Полный вариант ЕГЭ-2026', items: slots },
    { title: 'Быстрая тренировка', items: part1Slots.slice(0, 5) },
    ...(part2Slots.length > 0
      ? [
          { title: 'Только 1-я часть', items: part1Slots },
          { title: 'Только 2-я часть', items: part2Slots },
        ]
      : []),
  ];
  const planned = slots.filter((slot) => countsByKim[slot.kim_number] > 0);
  const plannedScore = planned.reduce(
    (sum, slot) => sum + countsByKim[slot.kim_number] * slot.max_primary_score,
    0,
  );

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
        full_kim: isExactFullRequest,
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
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-5 sm:px-6" data-subject={subject}>
      <div className="page-intro">
        <div>
          <h1 className="page-heading">Конструктор варианта</h1>
          <p className="page-description">
            Соберите полный экзаменационный КИМ ЕГЭ-2026 или тематическую подборку с QR-ссылкой для класса
          </p>
        </div>

        <SubjectSwitcher subjects={subjects} value={subject} onChange={setSubject} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left column: Structure generator & Publish settings */}
        <div className="space-y-5 lg:col-span-5">
          <section className="rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
            <h2 className="mb-4 font-display text-lg font-extrabold text-ink-primary">Формат работы</h2>
            <div className="preset-grid" data-subject={subject}>
              {presets.map(({ title, items }) => (
                <button
                  type="button"
                  key={title}
                  aria-pressed={
                    items.length === totalRequestedCount &&
                    items.every((slot) => countsByKim[slot.kim_number] === 1)
                  }
                  onClick={() => {
                    setCountsByKim(Object.fromEntries(items.map((slot) => [slot.kim_number, 1])));
                    if (items.length === 5) setTimerMode('none');
                    if (items.length === slots.length) setTimerMode('standard');
                  }}
                >
                  {title}
                  <span>{pluralizeTasks(items.length)}</span>
                </button>
              ))}
            </div>

            <details className="kim-settings">
              <summary>Настроить номера</summary>
              <button
                type="button"
                className="mb-2 text-xs font-bold text-brand underline"
                onClick={() => setCountsByKim({})}
              >
                Обнулить
              </button>
              <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1 pb-3">
                {subjectSpec.kim_structure.map((slot) => {
                  const count = countsByKim[slot.kim_number] ?? 0;
                  return (
                    <div
                      key={slot.kim_number}
                      className="flex items-center justify-between rounded-2xl border border-outline-variant/40 bg-surface-low px-3 py-1.5"
                    >
                      <div className="text-xs">
                        <span className="font-bold text-ink-primary">Задание №{slot.kim_number}</span>{' '}
                        <span className="text-ink-muted">
                          (Ч.{slot.part}, {pluralizePoints(slot.max_primary_score)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Уменьшить №${slot.kim_number}`}
                          onClick={() => adjustKimCount(slot.kim_number, -1)}
                          className="flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-lowest text-ink-secondary hover:bg-surface-high"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-bold tabular-nums text-ink-primary">
                          {count}
                        </span>
                        <button
                          type="button"
                          aria-label={`Увеличить №${slot.kim_number}`}
                          onClick={() => adjustKimCount(slot.kim_number, 1)}
                          className="flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-lowest text-ink-secondary hover:bg-surface-high"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>

            <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm text-ink-secondary">
              <input
                type="checkbox"
                checked={preferUnsolved}
                onChange={(e) => setPreferUnsolved(e.target.checked)}
                className="h-4 w-4 rounded border-outline-variant"
              />
              <span>Приоритет нерешённым задачам</span>
            </label>

            <button
              type="button"
              disabled={generating || totalRequestedCount === 0}
              onClick={() => void handleGeneratePreview()}
              className="mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold shadow-sm transition-transform active:scale-98 disabled:opacity-50"
              style={{ background: 'var(--subject-color)', color: 'var(--subject-on-color)' }}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                {generating ? 'Подбираем задачи...' : `Подобрать задачи (${totalRequestedCount})`}
              </span>
            </button>
          </section>

          {previewTasks.length > 0 && (
            <section className="rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
              <h2 className="mb-3 font-display text-base font-extrabold text-ink-primary">
                Параметры и публикация
              </h2>

              <div className="space-y-4">
                <div>
                  <label htmlFor="variant-title-input" className="mb-1.5 block text-xs font-semibold text-ink-secondary">
                    Название варианта
                  </label>
                  <input
                    id="variant-title-input"
                    type="text"
                    value={variantTitle}
                    onChange={(e) => setVariantTitle(e.target.value)}
                    className="w-full rounded-2xl border border-outline-variant bg-surface-low px-3.5 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="variant-timer-select" className="mb-1.5 block text-xs font-semibold text-ink-secondary">
                    Ограничение по времени
                  </label>
                  <select
                    id="variant-timer-select"
                    value={timerMode}
                    onChange={(e) => setTimerMode(e.target.value as 'standard' | 'custom' | 'none')}
                    className="w-full rounded-2xl border border-outline-variant bg-surface-low px-3.5 py-2.5 text-sm text-ink-primary focus:border-brand focus:outline-none"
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
                      className="mt-2 w-full rounded-2xl border border-outline-variant bg-surface-low px-3.5 py-2.5 text-sm text-ink-primary"
                    />
                  )}
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-outline-variant/50 bg-surface-low p-3.5 text-xs text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={isFullKim}
                    onChange={(e) => setIsFullKim(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-outline-variant"
                  />
                  <span>
                    <strong className="text-ink-primary">
                      {isGrade5Scale(subjectSpec)
                        ? 'Полный вариант КИМ (перевод в оценку 2–5)'
                        : 'Полный вариант КИМ (перевод в 100 баллов)'}
                    </strong>
                    <span className="mt-0.5 block text-ink-muted">
                      {isAutoFullKim
                        ? 'Структура полностью соответствует официальному КИМ ЕГЭ-2026.'
                        : 'Доступно при наличии ровно 1 задачи каждого номера КИМ.'}
                    </span>
                  </span>
                </label>

                <div className="flex items-center justify-between rounded-2xl bg-surface-container px-4 py-3 text-xs font-bold text-ink-primary">
                  <span>В варианте: {pluralizeTasks(previewTasks.length)}</span>
                  <span>Максимум: {pluralizePoints(totalMaxScore)}</span>
                </div>

                <button
                  type="button"
                  disabled={previewTasks.length === 0 || publishing}
                  onClick={() => void handleCreateVariant()}
                  className="ui-button ui-button-primary w-full disabled:opacity-50"
                >
                  {publishing ? 'Создание варианта...' : 'Создать вариант'}
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Right column: Selected Tasks Preview List */}
        <div className="space-y-4 lg:col-span-7">
          {previewTasks.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-bento border border-outline-variant/60 bg-surface-lowest px-5 py-4 shadow-bento">
              <div>
                <h2 className="font-display text-base font-extrabold text-ink-primary">
                  Предпросмотр заданий варианта ({previewTasks.length})
                </h2>
                <p className="text-xs text-ink-muted">
                  Вы можете поменять порядок, удалить карточку или заменить задачу на другой прототип того же номера
                </p>
              </div>
              <button
                type="button"
                onClick={() => clearSubjectCart(subject)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Очистить список</span>
              </button>
            </div>
          )}

          {actionError && (
            <div
              className="rounded-bento border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-200"
              role="alert"
            >
              {actionError}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-bento border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
              {warnings.map((w, idx) => (
                <div key={idx}>• {w}</div>
              ))}
            </div>
          )}

          {previewTasks.length === 0 ? (
            <section aria-label="Состав варианта" className="work-plan" data-subject={subject}>
              <h2>Состав варианта</h2>
              <p aria-live="polite">
                {pluralizeTasks(totalRequestedCount)} · {pluralizePoints(plannedScore)}
              </p>
              {[1, 2].map((part) => {
                const group = planned.filter((slot) => slot.part === part);
                if (!group.length) return null;
                return (
                  <div key={part}>
                    <h3>{part === 1 ? 'Краткий ответ' : 'Развёрнутое решение'}</h3>
                    <ul>
                      {group.map(({ kim_number: kim }) => (
                        <li key={kim}>
                          №{kim}
                          {countsByKim[kim] > 1 && ` × ${countsByKim[kim]}`}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
              <Link to={`/bank?subject=${subject}`}>Выбрать задания вручную в банке →</Link>
            </section>
          ) : (
            <div className="space-y-4">
              {previewTasks.map((task, idx) => (
                <article
                  key={task.id}
                  className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface-inverse font-mono text-xs font-bold text-ink-inverse">
                        {idx + 1}
                      </span>
                      <span className={`rounded-full px-3 py-1 font-display text-xs font-bold ${theme.badge}`}>
                        КИМ №{task.kim_number}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${DIFFICULTY_BADGE_CLASSES[task.difficulty]}`}
                      >
                        {DIFFICULTY_LABELS[task.difficulty]}
                      </span>
                      <span className="font-mono text-xs text-ink-muted">{task.fipi_id}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={swappingId === task.id}
                        onClick={() => void handleSwapTask(task)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-outline-variant bg-brand-container/60 px-3 py-1 text-xs font-bold text-brand-on-container hover:bg-brand-container disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${swappingId === task.id ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>Заменить</span>
                      </button>

                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label="Переместить выше"
                        onClick={() => moveTask(idx, 'up', subject)}
                        className="rounded-full border border-outline-variant bg-surface-low p-2 text-ink-secondary hover:bg-surface-high disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === previewTasks.length - 1}
                        aria-label="Переместить ниже"
                        onClick={() => moveTask(idx, 'down', subject)}
                        className="rounded-full border border-outline-variant bg-surface-low p-2 text-ink-secondary hover:bg-surface-high disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        aria-label="Удалить из варианта"
                        onClick={() => removeTask(task.id, subject)}
                        className="rounded-full border border-rose-500/30 bg-rose-500/10 p-2 text-rose-700 hover:bg-rose-500/20 dark:text-rose-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

      {/* Classroom QR Share Native Dialog */}
      <dialog
        ref={shareDialogRef}
        className="m3-dialog"
        aria-labelledby={shareTitleId}
        onClose={() => setPublishedVariant(null)}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        {publishedVariant && (
          <div className="p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h1 id={shareTitleId} className="font-display text-lg font-extrabold text-ink-primary">
                  Вариант готов к проведению!
                </h1>
                <p className="text-xs text-ink-muted">{publishedVariant.title}</p>
              </div>
              <button
                type="button"
                aria-label="Закрыть окно"
                onClick={() => setPublishedVariant(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-low text-ink-secondary hover:bg-surface-high"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col items-center rounded-bento border border-outline-variant/60 bg-surface-low p-5">
              {/* Explicit white card backing so QR remains scannable in Dark mode */}
              <div className="rounded-2xl bg-white p-3 shadow-sm">
                <QRCodeSVG value={fullShareUrl} size={176} level="M" />
              </div>
              <div className="mt-3 text-center text-xs text-ink-muted">
                Отсканируйте QR-код с экрана или проектора
              </div>
              <div className="mt-2 rounded-full bg-surface-lowest px-4 py-1.5 font-mono text-sm font-bold text-brand shadow-sm">
                {sharePath}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                className="ui-button ui-button-secondary flex-1"
              >
                {copiedLink ? (
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{copiedLink ? 'Ссылка скопирована' : 'Скопировать ссылку'}</span>
              </button>

              <Link to={sharePath} className="ui-button ui-button-primary flex-1">
                <span>Начать решение</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
