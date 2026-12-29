import { Link } from 'react-router-dom';
import { ExternalLink, History, Layers3 } from 'lucide-react';
import type { StudentStatsResponse } from '../types/api';
import { isGrade5Scale } from '../utils/subjectMeta';

export function AccountHistory({ stats }: { stats: StudentStatsResponse }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-container text-brand-on-container">
            <History className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="font-display text-lg font-extrabold text-ink-primary">Недавние попытки</h2>
        </div>
        {stats.recent_attempts.length === 0 ? (
          <p className="text-sm text-ink-muted">Вы ещё не завершили ни одного варианта.</p>
        ) : (
          <div className="divide-y divide-outline-variant/40">
            {stats.recent_attempts.map((att) => (
              <div
                key={att.attempt_id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-ink-primary">{att.variant_title}</div>
                  <div className="font-mono text-ink-muted">Код #{att.variant_share_code}</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-display text-sm font-bold tabular-nums text-ink-primary">
                      {att.primary_score} / {att.max_primary_score}
                    </div>
                    {att.test_score_100 !== null && (
                      <div className="font-bold text-brand">
                        {isGrade5Scale(att.subject_slug ?? stats.subject_slug)
                          ? `Оценка ${att.test_score_100}`
                          : `${att.test_score_100} б.`}
                      </div>
                    )}
                  </div>
                  <Link
                    to={`/v/${att.variant_share_code}?attempt=${att.attempt_id}`}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-outline-variant bg-surface-low px-3.5 py-1.5 font-semibold text-ink-primary transition-colors hover:bg-surface-high"
                  >
                    <span>Разбор</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-hero border border-outline-variant/60 bg-surface-lowest p-5 shadow-bento sm:p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-container text-ink-secondary">
            <Layers3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="font-display text-lg font-extrabold text-ink-primary">
            Мои созданные варианты
          </h2>
        </div>
        {stats.my_variants.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Вы пока не создавали вариантов в{' '}
            <Link to="/builder" className="font-bold text-brand underline">
              Конструкторе
            </Link>
            .
          </p>
        ) : (
          <div className="divide-y divide-outline-variant/40">
            {stats.my_variants.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-ink-primary">{v.title}</div>
                  <div className="text-ink-muted">
                    <span className="font-mono">Код #{v.share_code}</span> • Решений участников:{' '}
                    {v.submissions_count ?? 0}
                  </div>
                </div>
                <Link
                  to={`/v/${v.share_code}`}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-surface-container px-4 py-1.5 font-bold text-ink-primary transition-colors hover:bg-surface-high"
                >
                  <span>Открыть</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
