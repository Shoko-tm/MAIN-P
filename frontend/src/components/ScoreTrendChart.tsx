import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import type { ScoreHistoryPoint } from '../types/api';

interface ScoreTrendChartProps {
  points: ScoreHistoryPoint[];
}

type MetricMode = 'test' | 'primary';

function formatDecimal(value: number): string {
  return Number(value.toFixed(1)).toLocaleString('ru-RU');
}

function pointValue(point: ScoreHistoryPoint, mode: MetricMode): number | null {
  if (mode === 'test') return point.test_score_100;
  if (point.max_primary_score <= 0) return null;
  return Math.round((point.primary_score / point.max_primary_score) * 1000) / 10;
}

function formatDateLabel(value: string | null): string {
  if (!value) return 'Дата не указана';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата не указана';
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function ScoreTrendChart({ points }: ScoreTrendChartProps) {
  const hasTestScores = points.some((point) => point.test_score_100 !== null);
  const [modeOverride, setModeOverride] = useState<MetricMode | null>(null);
  const mode: MetricMode = modeOverride ?? (hasTestScores ? 'test' : 'primary');

  const plotted = points
    .map((point) => ({ point, value: pointValue(point, mode) }))
    .filter((entry): entry is { point: ScoreHistoryPoint; value: number } => entry.value !== null);

  const width = 720;
  const height = 230;
  const pad = { left: 42, right: 20, top: 20, bottom: 32 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;

  const xAt = (index: number): number =>
    plotted.length <= 1
      ? pad.left + plotWidth / 2
      : pad.left + (index * plotWidth) / (plotted.length - 1);
  const yAt = (value: number): number =>
    pad.top + (1 - Math.min(100, Math.max(0, value)) / 100) * plotHeight;

  const linePoints = plotted.map((entry, idx) => `${xAt(idx)},${yAt(entry.value)}`).join(' ');

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500">
          {mode === 'test'
            ? 'Тестовый балл ЕГЭ по шкале от 0 до 100 (последние 30 завершённых работ).'
            : 'Первичный балл в процентах от максимума работы (шкала 0–100%).'}
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Показатель графика">
          <button
            type="button"
            aria-pressed={mode === 'test'}
            onClick={() => setModeOverride('test')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              mode === 'test' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Тестовый балл
          </button>
          <button
            type="button"
            aria-pressed={mode === 'primary'}
            onClick={() => setModeOverride('primary')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              mode === 'primary' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Первичный, %
          </button>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
          График появится после первого завершённого пробника. Соберите вариант в конструкторе и проверьте свои силы.
        </div>
      ) : plotted.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
          {mode === 'test'
            ? 'Среди этих работ нет тестового балла ЕГЭ (это были тематические подборки). Переключитесь на «Первичный, %» или сравните полные КИМ.'
            : 'Недостаточно данных для расчёта процентов по этим работам.'}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-slate-50/50 p-3">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Динамика результатов пробников"
            className="h-56 min-w-[480px] w-full"
          >
            {[0, 25, 50, 75, 100].map((tick) => (
              <g key={tick}>
                <line
                  x1={pad.left}
                  x2={width - pad.right}
                  y1={yAt(tick)}
                  y2={yAt(tick)}
                  stroke="#e2e8f0"
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                />
                <text x={pad.left - 8} y={yAt(tick) + 4} textAnchor="end" fontSize="11" fill="#64748b">
                  {tick}
                </text>
              </g>
            ))}

            {plotted.length >= 2 && (
              <polyline
                points={linePoints}
                fill="none"
                stroke="#2563eb"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {plotted.map((entry, idx) => {
              const cx = xAt(idx);
              const cy = yAt(entry.value);
              return (
                <g key={entry.point.attempt_id}>
                  <circle cx={cx} cy={cy} r="5.5" fill="#2563eb" stroke="#ffffff" strokeWidth="2">
                    <title>
                      {`${entry.point.variant_title} · ${formatDateLabel(entry.point.finished_at)}: ${formatDecimal(entry.value)}${mode === 'test' ? ' б.' : '%'} (первичный ${entry.point.primary_score}/${entry.point.max_primary_score})`}
                    </title>
                  </circle>
                  <text x={cx} y={height - 10} textAnchor="middle" fontSize="10" fill="#64748b">
                    {formatDateLabel(entry.point.finished_at).slice(0, 5)}
                  </text>
                </g>
              );
            })}
          </svg>
          {plotted.length === 1 && (
            <p className="mt-1 text-center text-xs text-slate-500">
              Пока одна завершённая работа — линия динамики появится после следующего пробника.
            </p>
          )}
        </div>
      )}

      {plotted.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            Точки на графике ({plotted.length})
          </div>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {plotted.map(({ point, value }) => (
              <li key={point.attempt_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                <div>
                  <span className="font-bold text-slate-800">{formatDateLabel(point.finished_at)}</span>
                  <span className="ml-2 text-slate-500" title={point.variant_title}>
                    Работа #{point.attempt_id}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-slate-700">
                    {formatDecimal(value)} {mode === 'test' ? 'тестовых' : '% первичного'}
                  </span>
                  <Link
                    to={`/v/${point.variant_share_code}?attempt=${point.attempt_id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span>Разбор</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
