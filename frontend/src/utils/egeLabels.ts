import type { AnswerType, DifficultyLevel, SubjectSlug, TopicNode } from '../types/api';
import { getSubjectMeta } from './subjectMeta';

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  basic: 'Базовый',
  medium: 'Повышенный',
  high: 'Высокий',
};

export const DIFFICULTY_BADGE_CLASSES: Record<DifficultyLevel, string> = {
  basic:
    'bg-emerald-500/10 text-emerald-800 border-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-200 dark:border-emerald-400/30',
  medium:
    'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:bg-amber-400/15 dark:text-amber-200 dark:border-amber-400/30',
  high:
    'bg-rose-500/10 text-rose-800 border-rose-500/25 dark:bg-rose-400/15 dark:text-rose-200 dark:border-rose-400/30',
};

export const ANSWER_TYPE_LABELS: Record<AnswerType, string> = {
  number: 'Краткий ответ (число)',
  seq_ordered: 'Упорядоченная последовательность цифр',
  seq_unordered: 'Множественный выбор цифр',
  text: 'Слово или буквенная строка',
  multi_number: 'Несколько чисел через пробел',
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
  return getSubjectMeta(slug).theme;
}
