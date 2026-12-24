import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart3, ExternalLink, Target, TrendingUp, Zap } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useSubjects } from '../context/SubjectsContext';
import { useVariantCart } from '../context/VariantCartContext';
import type { StudentStatsResponse, SubjectSlug } from '../types/api';
import { getSubjectTheme } from '../utils/egeLabels';

export function ProfilePage() {
  const { user, loading: authLoading } = useAuth();
  const { subjects } = useSubjects();
  const { activeSubject, setActiveSubject } = useVariantCart();
  const navigate = useNavigate();

  const [subject, setSubject] = useState<SubjectSlug>(activeSubject);
  const [stats, setStats] = useState<StudentStatsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    setError(null);
    api
      .getMyStats(subject)
      .then((data) => {
        if (mounted) setStats(data);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Ошибка загрузки статистики');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [subject, user, authLoading]);

  const weakKimNumbers = useMemo(() => {
    if (!stats?.by_kim) return [];
    const attemptedWeak = stats.by_kim
      .filter((k) => k.attempted > 0 && k.accuracy_pct < 60)
      .sort((a, b) => a.accuracy_pct - b.accuracy_pct)
      .map((k) => k.kim_number);

    if (attemptedWeak.length > 0) {
      return attemptedWeak;
    }
    return stats.by_kim
      .filter((k) => k.attempted === 0)
      .slice(0, 5)
      .map((k) => k.kim_number);
  }, [stats]);

  const handleTrainWeakKims = () => {
    setActiveSubject(subject);
    const kimParam = weakKimNumbers.length > 0 ? `&kim=${weakKimNumbers.join(',')}` : '';
    navigate(`/builder?subject=${subject}${kimParam}`);
  };

  if (authLoading) {
    return <div className="p-10 text-center text-sm text-slate-500">Проверка авторизации...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-xl font-extrabold text-slate-900">Требуется вход в личный кабинет</h1>
          <p className="mt-2 text-sm text-slate-500">
            Авторизуйтесь, чтобы отслеживать статистику по номерам КИМ и сохранять созданные варианты.
          </p>
          <Link
            to="/login"
            className="mt-5 inline-block rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white"
          >
            Войти в аккаунт
          </Link>
        </div>
      </div>
    );
  }

  const theme = getSubjectTheme(subject);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
      {/* Header & Subject Tabs */}
      <div className="page-intro">
        <div>
          <h1 className="page-heading text-slate-900">Личный кабинет — {user.username}</h1>
          <p className="page-description">{user.email}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/progress"
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100"
          >
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
            <span>Полная история и график пробников</span>
          </Link>
          {subjects.map((subj) => {
            const active = subj.slug === subject;
            const subjTheme = getSubjectTheme(subj.slug);
            return (
              <button
                key={subj.slug}
                type="button"
                onClick={() => setSubject(subj.slug)}
                className={`rounded-xl border px-4 py-2 text-sm font-bold ${
                  active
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

      {error && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="mb-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Уникальных задач</div>
            <div className="mt-1 text-3xl font-black text-slate-900">
              {stats ? stats.total_solved : '—'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Решены верно сейчас</div>
            <div className="mt-1 text-3xl font-black text-emerald-600">
              {stats ? stats.total_correct : '—'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Точность последних решений</div>
            <div className="mt-1 text-3xl font-black text-blue-600">
              {stats ? `${Math.round(stats.accuracy_pct)}%` : '—'}
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Освоение считается по последнему результату каждой уникальной задачи. Динамику тестовых баллов
          на пробниках смотрите на странице{' '}
          <Link to="/progress" className="font-bold text-blue-600 underline">
            Прогресс
          </Link>
          .
        </p>
      </div>

      {loading || !stats ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Загрузка аналитики...
        </div>
      ) : (
        <>
          {/* Per-KIM Mastery Bars + Train Weak KIMs CTA */}
          <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Освоение по номерам КИМ ЕГЭ
                  </h2>
                  <p className="text-xs text-slate-500">
                    Красной и жёлтой зоной выделены номера с точностью ниже 60%
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleTrainWeakKims}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow ${theme.accentBg} ${theme.accentHover}`}
              >
                <Zap className="h-4 w-4" />
                <span>
                  Тренировать слабые номера
                  {weakKimNumbers.length > 0 ? ` (№${weakKimNumbers.join(', №')})` : ''}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stats.by_kim.map((item) => {
                const isWeak = item.attempted > 0 && item.accuracy_pct < 60;
                const barColor =
                  item.attempted === 0
                    ? 'bg-slate-300'
                    : item.accuracy_pct >= 80
                      ? 'bg-emerald-500'
                      : item.accuracy_pct >= 60
                        ? 'bg-amber-500'
                        : 'bg-rose-500';

                return (
                  <div
                    key={item.kim_number}
                    className={`rounded-xl border p-3.5 ${
                      isWeak ? 'border-rose-200 bg-rose-50/40' : 'border-slate-100 bg-slate-50/60'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">
                        Задание №{item.kim_number}{' '}
                        <span className="font-normal text-slate-500">(Ч.{item.part})</span>
                      </span>
                      <span className={`font-bold ${isWeak ? 'text-rose-700' : 'text-slate-700'}`}>
                        {item.attempted > 0
                          ? `${Math.round(item.accuracy_pct)}% (${item.correct}/${item.attempted})`
                          : 'Не решалось'}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${Math.min(100, Math.max(0, item.accuracy_pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Recent Attempts & Created Variants */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Target className="h-4 w-4 text-blue-600" />
                <span>Недавние попытки</span>
              </div>
              {stats.recent_attempts.length === 0 ? (
                <p className="text-xs text-slate-500">Вы ещё не завершили ни одного варианта.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {stats.recent_attempts.map((att) => (
                    <div
                      key={att.attempt_id}
                      className="flex items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-800">{att.variant_title}</div>
                        <div className="text-slate-500">Код #{att.variant_share_code}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="font-bold text-slate-900">
                            {att.primary_score} / {att.max_primary_score}
                          </div>
                          {att.test_score_100 !== null && (
                            <div className="font-extrabold text-blue-600">{att.test_score_100} б.</div>
                          )}
                        </div>
                        <Link
                          to={`/v/${att.variant_share_code}?attempt=${att.attempt_id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <span>Разбор</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 text-base font-extrabold text-slate-900">
                Мои созданные варианты
              </div>
              {stats.my_variants.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Вы пока не создавали вариантов в{' '}
                  <Link to="/builder" className="font-bold text-blue-600 underline">
                    Конструкторе
                  </Link>
                  .
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {stats.my_variants.map((v) => (
                    <div key={v.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                      <div>
                        <div className="font-bold text-slate-800">{v.title}</div>
                        <div className="text-slate-500">
                          Код #{v.share_code} • Решений участников: {v.submissions_count ?? 0}
                        </div>
                      </div>
                      <Link
                        to={`/v/${v.share_code}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 font-bold text-slate-800 hover:bg-slate-200"
                      >
                        <span>Открыть</span>
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
