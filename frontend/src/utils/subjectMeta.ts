import type { AnswerType, ScaleType, SubjectSlug, SubjectSpec } from '../types/api';

export interface SubjectTheme {
  accentBg: string;
  accentHover: string;
  accentSoftBg: string;
  accentSoftText: string;
  accentBorder: string;
  chipActive: string;
  badge: string;
}

export interface SubjectVisualMeta {
  shortTitle: string;
  symbol: string;
  description: string;
  colorVar: string;
  theme: SubjectTheme;
}

const DEFAULT_META: SubjectVisualMeta = {
  shortTitle: 'Предмет',
  symbol: '§',
  description: 'Задания открытого банка ФИПИ ЕГЭ-2026 с проверкой и разбором.',
  colorVar: 'var(--subject-math)',
  theme: {
    accentBg: 'bg-[#005BBF] dark:bg-[#8AB4F8]',
    accentHover: 'hover:bg-[#004899] dark:hover:bg-[#A6C8FF]',
    accentSoftBg: 'bg-[#D8E2FF]/60 dark:bg-[#004391]/40',
    accentSoftText: 'text-[#003E8A] dark:text-[#D8E2FF]',
    accentBorder: 'border-[#005BBF] dark:border-[#8AB4F8]',
    chipActive: 'bg-[#005BBF] text-white border-[#005BBF] dark:bg-[#8AB4F8] dark:text-[#002F65] dark:border-[#8AB4F8] shadow-sm',
    badge: 'bg-[#D8E2FF]/80 text-[#001A41] dark:bg-[#004391]/55 dark:text-[#D8E2FF]',
  },
};

export const SUBJECT_META_MAP: Record<string, SubjectVisualMeta> = {
  math_prof: {
    shortTitle: 'Профмат',
    symbol: '∑',
    description: 'От базовых вычислений до задач с развёрнутым доказательством.',
    colorVar: 'var(--subject-math)',
    theme: {
      accentBg: 'bg-[#005BBF] dark:bg-[#8AB4F8]',
      accentHover: 'hover:bg-[#004899] dark:hover:bg-[#A6C8FF]',
      accentSoftBg: 'bg-[#D8E2FF]/60 dark:bg-[#004391]/40',
      accentSoftText: 'text-[#003E8A] dark:text-[#D8E2FF]',
      accentBorder: 'border-[#005BBF] dark:border-[#8AB4F8]',
      chipActive: 'bg-[#005BBF] text-white border-[#005BBF] dark:bg-[#8AB4F8] dark:text-[#002F65] dark:border-[#8AB4F8] shadow-sm',
      badge: 'bg-[#D8E2FF]/85 text-[#001A41] dark:bg-[#004391]/55 dark:text-[#D8E2FF]',
    },
  },
  physics: {
    shortTitle: 'Физика',
    symbol: 'φ',
    description: 'Формулы, графики и последовательности с проверкой части балла.',
    colorVar: 'var(--subject-physics)',
    theme: {
      accentBg: 'bg-[#006C51] dark:bg-[#6DD5B5]',
      accentHover: 'hover:bg-[#005741] dark:hover:bg-[#8CE2C7]',
      accentSoftBg: 'bg-emerald-500/12 dark:bg-emerald-400/15',
      accentSoftText: 'text-[#00513C] dark:text-[#A6F2D9]',
      accentBorder: 'border-[#006C51] dark:border-[#6DD5B5]',
      chipActive: 'bg-[#006C51] text-white border-[#006C51] dark:bg-[#6DD5B5] dark:text-[#003828] dark:border-[#6DD5B5] shadow-sm',
      badge: 'bg-[#B8F0DD]/80 text-[#003828] dark:bg-[#00513C]/65 dark:text-[#A6F2D9]',
    },
  },
  math_base: {
    shortTitle: 'Мат. база',
    symbol: 'π',
    description: '21 практическая задача на уверенную оценку «4» или «5» в аттестат.',
    colorVar: 'var(--subject-math-base)',
    theme: {
      accentBg: 'bg-[#00677F] dark:bg-[#6BCBE6]',
      accentHover: 'hover:bg-[#005366] dark:hover:bg-[#8AD7EE]',
      accentSoftBg: 'bg-sky-500/12 dark:bg-sky-400/15',
      accentSoftText: 'text-[#004E61] dark:text-[#B4ECFA]',
      accentBorder: 'border-[#00677F] dark:border-[#6BCBE6]',
      chipActive: 'bg-[#00677F] text-white border-[#00677F] dark:bg-[#6BCBE6] dark:text-[#003543] dark:border-[#6BCBE6] shadow-sm',
      badge: 'bg-[#C4ECF7]/85 text-[#003543] dark:bg-[#004E61]/65 dark:text-[#B4ECFA]',
    },
  },
  russian: {
    shortTitle: 'Русский',
    symbol: 'Ая',
    description: 'Орфография, пунктуация, анализ текста и сочинение по критериям К1–К10.',
    colorVar: 'var(--subject-russian)',
    theme: {
      accentBg: 'bg-[#A8324A] dark:bg-[#F29BAE]',
      accentHover: 'hover:bg-[#8B273B] dark:hover:bg-[#F7B6C5]',
      accentSoftBg: 'bg-rose-500/12 dark:bg-rose-400/15',
      accentSoftText: 'text-[#842036] dark:text-[#FFD9E1]',
      accentBorder: 'border-[#A8324A] dark:border-[#F29BAE]',
      chipActive: 'bg-[#A8324A] text-white border-[#A8324A] dark:bg-[#F29BAE] dark:text-[#4D0B1D] dark:border-[#F29BAE] shadow-sm',
      badge: 'bg-[#FFD9E1]/85 text-[#520D20] dark:bg-[#7A1E34]/65 dark:text-[#FFD9E1]',
    },
  },
  informatics: {
    shortTitle: 'Информатика',
    symbol: '{}',
    description: 'КЕГЭ с автопроверкой всех 27 заданий и локальными файлами данных.',
    colorVar: 'var(--subject-informatics)',
    theme: {
      accentBg: 'bg-[#4F46E5] dark:bg-[#A5B4FC]',
      accentHover: 'hover:bg-[#4338CA] dark:hover:bg-[#C0CBFE]',
      accentSoftBg: 'bg-indigo-500/12 dark:bg-indigo-400/15',
      accentSoftText: 'text-[#3730A3] dark:text-[#DCE2FF]',
      accentBorder: 'border-[#4F46E5] dark:border-[#A5B4FC]',
      chipActive: 'bg-[#4F46E5] text-white border-[#4F46E5] dark:bg-[#A5B4FC] dark:text-[#1E1B4B] dark:border-[#A5B4FC] shadow-sm',
      badge: 'bg-[#E0E4FF]/85 text-[#251E78] dark:bg-[#3730A3]/60 dark:text-[#E0E4FF]',
    },
  },
};

export function getSubjectMeta(slug: SubjectSlug): SubjectVisualMeta {
  return SUBJECT_META_MAP[slug] ?? DEFAULT_META;
}

export function isGrade5Scale(specOrSlug: SubjectSpec | SubjectSlug | undefined): boolean {
  if (!specOrSlug) return false;
  if (typeof specOrSlug === 'string') {
    return specOrSlug === 'math_base';
  }
  return specOrSlug.scale_type === 'grade_5' || specOrSlug.slug === 'math_base';
}

export function formatConvertedScore(
  score: number | null | undefined,
  scaleType: ScaleType = 'test_100',
): string {
  if (score === null || score === undefined) return '—';
  return scaleType === 'grade_5' ? `Оценка ${score}` : `${score} б.`;
}

export function pluralizeSubjects(n: number): string {
  const abs = Math.abs(n) % 100;
  const mod10 = abs % 10;
  if (abs > 10 && abs < 20) return `${n} предметов`;
  if (mod10 === 1) return `${n} предмет`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} предмета`;
  return `${n} предметов`;
}

export function getAnswerPlaceholder(answerType: AnswerType): string {
  switch (answerType) {
    case 'text':
      return 'Ответ: слово без пробелов...';
    case 'multi_number':
      return 'Ответ: числа через пробел...';
    case 'seq_ordered':
    case 'seq_unordered':
      return 'Ответ: цифры без пробелов...';
    default:
      return 'Введите ответ...';
  }
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}
