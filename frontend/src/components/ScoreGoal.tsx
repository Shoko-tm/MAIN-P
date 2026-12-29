import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Pencil, Target, X } from 'lucide-react';
import type { ScaleType } from '../types/api';
import { pluralizePoints } from '../utils/egeLabels';

function readGoal(key: string, minVal: number, maxVal: number) {
  try {
    const score = Number(localStorage.getItem(key));
    if (Number.isInteger(score) && score >= minVal && score <= maxVal) return score;
  } catch {
    return null;
  }
  return null;
}

interface Props {
  storageKey: string;
  score: number | null;
  home: boolean;
  scaleType?: ScaleType;
}

export function ScoreGoal({ storageKey, score, home, scaleType = 'test_100' }: Props) {
  const isGrade5 = scaleType === 'grade_5';
  const minVal = isGrade5 ? 3 : 1;
  const maxVal = isGrade5 ? 5 : 100;

  const [goal, setGoal] = useState(() => readGoal(storageKey, minVal, maxVal));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const inputId = home ? 'goal-dialog-input' : 'goal';

  const useInlineForm = !home && !goal && !dialogOpen;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (dialogOpen) {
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
  }, [dialogOpen]);

  // Light-dismiss fallback for browsers without native dialog closedby="any"
  useEffect(() => {
    const el = dialogRef.current;
    if (!el || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const outside = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e) && el.hasAttribute('open')) {
        setDialogOpen(false);
      }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, []);

  const scorePct = score === null ? 0 : Math.min(100, Math.max(0, (score / maxVal) * 100));
  const goalPct = goal === null ? 0 : Math.min(100, Math.max(0, (goal / maxVal) * 100));

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = Number(new FormData(event.currentTarget).get('goal'));
    if (!Number.isInteger(raw) || raw < minVal || raw > maxVal) return;
    try {
      localStorage.setItem(storageKey, String(raw));
      setGoal(raw);
      setDialogOpen(false);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  const labelText = isGrade5 ? 'Целевая оценка (3–5)' : 'Цель в баллах';

  return (
    <section className="score-goal">
      <div className="score-goal-head">
        <span className="score-goal-icon" aria-hidden="true">
          <Target size={20} />
        </span>
        <h2>{isGrade5 ? 'Целевая оценка ЕГЭ' : 'Цель на ЕГЭ'}</h2>
      </div>

      <div className="score-values">
        <strong>{score ?? goal ?? '—'}</strong>
        <span>
          {score === null && goal
            ? isGrade5
              ? 'целевая оценка'
              : 'целевой балл'
            : goal
              ? `/ ${goal} · цель`
              : isGrade5
                ? 'из 5'
                : 'из 100'}
        </span>
      </div>

      <div className="score-track" aria-hidden="true">
        <span style={{ width: `${scorePct}%` }} />
        {goal !== null && <i style={{ left: `${goalPct}%` }} />}
      </div>

      <p>
        {score === null
          ? isGrade5
            ? 'Здесь появится оценка за полный пробник (2–5).'
            : 'Здесь появится балл за полный пробник.'
          : 'Последний полный пробник'}
      </p>

      {goal !== null && score !== null && (
        <div className="score-delta-pill">
          {score >= goal
            ? 'Цель достигнута'
            : isGrade5
              ? `До оценки «${goal}» — ${goal - score}`
              : `До цели — ${pluralizePoints(goal - score)}`}
        </div>
      )}

      {useInlineForm ? (
        <form onSubmit={handleSave} className="score-inline-form">
          <label htmlFor="goal">{labelText}</label>
          <div className="score-form-row">
            <input
              id="goal"
              name="goal"
              type="number"
              min={minVal}
              max={maxVal}
              required
              defaultValue={goal ?? ''}
              placeholder={isGrade5 ? '3–5' : '1–100'}
            />
            <button type="submit" className="ui-button ui-button-primary">
              Сохранить цель
            </button>
          </div>
          <small>
            {failed
              ? 'Не удалось сохранить цель. Проверьте доступ к хранилищу.'
              : 'Сохраняется в этом браузере для выбранного предмета.'}
          </small>
        </form>
      ) : (
        <button
          type="button"
          className="score-goal-cta"
          onClick={() => setDialogOpen(true)}
        >
          <Pencil size={15} aria-hidden="true" />
          <span>{goal ? 'Изменить цель' : 'Поставить цель'}</span>
        </button>
      )}

      <dialog
        ref={dialogRef}
        className="m3-dialog"
        aria-labelledby={titleId}
        onClose={() => setDialogOpen(false)}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        {dialogOpen && (
          <div className="p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h1 id={titleId} className="font-display text-xl font-extrabold text-ink-primary">
                  {isGrade5 ? 'Целевая оценка на ЕГЭ' : 'Цель на ЕГЭ'}
                </h1>
                <p className="mt-1 text-xs text-ink-muted">
                  {isGrade5
                    ? 'Укажите желаемую оценку по 5-балльной шкале.'
                    : 'Укажите целевой тестовый балл от 1 до 100.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDialogOpen(false)}
                aria-label="Закрыть окно"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface-low text-ink-secondary hover:bg-surface-high"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label htmlFor={inputId} className="mb-1.5 block text-xs font-bold text-ink-secondary">
                  {labelText}
                </label>
                <input
                  id={inputId}
                  name="goal"
                  type="number"
                  min={minVal}
                  max={maxVal}
                  required
                  autoFocus
                  key={`${storageKey}-open`}
                  defaultValue={goal ?? ''}
                  placeholder={isGrade5 ? '3–5' : '1–100'}
                  className="w-full rounded-2xl border border-outline-variant bg-surface-low px-4 py-3 font-display text-2xl font-extrabold tabular-nums text-ink-primary focus:border-brand focus:outline-none"
                />
              </div>

              {failed && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-300" role="alert">
                  Не удалось сохранить цель. Проверьте доступ к хранилищу.
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="ui-button ui-button-secondary"
                >
                  Отмена
                </button>
                <button type="submit" className="ui-button ui-button-primary">
                  Сохранить цель
                </button>
              </div>
            </form>
          </div>
        )}
      </dialog>
    </section>
  );
}
