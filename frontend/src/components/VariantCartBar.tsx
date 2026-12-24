import { useNavigate } from 'react-router-dom';
import { ArrowRight, Layers, Trash2 } from 'lucide-react';
import { useVariantCart } from '../context/VariantCartContext';
import type { SubjectSlug } from '../types/api';
import { pluralizePoints, pluralizeTasks } from '../utils/egeLabels';

export function VariantCartBar({ subject }: { subject: SubjectSlug }) {
  const { getTasks, clearSubjectCart, setActiveSubject } = useVariantCart();
  const navigate = useNavigate();

  const tasks = getTasks(subject);
  if (tasks.length === 0) {
    return null;
  }

  const totalScore = tasks.reduce((acc, t) => acc + (t.max_primary_score || 1), 0);

  const handleOpenBuilder = () => {
    setActiveSubject(subject);
    navigate(`/builder?subject=${subject}`);
  };

  return (
    <div
      role="region"
      aria-label="Корзина варианта"
      className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-3xl px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700 bg-slate-900/95 px-5 py-3.5 text-white shadow-2xl backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">
              В варианте: {tasks.length} ({pluralizeTasks(tasks.length)})
            </div>
            <div className="text-xs text-slate-300">Максимум: {pluralizePoints(totalScore)}</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => clearSubjectCart(subject)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Очистить</span>
          </button>
          <button
            type="button"
            onClick={handleOpenBuilder}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-blue-500"
          >
            <span>Открыть в конструкторе</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
