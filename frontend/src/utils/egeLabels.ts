import type { AnswerType, DifficultyLevel, SubjectSlug, TopicNode } from '../types/api';

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  basic: 'Базовый',
  medium: 'Повышенный',
  high: 'Высокий',
};

export const DIFFICULTY_BADGE_CLASSES: Record<DifficultyLevel, string> = {
  basic: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  high: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const ANSWER_TYPE_LABELS: Record<AnswerType, string> = {
  number: 'Краткий ответ (число)',
  seq_ordered: 'Упорядоченная последовательность цифр',
  seq_unordered: 'Множественный выбор цифр',
  extended: 'Развёрнутый ответ (2-я часть)',
};

export interface FlattenedTopicOption {
  id: number;
  kes_code: string;
  title: string;
  depth: number;
}

export function flattenTopics(nodes: TopicNode[], depth = 0): FlattenedTopicOption[] {
  const result: FlattenedTopicOption[] = [];
  for (const node of nodes) {
    result.push({
      id: node.id,
      kes_code: node.kes_code,
      title: node.title,
      depth,
    });
    if (Array.isArray(node.children) && node.children.length > 0) {
      result.push(...flattenTopics(node.children, depth + 1));
    }
  }
  return result;
}

export function pluralizePoints(n: number): string {
  const abs = Math.abs(n) % 100;
  const mod10 = abs % 10;
  if (abs > 10 && abs < 20) return `${n} баллов`;
  if (mod10 === 1) return `${n} балл`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} балла`;
  return `${n} баллов`;
}

export function pluralizeTasks(n: number): string {
  const abs = Math.abs(n) % 100;
  const mod10 = abs % 10;
  if (abs > 10 && abs < 20) return `${n} задач`;
  if (mod10 === 1) return `${n} задача`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} задачи`;
  return `${n} задач`;
}

export function getSubjectTheme(slug: SubjectSlug) {
  if (slug === 'physics') {
    return {
      accentBg: 'bg-emerald-600',
      accentHover: 'hover:bg-emerald-700',
      accentSoftBg: 'bg-emerald-50',
      accentSoftText: 'text-emerald-800',
      accentBorder: 'border-emerald-600',
      chipActive: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
      badge: 'bg-emerald-100 text-emerald-800',
      gradient: 'from-emerald-600 to-indigo-700',
    };
  }
  return {
    accentBg: 'bg-blue-600',
    accentHover: 'hover:bg-blue-700',
    accentSoftBg: 'bg-blue-50',
    accentSoftText: 'text-blue-800',
    accentBorder: 'border-blue-600',
    chipActive: 'bg-blue-600 text-white border-blue-600 shadow-sm',
    badge: 'bg-blue-100 text-blue-800',
    gradient: 'from-blue-600 to-indigo-700',
  };
}
