import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { useVariantCart } from '../context/VariantCartContext';
import type { TaskBankItem, TaskCheckResponse } from '../types/api';
import {
  DIFFICULTY_BADGE_CLASSES,
  DIFFICULTY_LABELS,
  getSubjectTheme,
  pluralizePoints,
} from '../utils/egeLabels';
import { getAnswerPlaceholder } from '../utils/subjectMeta';
import { MathContent } from './MathContent';
import { TaskAttachmentsBar } from './TaskAttachmentsBar';

export interface TaskCardProps {
  task: TaskBankItem;
  onSolvedUpdate?: (taskId: number, isCorrect: boolean) => void;
}

export function TaskCard({ task, onSolvedUpdate }: TaskCardProps) {
  const { hasTask, toggleTask } = useVariantCart();
  const inCart = hasTask(task.id, task.subject_slug);
  const theme = getSubjectTheme(task.subject_slug);

  const [answer, setAnswer] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<TaskCheckResponse | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [showSolution, setShowSolution] = useState(false);
  const isLongText = task.condition_text.length > 650;
  const [textExpanded, setTextExpanded] = useState(!isLongText);

  const handleCheck = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim() || checking) {
      return;
    }
    setChecking(true);
    setCheckError(null);
    try {
      const res = await api.checkTask(task.id, answer);
      setCheckResult(res);
      onSolvedUpdate?.(task.id, res.is_correct);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Не удалось проверить ответ');
    } finally {
      setChecking(false);
    }
  };

  const effectiveSolveStatus = checkResult
    ? checkResult.is_correct
      ? 'solved'
      : 'wrong'
    : task.user_solve_status;

  return (
    <article
      data-subject={task.subject_slug}
      className="task-card rounded-bento border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento transition-shadow hover:shadow-float sm:p-6"
    >
      {/* Header metadata */}
      <div className="mb-4 flex flex-col gap-2.5 border-b border-outline-variant/40 pb-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 font-display text-xs font-extrabold ${theme.badge}`}
          >
            Задание №{task.kim_number}
          </span>
          <span className="inline-flex shrink-0 items-center rounded-full bg-surface-container px-2.5 py-1 text-xs font-medium text-ink-secondary">
            Часть {task.part} • {pluralizePoints(task.max_primary_score)}
          </span>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${DIFFICULTY_BADGE_CLASSES[task.difficulty]}`}
          >
            {DIFFICULTY_LABELS[task.difficulty]}
          </span>
          {task.topic && (
            <span
              className="max-w-full break-words rounded-full bg-surface-low px-3 py-1 text-xs text-ink-secondary"
              title={`Контролируемый элемент содержания (кодификатор ФИПИ): ${task.topic.kes_code} — ${task.topic.title}`}
            >
              <span className="font-mono font-semibold">КЭС {task.topic.kes_code}</span> — {task.topic.title}
            </span>
          )}
          {effectiveSolveStatus === 'solved' && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Решено
            </span>
          )}
          {effectiveSolveStatus === 'wrong' && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500/12 px-2.5 py-0.5 text-xs font-semibold text-rose-800 dark:text-rose-200">
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Была ошибка
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2">
          <span
            className="font-mono text-xs text-ink-muted"
            title="Официальный идентификатор ФИПИ"
          >
            {task.fipi_id}
          </span>
          <button
            type="button"
            onClick={() => toggleTask(task)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
              inCart
                ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-200'
                : 'border border-outline-variant bg-surface-low text-ink-primary hover:border-brand hover:bg-brand-container/60 hover:text-brand-on-container'
            }`}
          >
            {inCart ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>В варианте</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>В вариант</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Condition */}
      <div className={!textExpanded ? 'relative max-h-48 overflow-hidden' : undefined}>
        <MathContent content={task.condition_text} images={task.images} className="mb-4 text-[15px]" />
        {!textExpanded && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface-lowest to-transparent" />
        )}
      </div>
      {isLongText && (
        <button
          type="button"
          onClick={() => setTextExpanded((prev) => !prev)}
          className="mb-4 inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
        >
          <span>{textExpanded ? 'Свернуть текст' : 'Развернуть полный текст'}</span>
          {textExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      )}

      <TaskAttachmentsBar attachments={task.attachments} />

      {/* Inline Part 1 check + Solution Spoiler toggle */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-2">
        {task.part === 1 ? (
          <form onSubmit={(e) => void handleCheck(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder={getAnswerPlaceholder(task.answer_type)}
              aria-label={`Ответ к задаче ${task.fipi_id}`}
              className="w-56 rounded-full border border-outline-variant bg-surface-low px-4 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            {task.answer_unit && (
              <span
                data-testid="answer-unit"
                className="inline-flex min-h-[44px] items-center rounded-full border border-outline-variant/70 bg-surface-container px-3.5 py-1.5 text-sm font-semibold text-ink-secondary"
                title="Единица измерения ответа"
              >
                {task.answer_unit}
              </span>
            )}
            <button
              type="submit"
              disabled={checking || !answer.trim()}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full px-5 py-2 text-sm font-bold shadow-sm transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ background: 'var(--subject-color)', color: 'var(--subject-on-color)' }}
            >
              {checking ? 'Проверка...' : 'Проверить'}
            </button>
          </form>
        ) : (
          <div className="text-xs font-medium text-ink-muted">
            Задание с развёрнутым ответом — сверьте решение с критериями ФИПИ
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowSolution((prev) => !prev)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-outline-variant bg-surface-low px-4 py-2 text-xs font-bold text-ink-secondary transition-colors hover:bg-surface-high hover:text-ink-primary"
        >
          <span>{showSolution ? 'Скрыть ответ и решение' : 'Показать ответ и решение'}</span>
          {showSolution ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Instant Answer Check Feedback */}
      {checkError && (
        <div
          className="mt-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
          role="alert"
        >
          {checkError}
        </div>
      )}

      {checkResult && (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm ${
            checkResult.match_status === 'correct'
              ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-900 dark:text-emerald-200'
              : checkResult.match_status === 'partial'
                ? 'border-amber-500/30 bg-amber-500/12 text-amber-900 dark:text-amber-200'
                : 'border-rose-500/30 bg-rose-500/12 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            {checkResult.match_status === 'correct' && (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                <span>
                  Верно ({checkResult.awarded_primary_score} из {checkResult.max_primary_score})
                </span>
              </>
            )}
            {checkResult.match_status === 'partial' && (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300" aria-hidden="true" />
                <span>
                  Частично верно ({checkResult.awarded_primary_score} из {checkResult.max_primary_score})
                </span>
              </>
            )}
            {checkResult.match_status !== 'correct' && checkResult.match_status !== 'partial' && (
              <>
                <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-300" aria-hidden="true" />
                <span>Неверно (0 из {checkResult.max_primary_score})</span>
              </>
            )}
          </div>
          {checkResult.correct_answer && checkResult.match_status !== 'correct' && (
            <div className="text-xs">
              Эталонный ответ: <strong className="font-mono">{checkResult.correct_answer}</strong>
            </div>
          )}
        </div>
      )}

      {/* Spoiler: Official Answer, Step-by-Step Solution & Part 2 Criteria */}
      {showSolution && (
        <div className="mt-4 space-y-3 rounded-2xl border border-outline-variant/50 bg-surface-low p-4">
          {(checkResult?.correct_answer ?? task.short_answer) && (
            <div className="text-sm font-semibold text-ink-primary">
              Ответ:{' '}
              <span className="rounded-lg bg-surface-lowest px-2.5 py-0.5 font-mono font-bold text-brand shadow-sm">
                {checkResult?.correct_answer ?? task.short_answer}
              </span>
              {task.answer_unit && (
                <span className="ml-1.5 text-sm font-semibold text-ink-secondary">
                  {task.answer_unit}
                </span>
              )}
            </div>
          )}

          {(checkResult?.solution_text ?? task.solution_text) ? (
            <div>
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-muted">Решение</div>
              <MathContent
                content={(checkResult?.solution_text ?? task.solution_text) || ''}
                className="text-sm"
              />
            </div>
          ) : (
            <div className="text-xs text-ink-muted">Подробное решение пока не добавлено.</div>
          )}

          {task.grading_criteria && task.grading_criteria.length > 0 && (
            <div className="pt-2">
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                Критерии оценивания ФИПИ
              </div>
              <div className="overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-lowest">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-container text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2">Содержание критерия</th>
                      <th className="w-20 px-3 py-2 text-center">Баллы</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/40">
                    {task.grading_criteria.map((c, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <MathContent content={c.description} />
                        </td>
                        <td className="px-3 py-2 text-center font-display font-bold text-ink-primary">
                          {c.score}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
