import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Edit3, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { MathContent } from '../components/MathContent';
import { useAuth } from '../context/AuthContext';
import { useSubjects } from '../context/SubjectsContext';
import type {
  AdminTaskPayload,
  AnswerType,
  DifficultyLevel,
  GradingCriterion,
  SubjectSlug,
  TaskBankItem,
  TaskModerationStatus,
} from '../types/api';
import { ANSWER_TYPE_LABELS, DIFFICULTY_LABELS } from '../utils/egeLabels';

interface TaskEditorState {
  id: number | null;
  fipi_id: string;
  subject_slug: SubjectSlug;
  kim_number: number;
  part: 1 | 2;
  answer_type: AnswerType;
  max_primary_score: number;
  difficulty: DifficultyLevel;
  condition_text: string;
  short_answer: string;
  answer_unit: string;
  solution_text: string;
  imagesText: string;
  criteriaJson: string;
  status: TaskModerationStatus;
}

function createBlankEditorState(subject: SubjectSlug): TaskEditorState {
  return {
    id: null,
    fipi_id: `CUSTOM_${Date.now()}`,
    subject_slug: subject,
    kim_number: 1,
    part: 1,
    answer_type: 'number',
    max_primary_score: 1,
    difficulty: 'basic',
    condition_text: '',
    short_answer: '',
    answer_unit: '',
    solution_text: '',
    imagesText: '',
    criteriaJson: '[]',
    status: 'draft',
  };
}

function taskToEditorState(task: TaskBankItem): TaskEditorState {
  return {
    id: task.id,
    fipi_id: task.fipi_id,
    subject_slug: task.subject_slug,
    kim_number: task.kim_number,
    part: task.part,
    answer_type: task.answer_type,
    max_primary_score: task.max_primary_score,
    difficulty: task.difficulty,
    condition_text: task.condition_text,
    short_answer: task.short_answer ?? '',
    answer_unit: task.answer_unit ?? '',
    solution_text: task.solution_text ?? '',
    imagesText: (task.images ?? []).join('\n'),
    criteriaJson: JSON.stringify(task.grading_criteria ?? [], null, 2),
    status: task.status ?? 'draft',
  };
}

export function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const { subjects, getSubjectSpec } = useSubjects();

  const [statusFilter, setStatusFilter] = useState<TaskModerationStatus | ''>('draft');
  const [subjectFilter, setSubjectFilter] = useState<SubjectSlug | ''>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [tasks, setTasks] = useState<TaskBankItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [editor, setEditor] = useState<TaskEditorState | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const fetchAdminTasks = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminTasks({
        status: statusFilter,
        subject: subjectFilter,
        q: searchQuery,
        page: 1,
        page_size: 50,
      });
      if (Array.isArray(res)) {
        setTasks(res);
        setTotal(res.length);
      } else {
        setTasks(res.items);
        setTotal(res.total);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки задач для модерации');
    } finally {
      setLoading(false);
    }
  }, [user, statusFilter, subjectFilter, searchQuery]);

  useEffect(() => {
    if (!authLoading && user?.role === 'admin') {
      void fetchAdminTasks();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user, fetchAdminTasks]);

  const handleVerifyTask = async (taskId: number) => {
    try {
      await api.verifyAdminTask(taskId);
      await fetchAdminTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось подтвердить задачу');
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    try {
      await api.deleteAdminTask(taskId);
      await fetchAdminTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить задачу');
    }
  };

  const handleKimChangeInEditor = (nextKim: number, slug: SubjectSlug) => {
    const spec = getSubjectSpec(slug);
    const slot = spec.kim_structure.find((s) => s.kim_number === nextKim);
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            subject_slug: slug,
            kim_number: nextKim,
            part: slot?.part ?? prev.part,
            answer_type: slot?.answer_type ?? prev.answer_type,
            max_primary_score: slot?.max_primary_score ?? prev.max_primary_score,
          }
        : null,
    );
  };

  const handleSaveEditor = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || saving) return;

    let parsedCriteria: GradingCriterion[] = [];
    try {
      const raw = JSON.parse(editor.criteriaJson || '[]') as unknown;
      if (Array.isArray(raw)) {
        parsedCriteria = raw as GradingCriterion[];
      }
    } catch {
      setError('Поле критериев должно содержать корректный JSON-массив');
      return;
    }

    const payload: AdminTaskPayload = {
      fipi_id: editor.fipi_id.trim(),
      subject_slug: editor.subject_slug,
      kim_number: editor.kim_number,
      part: editor.part,
      answer_type: editor.answer_type,
      max_primary_score: editor.max_primary_score,
      difficulty: editor.difficulty,
      condition_text: editor.condition_text,
      images: editor.imagesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      short_answer: editor.short_answer.trim() || null,
      answer_unit: editor.answer_unit.trim() || null,
      solution_text: editor.solution_text.trim() || null,
      grading_criteria: parsedCriteria,
      status: editor.status,
    };

    setSaving(true);
    setError(null);
    try {
      if (editor.id === null) {
        await api.createAdminTask(payload);
      } else {
        await api.updateAdminTask(editor.id, payload);
      }
      setEditor(null);
      await fetchAdminTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения задачи');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading) {
    return <div className="p-10 text-center text-sm text-slate-500">Проверка прав доступа...</div>;
  }

  if (!user || user.role !== 'admin') {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 text-center">
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-8">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-3 text-lg font-extrabold text-rose-900">
            Доступ запрещён (требуются права администратора)
          </h1>
          <p className="mt-1 text-xs text-rose-700">
            Войдите под учётной записью администратора для модерации заданий ФИПИ.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Панель модерации заданий ФИПИ</h1>
          <p className="text-xs text-slate-500">
            Проверка черновиков после парсера и LLM-разметки, редактирование LaTeX и публикация в банк ({total})
          </p>
        </div>

        <button
          type="button"
          onClick={() => setEditor(createBlankEditorState('math_prof'))}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Создать задачу</span>
        </button>
      </div>

      {/* Filters */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {[
            { value: 'draft' as const, label: 'На модерации (draft)' },
            { value: 'verified' as const, label: 'Проверенные (verified)' },
            { value: '' as const, label: 'Все статусы' },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                statusFilter === tab.value
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Фильтр предмета"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value as SubjectSlug | '')}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value="">Все предметы</option>
            {subjects.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.title}
              </option>
            ))}
          </select>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по ФИПИ ID или тексту..."
            className="w-60 rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Tasks Moderation List */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Загрузка заданий...
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          В выбранной очереди нет заданий.
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => (
            <article
              key={task.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      task.status === 'verified'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {task.status === 'verified' ? 'Проверено' : 'Черновик'}
                  </span>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800">
                    {task.subject_slug === 'physics' ? 'Физика' : 'Математика'} • №{task.kim_number}
                  </span>
                  <span className="font-mono text-xs text-slate-500">{task.fipi_id}</span>
                  {task.short_answer && (
                    <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-xs font-bold text-blue-700">
                      Ответ: {task.short_answer}
                      {task.answer_unit ? ` ${task.answer_unit}` : ''}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {task.status !== 'verified' && (
                    <button
                      type="button"
                      onClick={() => void handleVerifyTask(task.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Подтвердить</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setEditor(taskToEditorState(task))}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Редактировать</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteTask(task.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Удалить</span>
                  </button>
                </div>
              </div>

              <MathContent content={task.condition_text} images={task.images} className="text-sm" />
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Modal with Live <MathContent /> Preview */}
      {editor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-task-modal-title"
            className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="admin-task-modal-title" className="text-lg font-extrabold text-slate-900">
                {editor.id === null ? 'Создание новой задачи' : `Редактирование задачи ${editor.fipi_id}`}
              </h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setEditor(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEditor(e)} className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="admin-fipi-id" className="mb-1 block text-xs font-bold text-slate-700">
                      ФИПИ ID
                    </label>
                    <input
                      id="admin-fipi-id"
                      type="text"
                      required
                      value={editor.fipi_id}
                      onChange={(e) => setEditor({ ...editor, fipi_id: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-subject" className="mb-1 block text-xs font-bold text-slate-700">
                      Предмет
                    </label>
                    <select
                      id="admin-subject"
                      value={editor.subject_slug}
                      onChange={(e) =>
                        handleKimChangeInEditor(editor.kim_number, e.target.value as SubjectSlug)
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {subjects.map((s) => (
                        <option key={s.slug} value={s.slug}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="admin-kim-num" className="mb-1 block text-xs font-bold text-slate-700">
                      Номер КИМ
                    </label>
                    <input
                      id="admin-kim-num"
                      type="number"
                      min={1}
                      max={30}
                      value={editor.kim_number}
                      onChange={(e) =>
                        handleKimChangeInEditor(Number(e.target.value) || 1, editor.subject_slug)
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label htmlFor="admin-difficulty" className="mb-1 block text-xs font-bold text-slate-700">
                      Сложность
                    </label>
                    <select
                      id="admin-difficulty"
                      value={editor.difficulty}
                      onChange={(e) =>
                        setEditor({ ...editor, difficulty: e.target.value as DifficultyLevel })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {(['basic', 'medium', 'high'] as DifficultyLevel[]).map((d) => (
                        <option key={d} value={d}>
                          {DIFFICULTY_LABELS[d]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="admin-answer-type" className="mb-1 block text-xs font-bold text-slate-700">
                      Тип ответа
                    </label>
                    <select
                      id="admin-answer-type"
                      value={editor.answer_type}
                      onChange={(e) =>
                        setEditor({ ...editor, answer_type: e.target.value as AnswerType })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {(['number', 'seq_ordered', 'seq_unordered', 'extended'] as AnswerType[]).map((at) => (
                        <option key={at} value={at}>
                          {ANSWER_TYPE_LABELS[at]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="admin-condition-text" className="mb-1 block text-xs font-bold text-slate-700">
                    Текст условия (поддерживается LaTeX `$...$` и `$$...$$`)
                  </label>
                  <textarea
                    id="admin-condition-text"
                    rows={4}
                    required
                    value={editor.condition_text}
                    onChange={(e) => setEditor({ ...editor, condition_text: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label htmlFor="admin-short-answer" className="mb-1 block text-xs font-bold text-slate-700">
                      Краткий ответ (для 1-й части)
                    </label>
                    <input
                      id="admin-short-answer"
                      type="text"
                      value={editor.short_answer}
                      onChange={(e) => setEditor({ ...editor, short_answer: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-answer-unit" className="mb-1 block text-xs font-bold text-slate-700">
                      Единица изм.
                    </label>
                    <input
                      id="admin-answer-unit"
                      type="text"
                      placeholder="кПа, см, %..."
                      value={editor.answer_unit}
                      onChange={(e) => setEditor({ ...editor, answer_unit: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="admin-solution-text" className="mb-1 block text-xs font-bold text-slate-700">
                    Текст решения
                  </label>
                  <textarea
                    id="admin-solution-text"
                    rows={3}
                    value={editor.solution_text}
                    onChange={(e) => setEditor({ ...editor, solution_text: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="admin-criteria-json" className="mb-1 block text-xs font-bold text-slate-700">
                    Критерии 2-й части (JSON)
                  </label>
                  <textarea
                    id="admin-criteria-json"
                    rows={2}
                    value={editor.criteriaJson}
                    onChange={(e) => setEditor({ ...editor, criteriaJson: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditor(null)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
                  >
                    Отмена
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow hover:bg-blue-700 disabled:opacity-50"
                  >
                    {saving ? 'Сохранение...' : 'Сохранить'}
                  </button>
                </div>
              </div>

              {/* Live <MathContent /> Preview Pane */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Живой предпросмотр KaTeX
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <MathContent
                    content={editor.condition_text || 'Введите текст условия для предпросмотра...'}
                    images={editor.imagesText
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean)}
                    className="text-sm"
                  />
                </div>
                {editor.solution_text && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div className="mb-1 text-xs font-bold text-slate-500">Решение:</div>
                    <MathContent content={editor.solution_text} className="text-xs" />
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
