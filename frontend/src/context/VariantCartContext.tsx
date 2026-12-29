/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SubjectSlug, TaskBankItem } from '../types/api';

const CART_STORAGE_KEY = 'ege_variant_cart_v1';
const SUBJECT_STORAGE_KEY = 'ege_active_subject_v1';

type CartState = Record<string, TaskBankItem[]>;

function loadInitialCart(): CartState {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const result: CartState = {};
        for (const [slug, list] of Object.entries(parsed)) {
          if (Array.isArray(list)) {
            result[slug] = list as TaskBankItem[];
          }
        }
        return result;
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return {};
}

function loadInitialSubject(): SubjectSlug {
  try {
    const raw = localStorage.getItem(SUBJECT_STORAGE_KEY);
    if (raw && raw.trim().length > 0) {
      return raw.trim();
    }
  } catch {
    // ignore
  }
  return 'math_prof';
}

interface VariantCartContextValue {
  activeSubject: SubjectSlug;
  setActiveSubject: (slug: SubjectSlug) => void;
  cartBySubject: CartState;
  getTasks: (slug: SubjectSlug) => TaskBankItem[];
  hasTask: (taskId: number, slug: SubjectSlug) => boolean;
  toggleTask: (task: TaskBankItem) => void;
  removeTask: (taskId: number, slug: SubjectSlug) => void;
  replaceTask: (oldTaskId: number, newTask: TaskBankItem, slug: SubjectSlug) => void;
  moveTask: (index: number, direction: 'up' | 'down', slug: SubjectSlug) => void;
  setSubjectTasks: (tasks: TaskBankItem[], slug: SubjectSlug) => void;
  clearSubjectCart: (slug: SubjectSlug) => void;
}

const VariantCartContext = createContext<VariantCartContextValue | undefined>(undefined);

export function VariantCartProvider({ children }: { children: ReactNode }) {
  const [activeSubject, setActiveSubjectState] = useState<SubjectSlug>(loadInitialSubject);
  const [cartBySubject, setCartBySubject] = useState<CartState>(loadInitialCart);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartBySubject));
    } catch {
      // ignore storage errors
    }
  }, [cartBySubject]);

  const setActiveSubject = useCallback((slug: SubjectSlug) => {
    setActiveSubjectState(slug);
    try {
      localStorage.setItem(SUBJECT_STORAGE_KEY, slug);
    } catch {
      // ignore
    }
  }, []);

  const getTasks = useCallback((slug: SubjectSlug) => cartBySubject[slug] ?? [], [cartBySubject]);

  const hasTask = useCallback(
    (taskId: number, slug: SubjectSlug) => (cartBySubject[slug] ?? []).some((t) => t.id === taskId),
    [cartBySubject],
  );

  const toggleTask = useCallback((task: TaskBankItem) => {
    const slug = task.subject_slug;
    setCartBySubject((prev) => {
      const current = prev[slug] ?? [];
      const exists = current.some((t) => t.id === task.id);
      return {
        ...prev,
        [slug]: exists ? current.filter((t) => t.id !== task.id) : [...current, task],
      };
    });
  }, []);

  const removeTask = useCallback((taskId: number, slug: SubjectSlug) => {
    setCartBySubject((prev) => ({
      ...prev,
      [slug]: (prev[slug] ?? []).filter((t) => t.id !== taskId),
    }));
  }, []);

  const replaceTask = useCallback((oldTaskId: number, newTask: TaskBankItem, slug: SubjectSlug) => {
    setCartBySubject((prev) => ({
      ...prev,
      [slug]: (prev[slug] ?? []).map((t) => (t.id === oldTaskId ? newTask : t)),
    }));
  }, []);

  const moveTask = useCallback((index: number, direction: 'up' | 'down', slug: SubjectSlug) => {
    setCartBySubject((prev) => {
      const list = [...(prev[slug] ?? [])];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || index >= list.length || targetIndex < 0 || targetIndex >= list.length) {
        return prev;
      }
      const [item] = list.splice(index, 1);
      list.splice(targetIndex, 0, item);
      return { ...prev, [slug]: list };
    });
  }, []);

  const setSubjectTasks = useCallback((tasks: TaskBankItem[], slug: SubjectSlug) => {
    const seen = new Set<number>();
    const unique = tasks.filter((t) => {
      if (seen.has(t.id)) {
        return false;
      }
      seen.add(t.id);
      return true;
    });
    setCartBySubject((prev) => ({ ...prev, [slug]: unique }));
  }, []);

  const clearSubjectCart = useCallback((slug: SubjectSlug) => {
    setCartBySubject((prev) => ({ ...prev, [slug]: [] }));
  }, []);

  const value = useMemo<VariantCartContextValue>(
    () => ({
      activeSubject,
      setActiveSubject,
      cartBySubject,
      getTasks,
      hasTask,
      toggleTask,
      removeTask,
      replaceTask,
      moveTask,
      setSubjectTasks,
      clearSubjectCart,
    }),
    [
      activeSubject,
      setActiveSubject,
      cartBySubject,
      getTasks,
      hasTask,
      toggleTask,
      removeTask,
      replaceTask,
      moveTask,
      setSubjectTasks,
      clearSubjectCart,
    ],
  );

  return <VariantCartContext.Provider value={value}>{children}</VariantCartContext.Provider>;
}

export function useVariantCart(): VariantCartContextValue {
  const ctx = useContext(VariantCartContext);
  if (!ctx) {
    throw new Error('useVariantCart must be used inside VariantCartProvider');
  }
  return ctx;
}
