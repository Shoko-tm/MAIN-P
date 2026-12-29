import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Filter, RotateCcw, Search, X } from 'lucide-react';
import { api } from '../api/client';
import { SubjectSwitcher } from '../components/SubjectSwitcher';
import { TaskCard } from '../components/TaskCard';
import { VariantCartBar } from '../components/VariantCartBar';
import { useSubjects } from '../context/SubjectsContext';
import { useVariantCart } from '../context/VariantCartContext';
import type { DifficultyLevel, SolveStatusFilter, SubjectSlug, TaskBankItem } from '../types/api';
import { DIFFICULTY_LABELS, flattenTopics, getSubjectTheme } from '../utils/egeLabels';

const SOLVE_STATUS_OPTIONS: Array<{ value: SolveStatusFilter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'unsolved', label: 'Нерешённые' },
  { value: 'wrong', label: 'С ошибкой' },
  { value: 'solved', label: 'Решённые' },
];

const DIFFICULTY_OPTIONS: DifficultyLevel[] = ['basic', 'medium', 'high'];

export function BankPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { subjects, topicsBySubject, getSubjectSpec, loadTopics } = useSubjects();
  const { activeSubject, setActiveSubject } = useVariantCart();

  const paramSubject = searchParams.get('subject')?.trim();
  const initialSubject: SubjectSlug = paramSubject || activeSubject || 'math_prof';
  const [subject, setSubject] = useState<SubjectSlug>(initialSubject);
  const [selectedKims, setSelectedKims] = useState<number[]>(() => {
    const raw = searchParams.get('kim');
    if (!raw) return [];
    return raw
      .split(',')
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n > 0);
  });
  const [topicId, setTopicId] = useState<number | null>(() => {
    const raw = searchParams.get('topic_id');
    return raw && Number(raw) > 0 ? Number(raw) : null;
  });
  const [difficulties, setDifficulties] = useState<DifficultyLevel[]>(() => {
    const raw = searchParams.get('difficulty');
    if (!raw) return [];
    return raw
      .split(',')
      .filter((d): d is DifficultyLevel => d === 'basic' || d === 'medium' || d === 'high');
  });
  const [solveStatus, setSolveStatus] = useState<SolveStatusFilter>(() => {
    const raw = searchParams.get('solve_status') as SolveStatusFilter;
    return ['all', 'unsolved', 'wrong', 'solved'].includes(raw) ? raw : 'all';
  });
  const [searchQuery, setSearchQuery] = useState<string>(() => searchParams.get('q') ?? '');
  const [page, setPage] = useState<number>(() => Math.max(1, Number(searchParams.get('page') || 1)));

  const [tasks, setTasks] = useState<TaskBankItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const subjectSpec = getSubjectSpec(subject);
  const theme = getSubjectTheme(subject);

  useEffect(() => {
    setActiveSubject(subject);
    void loadTopics(subject);
  }, [subject, setActiveSubject, loadTopics]);

  const topicOptions = useMemo(
    () => flattenTopics(topicsBySubject[subject] ?? []),
    [topicsBySubject, subject],
  );

  useEffect(() => {
    const next = new URLSearchParams();
    next.set('subject', subject);
    if (selectedKims.length > 0) next.set('kim', selectedKims.join(','));
    if (topicId) next.set('topic_id', String(topicId));
    if (difficulties.length > 0) next.set('difficulty', difficulties.join(','));
    if (solveStatus !== 'all') next.set('solve_status', solveStatus);
    if (searchQuery.trim()) next.set('q', searchQuery.trim());
    if (page > 1) next.set('page', String(page));
    setSearchParams(next, { replace: true });
  }, [subject, selectedKims, topicId, difficulties, solveStatus, searchQuery, page, setSearchParams]);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState(searchQuery);

  useEffect(() => {
    if (!searchQuery) {
      setQuery('');
      return;
    }
    const timer = window.setTimeout(() => setQuery(searchQuery), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (query !== searchQuery) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);
    api
      .getTasks(
        {
          subject,
          kim_numbers: selectedKims,
          topic_id: topicId,
          difficulty: difficulties,
          solve_status: solveStatus,
          q: query,
          page,
          page_size: 20,
        },
        signal,
      )
      .then((res) => {
        if (signal.aborted) return;
        setTasks(res.items);
        setTotal(res.total);
      })
      .catch((err: unknown) => {
        if (!signal.aborted) setError(err instanceof Error ? err.message : 'Ошибка загрузки банка заданий');
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [subject, selectedKims, topicId, difficulties, solveStatus, query, searchQuery, page]);

  const handleSubjectSwitch = (nextSlug: SubjectSlug) => {
    if (nextSlug === subject) return;
    setSubject(nextSlug);
    setSelectedKims([]);
    setTopicId(null);
    setPage(1);
  };

  const toggleKim = (kim: number) => {
    setSelectedKims((prev) =>
      prev.includes(kim) ? prev.filter((n) => n !== kim) : [...prev, kim].sort((a, b) => a - b),
    );
    setPage(1);
  };

  const toggleDifficulty = (diff: DifficultyLevel) => {
    setDifficulties((prev) =>
      prev.includes(diff) ? prev.filter((d) => d !== diff) : [...prev, diff],
    );
    setPage(1);
  };

  const handleResetFilters = () => {
    setSelectedKims([]);
    setTopicId(null);
    setDifficulties([]);
    setSolveStatus('all');
    setSearchQuery('');
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));
  const part1Kims = subjectSpec.kim_structure.filter((s) => s.part === 1);
  const part2Kims = subjectSpec.kim_structure.filter((s) => s.part === 2);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-28 pt-5 sm:px-6" data-subject={subject}>
      <div className="page-intro">
        <div>
          <h1 className="page-heading">Открытый банк заданий ФИПИ ЕГЭ-2026</h1>
          <p className="page-description">
            Официальные прототипы с мгновенной проверкой 1-й части, критериями и сборкой вариантов
          </p>
        </div>

        <SubjectSwitcher subjects={subjects} value={subject} onChange={handleSubjectSwitch} />
      </div>

      <div className="bank-layout">
        <div className="bank-tools">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-3.5 h-4 w-4 text-ink-muted" aria-hidden="true" />
            <input
              id="bank-search-input"
              type="search"
              aria-label="Поиск по ФИПИ ID или тексту"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Поиск или FIPI ID"
              className="w-full rounded-full border border-outline-variant bg-surface-lowest py-2.5 pl-10 pr-4 text-sm text-ink-primary placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
          </div>
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="bank-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <Filter size={16} aria-hidden="true" /> Фильтры
          </button>
        </div>

        <section
          aria-label="Фильтры банка заданий"
          id="bank-filters"
          data-open={filtersOpen}
          className="bank-filters"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-sm font-extrabold text-ink-primary">
              <Filter className="h-4 w-4 text-ink-muted" aria-hidden="true" />
              <span>Номера КИМ</span>
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-outline-variant bg-surface-lowest px-3 py-1 text-xs font-semibold text-ink-secondary hover:bg-surface-high"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Сбросить фильтры</span>
            </button>
          </div>

          <div className="space-y-3">
            {part1Kims.length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Часть 1 (краткий ответ)
                </div>
                <div className="kim-grid">
                  {part1Kims.map((slot) => {
                    const active = selectedKims.includes(slot.kim_number);
                    return (
                      <button
                        key={slot.kim_number}
                        type="button"
                        onClick={() => toggleKim(slot.kim_number)}
                        aria-pressed={active}
                        className={`h-9 rounded-xl border text-xs font-bold transition-colors ${
                          active
                            ? theme.chipActive
                            : 'border-outline-variant/60 bg-surface-lowest text-ink-secondary hover:border-outline-variant hover:bg-surface-high'
                        }`}
                      >
                        №{slot.kim_number}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {part2Kims.length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Часть 2 (развёрнутый ответ)
                </div>
                <div className="kim-grid">
                  {part2Kims.map((slot) => {
                    const active = selectedKims.includes(slot.kim_number);
                    return (
                      <button
                        key={slot.kim_number}
                        type="button"
                        onClick={() => toggleKim(slot.kim_number)}
                        aria-pressed={active}
                        className={`h-9 rounded-xl border text-xs font-bold transition-colors ${
                          active
                            ? theme.chipActive
                            : 'border-outline-variant/60 bg-surface-lowest text-ink-secondary hover:border-outline-variant hover:bg-surface-high'
                        }`}
                      >
                        №{slot.kim_number}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-outline-variant/40 pt-4 sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <label htmlFor="bank-topic-select" className="mb-1.5 block text-xs font-semibold text-ink-secondary">
                Раздел кодификатора (КЭС)
              </label>
              <select
                id="bank-topic-select"
                value={topicId ?? ''}
                onChange={(e) => {
                  setTopicId(e.target.value ? Number(e.target.value) : null);
                  setPage(1);
                }}
                className="w-full rounded-2xl border border-outline-variant bg-surface-lowest px-3.5 py-2 text-sm text-ink-primary focus:border-brand focus:outline-none"
              >
                <option value="">Все разделы и темы</option>
                {topicOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {'\u00A0\u00A0'.repeat(opt.depth)}
                    {opt.kes_code} {opt.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-ink-secondary">Уровень сложности</div>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {DIFFICULTY_OPTIONS.map((diff) => (
                  <label key={diff} className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-ink-primary">
                    <input
                      type="checkbox"
                      checked={difficulties.includes(diff)}
                      onChange={() => toggleDifficulty(diff)}
                      className="h-4 w-4 rounded border-outline-variant"
                    />
                    <span>{DIFFICULTY_LABELS[diff]}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-ink-secondary">Статус решения</div>
              <div className="grid grid-cols-2 gap-1.5">
                {SOLVE_STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    aria-pressed={solveStatus === opt.value}
                    type="button"
                    onClick={() => {
                      setSolveStatus(opt.value);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                      solveStatus === opt.value
                        ? 'bg-ink-primary text-surface-lowest'
                        : 'bg-surface-lowest text-ink-secondary hover:bg-surface-high'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="ui-button ui-button-primary mt-4 w-full lg:hidden"
            onClick={() => setFiltersOpen(false)}
          >
            Показать задания
          </button>
        </section>

        <div className="min-w-0">
          <div className="bank-summary">
            <span aria-live="polite">Найдено задач: {total}</span>
            {selectedKims.map((kim) => (
              <button type="button" key={kim} onClick={() => toggleKim(kim)} aria-label={`Снять №${kim}`}>
                №{kim} <X size={14} aria-hidden="true" />
              </button>
            ))}
            {(difficulties.length > 0 || topicId !== null || solveStatus !== 'all') && (
              <button type="button" onClick={handleResetFilters}>
                Сбросить все <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          {error && (
            <div
              className="mb-4 rounded-bento border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-200"
              role="alert"
            >
              {error}
            </div>
          )}

          {error ? null : loading ? (
            <div className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-10 text-center text-sm text-ink-muted">
              Загрузка заданий ФИПИ...
            </div>
          ) : tasks.length === 0 ? (
            <div className="rounded-bento border border-outline-variant/60 bg-surface-lowest p-10 text-center">
              <div className="font-display text-base font-extrabold text-ink-primary">
                Задачи по выбранным фильтрам не найдены
              </div>
              <p className="mt-1 text-sm text-ink-muted">
                Попробуйте сбросить часть фильтров или изменить поисковый запрос.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {tasks.map((task) => (
                <TaskCard key={task.id} task={task} />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-6 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="ui-button ui-button-secondary disabled:opacity-40"
              >
                Назад
              </button>
              <span className="px-3 text-sm font-semibold text-ink-secondary">
                Страница {page} из {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="ui-button ui-button-secondary disabled:opacity-40"
              >
                Далее
              </button>
            </div>
          )}
        </div>
      </div>

      <VariantCartBar subject={subject} />
    </div>
  );
}
