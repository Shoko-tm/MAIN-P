import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import type { ScaleType, ScoreHistoryPoint } from '../types/api';

interface ScoreTrendChartProps {
  points: ScoreHistoryPoint[];
  scaleType?: ScaleType;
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

export function ScoreTrendChart({ points, scaleType = 'test_100' }: ScoreTrendChartProps) {
  const isGrade5 = scaleType === 'grade_5';
  const hasTestScores = !isGrade5 && points.some((point) => point.test_score_100 !== null);
  const [modeOverride, setModeOverride] = useState<MetricMode | null>(null);
  const mode: MetricMode = isGrade5 ? 'primary' : (modeOverride ?? (hasTestScores ? 'test' : 'primary'));
  const gradId = useId();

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
  const areaPath =
    plotted.length >= 2
      ? `M ${xAt(0)},${yAt(0)} L ${plotted.map((entry, idx) => `${xAt(idx)},${yAt(entry.value)}`).join(' L ')} L ${xAt(plotted.length - 1)},${yAt(0)} Z`
      : '';

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-ink-muted">
          {mode === 'test'
            ? 'Тестовый балл ЕГЭ по шкале от 0 до 100 (последние 30 завершённых работ).'
            : 'Первичный балл в процентах от максимума работы (шкала 0–100%).'}
        </div>
        {!isGrade5 && (
          <div
            className="inline-flex rounded-full border border-outline-variant/60 bg-surface-container p-1"
            role="group"
            aria-label="Показатель графика"
          >
            <button
              type="button"
              aria-pressed={mode === 'test'}
              onClick={() => setModeOverride('test')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                mode === 'test'
                  ? 'bg-surface-lowest text-ink-primary shadow-sm'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Тестовый балл
            </button>
            <button
              type="button"
              aria-pressed={mode === 'primary'}
              onClick={() => setModeOverride('primary')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                mode === 'primary'
                  ? 'bg-surface-lowest text-ink-primary shadow-sm'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Первичный, %
            </button>
          </div>
        )}
      </div>

      {points.length === 0 ? (
        <div className="rounded-bento border border-dashed border-outline-variant bg-surface-low px-4 py-10 text-center text-sm text-ink-muted">
          График появится после первого завершённого пробника. Соберите вариант в конструкторе и проверьте свои силы.
        </div>
      ) : plotted.length === 0 ? (
        <div className="rounded-bento border border-dashed border-outline-variant bg-surface-low px-4 py-8 text-center text-sm text-ink-muted">
          {mode === 'test'
            ? 'Среди этих работ нет тестового балла ЕГЭ (это были тематические подборки). Переключитесь на «Первичный, %» или сравните полные КИМ.'
            : 'Недостаточно данных для расчёта процентов по этим работам.'}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-bento border border-outline-variant/50 bg-surface-low p-3 text-ink-muted">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Динамика результатов пробников"
            className="h-56 min-w-[480px] w-full"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--subject-color)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--subject-color)" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {[0, 25, 50, 75, 100].map((tick) => (
              <g key={tick}>
                <line
                  x1={pad.left}
                  x2={width - pad.right}
                  y1={yAt(tick)}
                  y2={yAt(tick)}
                  stroke="currentColor"
                  strokeOpacity={tick === 0 ? '0.35' : '0.18'}
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                />
                <text
                  x={pad.left - 8}
                  y={yAt(tick) + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="currentColor"
                  style={{ fontFamily: 'JetBrains Mono, monospace' }}
                >
                  {tick}
                </text>
              </g>
            ))}

            {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

            {plotted.length >= 2 && (
              <polyline
                points={linePoints}
                fill="none"
                stroke="var(--subject-color)"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {plotted.map((entry, idx) => {
              const cx = xAt(idx);
              const cy = yAt(entry.value);
              return (
                <g key={entry.point.attempt_id}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r="6"
                    fill="var(--subject-color)"
                    stroke="var(--surface-panel)"
                    strokeWidth="2.5"
                  >
                    <title>
                      {`${entry.point.variant_title} · ${formatDateLabel(entry.point.finished_at)}: ${formatDecimal(entry.value)}${mode === 'test' ? ' б.' : '%'} (первичный ${entry.point.primary_score}/${entry.point.max_primary_score})`}
                    </title>
                  </circle>
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fill="currentColor"
                    style={{ fontFamily: 'JetBrains Mono, monospace' }}
                  >
                    {formatDateLabel(entry.point.finished_at).slice(0, 5)}
                  </text>
                </g>
              );
            })}
          </svg>
          {plotted.length === 1 && (
            <p className="mt-1 text-center text-xs text-ink-muted">
              Пока одна завершённая работа — линия динамики появится после следующего пробника.
            </p>
          )}
        </div>
      )}

      {plotted.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">
            Точки на графике ({plotted.length})
          </div>
          <ul className="divide-y divide-outline-variant/40 rounded-2xl border border-outline-variant/50 bg-surface-low/50">
            {plotted.map(({ point, value }) => (
              <li key={point.attempt_id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-mono font-bold text-ink-primary">{formatDateLabel(point.finished_at)}</span>
                  <span className="ml-2 text-ink-muted" title={point.variant_title}>
                    Работа #{point.attempt_id}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-ink-secondary">
                    {formatDecimal(value)} {mode === 'test' ? 'тестовых' : '% первичного'}
                    {isGrade5 && point.test_score_100 !== null ? ` · оценка ${point.test_score_100}` : ''}
                  </span>
                  <Link
                    to={`/v/${point.variant_share_code}?attempt=${point.attempt_id}`}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-outline-variant bg-surface-lowest px-3 py-1 font-semibold text-ink-primary hover:bg-surface-high"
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
