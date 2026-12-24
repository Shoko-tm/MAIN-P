import { useState } from 'react';
import type { FormEvent } from 'react';
import { Check, CheckCircle2, ChevronDown, ChevronUp, Plus, XCircle, AlertTriangle } from 'lucide-react';
import { api } from '../api/client';
import { useVariantCart } from '../context/VariantCartContext';
import type { TaskBankItem, TaskCheckResponse } from '../types/api';
import {
  DIFFICULTY_BADGE_CLASSES,
  DIFFICULTY_LABELS,
  getSubjectTheme,
  pluralizePoints,
} from '../utils/egeLabels';
import { MathContent } from './MathContent';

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
    <article className="task-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      {/* Header metadata */}
      <div className="mb-4 flex flex-col gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-xs font-bold ${theme.badge}`}>
            Задание №{task.kim_number}
          </span>
          <span className="inline-flex shrink-0 items-center rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            Часть {task.part} • {pluralizePoints(task.max_primary_score)}
          </span>
          <span
            className={`inline-flex shrink-0 items-center rounded-lg border px-2.5 py-0.5 text-xs font-medium ${DIFFICULTY_BADGE_CLASSES[task.difficulty]}`}
          >
            {DIFFICULTY_LABELS[task.difficulty]}
          </span>
          {task.topic && (
            <span
              className="inline-flex max-w-full items-center truncate rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-600 sm:max-w-md"
              title={`Контролируемый элемент содержания (кодификатор ФИПИ): ${task.topic.kes_code} — ${task.topic.title}`}
            >
              КЭС {task.topic.kes_code} — {task.topic.title}
            </span>
          )}
          {effectiveSolveStatus === 'solved' && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" /> Решено
            </span>
          )}
          {effectiveSolveStatus === 'wrong' && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
              <XCircle className="h-3.5 w-3.5" /> Была ошибка
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2">
          <span className="font-mono text-xs text-slate-400" title="Официальный идентификатор ФИПИ">
            {task.fipi_id}
          </span>
          <button
            type="button"
            onClick={() => toggleTask(task)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              inCart
                ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
            }`}
          >
            {inCart ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>В варианте</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                <span>В вариант</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Condition */}
      <MathContent content={task.condition_text} images={task.images} className="mb-4 text-[15px]" />

      {/* Inline Part 1 check + Solution Spoiler toggle */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-2">
        {task.part === 1 ? (
          <form onSubmit={(e) => void handleCheck(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Введите ответ..."
              aria-label={`Ответ к задаче ${task.fipi_id}`}
              className="w-48 rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
            />
            {task.answer_unit && (
              <span
                data-testid="answer-unit"
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-sm font-semibold text-slate-700"
                title="Единица измерения ответа"
              >
                {task.answer_unit}
              </span>
            )}
            <button
              type="submit"
              disabled={checking || !answer.trim()}
              className={`rounded-xl px-4 py-1.5 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50 ${theme.accentBg} ${theme.accentHover}`}
            >
              {checking ? 'Проверка...' : 'Проверить'}
            </button>
          </form>
        ) : (
          <div className="text-xs text-slate-500">
            Задание с развёрнутым ответом — сверьте решение с критериями ФИПИ
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowSolution((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        >
          <span>{showSolution ? 'Скрыть ответ и решение' : 'Показать ответ и решение'}</span>
          {showSolution ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Instant Answer Check Feedback */}
      {checkError && (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
          {checkError}
        </div>
      )}

      {checkResult && (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
            checkResult.match_status === 'correct'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : checkResult.match_status === 'partial'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {checkResult.match_status === 'correct' && (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  Верно ({checkResult.awarded_primary_score} из {checkResult.max_primary_score})
                </span>
              </>
            )}
            {checkResult.match_status === 'partial' && (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>
                  Частично верно ({checkResult.awarded_primary_score} из {checkResult.max_primary_score})
                </span>
              </>
            )}
            {checkResult.match_status !== 'correct' && checkResult.match_status !== 'partial' && (
              <>
                <XCircle className="h-4 w-4 text-rose-600" />
                <span>
                  Неверно (0 из {checkResult.max_primary_score})
                </span>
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
        <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-4">
          {(checkResult?.correct_answer ?? task.short_answer) && (
            <div className="text-sm font-medium text-slate-800">
              Ответ:{' '}
              <span className="rounded bg-white px-2 py-0.5 font-mono font-bold text-blue-700 shadow-sm">
                {checkResult?.correct_answer ?? task.short_answer}
              </span>
              {task.answer_unit && (
                <span className="ml-1.5 text-sm font-semibold text-slate-700">
                  {task.answer_unit}
                </span>
              )}
            </div>
          )}

          {(checkResult?.solution_text ?? task.solution_text) ? (
            <div>
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Решение</div>
              <MathContent
                content={(checkResult?.solution_text ?? task.solution_text) || ''}
                className="text-sm"
              />
            </div>
          ) : (
            <div className="text-xs text-slate-500">Подробное решение пока не добавлено.</div>
          )}

          {task.grading_criteria && task.grading_criteria.length > 0 && (
            <div className="pt-2">
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Критерии оценивания ФИПИ
              </div>
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Содержание критерия</th>
                      <th className="w-20 px-3 py-2 text-center">Баллы</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {task.grading_criteria.map((c, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <MathContent content={c.description} />
                        </td>
                        <td className="px-3 py-2 text-center font-bold text-slate-800">{c.score}</td>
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
