import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Filter, RotateCcw, Search } from 'lucide-react';
import { api } from '../api/client';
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

  const initialSubject = (searchParams.get('subject') as SubjectSlug) || activeSubject || 'math_prof';
  const [subject, setSubject] = useState<SubjectSlug>(
    initialSubject === 'physics' ? 'physics' : 'math_prof',
  );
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

  // Sync filters -> URL query parameters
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

  // Load tasks matching active filters
  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTasks({
        subject,
        kim_numbers: selectedKims,
        topic_id: topicId,
        difficulty: difficulties,
        solve_status: solveStatus,
        q: searchQuery,
        page,
        page_size: 20,
      });
      setTasks(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки банка заданий');
    } finally {
      setLoading(false);
    }
  }, [subject, selectedKims, topicId, difficulties, solveStatus, searchQuery, page]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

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
    <div className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6">
      {/* Subject Hero & Switcher */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Открытый банк заданий ФИПИ ЕГЭ-2026
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Официальные прототипы с мгновенной проверкой 1-й части, критериями и сборкой вариантов
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Выбор предмета">
          {subjects.map((subj) => {
            const isSelected = subj.slug === subject;
            const subjTheme = getSubjectTheme(subj.slug);
            return (
              <button
                key={subj.slug}
                type="button"
                onClick={() => handleSubjectSwitch(subj.slug)}
                className={`rounded-xl border px-4 py-2.5 text-sm font-bold transition-all ${
                  isSelected
                    ? `${subjTheme.accentBg} border-transparent text-white shadow-md`
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {subj.title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter Panel */}
      <section
        aria-label="Фильтры банка заданий"
        className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <Filter className="h-4 w-4 text-slate-500" />
            <span>Номера заданий КИМ ({subjectSpec.title})</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-700">Найдено задач: {total}</span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Сбросить фильтры</span>
            </button>
          </div>
        </div>

        {/* KIM Number Chips */}
        <div className="space-y-3">
          {part1Kims.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Часть 1 (краткий ответ)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {part1Kims.map((slot) => {
                  const active = selectedKims.includes(slot.kim_number);
                  return (
                    <button
                      key={slot.kim_number}
                      type="button"
                      onClick={() => toggleKim(slot.kim_number)}
                      aria-pressed={active}
                      className={`h-9 min-w-11 rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                        active
                          ? theme.chipActive
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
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
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Часть 2 (развёрнутый ответ)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {part2Kims.map((slot) => {
                  const active = selectedKims.includes(slot.kim_number);
                  return (
                    <button
                      key={slot.kim_number}
                      type="button"
                      onClick={() => toggleKim(slot.kim_number)}
                      aria-pressed={active}
                      className={`h-9 min-w-11 rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                        active
                          ? theme.chipActive
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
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

        {/* Secondary Filters: Topic, Difficulty, Solve Status, Search */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 md:grid-cols-2 lg:grid-cols-4">
          {/* Topic select */}
          <div>
            <label htmlFor="bank-topic-select" className="mb-1 block text-xs font-semibold text-slate-600">
              Раздел кодификатора (КЭС)
            </label>
            <select
              id="bank-topic-select"
              value={topicId ?? ''}
              onChange={(e) => {
                setTopicId(e.target.value ? Number(e.target.value) : null);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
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

          {/* Difficulty checkboxes */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600">Уровень сложности</div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {DIFFICULTY_OPTIONS.map((diff) => (
                <label key={diff} className="inline-flex cursor-pointer items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={difficulties.includes(diff)}
                    onChange={() => toggleDifficulty(diff)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>{DIFFICULTY_LABELS[diff]}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Solve status */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600">Статус решения</div>
            <div className="flex flex-wrap gap-1">
              {SOLVE_STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setSolveStatus(opt.value);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    solveStatus === opt.value
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search */}
          <div>
            <label htmlFor="bank-search-input" className="mb-1 block text-xs font-semibold text-slate-600">
              Поиск по ФИПИ ID или тексту
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="bank-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Поиск по тексту или ФИПИ ID..."
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Task Feed */}
      {error && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Загрузка заданий ФИПИ...
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <div className="text-base font-bold text-slate-800">Задачи по выбранным фильтрам не найдены</div>
          <p className="mt-1 text-sm text-slate-500">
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

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Назад
          </button>
          <span className="px-3 text-sm font-medium text-slate-600">
            Страница {page} из {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Далее
          </button>
        </div>
      )}

      <VariantCartBar subject={subject} />
    </div>
  );
}
