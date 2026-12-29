/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api/client';
import type { SubjectSlug, SubjectSpec, TopicNode } from '../types/api';

const FALLBACK_SUBJECTS: SubjectSpec[] = [
  {
    id: 1,
    slug: 'math_prof',
    title: 'Профильная математика',
    total_kim_tasks: 19,
    max_primary_score: 32,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 19 }, (_, idx) => {
      const kim = idx + 1;
      return {
        kim_number: kim,
        part: kim <= 12 ? 1 : 2,
        answer_type: kim <= 12 ? 'number' : 'extended',
        max_primary_score: kim <= 12 ? 1 : kim <= 16 ? 2 : 4,
      };
    }),
  },
  {
    id: 2,
    slug: 'physics',
    title: 'Физика',
    total_kim_tasks: 26,
    max_primary_score: 45,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 26 }, (_, idx) => {
      const kim = idx + 1;
      const isPart2 = kim >= 21;
      const seqUnordered = [5, 10, 15, 18].includes(kim);
      const seqOrdered = [6, 9, 14, 17].includes(kim);
      return {
        kim_number: kim,
        part: isPart2 ? 2 : 1,
        answer_type: isPart2
          ? 'extended'
          : seqUnordered
            ? 'seq_unordered'
            : seqOrdered
              ? 'seq_ordered'
              : 'number',
        max_primary_score: isPart2
          ? kim === 26
            ? 4
            : [22, 23].includes(kim)
              ? 2
              : 3
          : seqUnordered || seqOrdered
            ? 2
            : 1,
      };
    }),
  },
  {
    id: 3,
    slug: 'math_base',
    title: 'Математика (база)',
    total_kim_tasks: 21,
    max_primary_score: 21,
    default_duration_min: 180,
    scale_type: 'grade_5',
    kim_structure: Array.from({ length: 21 }, (_, idx) => {
      const kim = idx + 1;
      return {
        kim_number: kim,
        part: 1,
        answer_type: [2, 7, 14, 17].includes(kim)
          ? 'seq_ordered'
          : kim === 18
            ? 'seq_unordered'
            : 'number',
        max_primary_score: 1,
      };
    }),
  },
  {
    id: 4,
    slug: 'russian',
    title: 'Русский язык',
    total_kim_tasks: 27,
    max_primary_score: 50,
    default_duration_min: 210,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 27 }, (_, idx) => {
      const kim = idx + 1;
      if (kim === 27) {
        return { kim_number: 27, part: 2, answer_type: 'extended', max_primary_score: 22 };
      }
      if ([1, 5, 6, 7, 24, 25].includes(kim)) {
        return { kim_number: kim, part: 1, answer_type: 'text', max_primary_score: 1 };
      }
      if ([8, 22].includes(kim)) {
        return { kim_number: kim, part: 1, answer_type: 'seq_ordered', max_primary_score: 2 };
      }
      return { kim_number: kim, part: 1, answer_type: 'seq_unordered', max_primary_score: 1 };
    }),
  },
  {
    id: 5,
    slug: 'informatics',
    title: 'Информатика',
    total_kim_tasks: 27,
    max_primary_score: 29,
    default_duration_min: 235,
    scale_type: 'test_100',
    kim_structure: Array.from({ length: 27 }, (_, idx) => {
      const kim = idx + 1;
      if (kim === 2) {
        return { kim_number: 2, part: 1, answer_type: 'text', max_primary_score: 1 };
      }
      if ([17, 18, 20, 25].includes(kim)) {
        return { kim_number: kim, part: 1, answer_type: 'multi_number', max_primary_score: 1 };
      }
      if ([26, 27].includes(kim)) {
        return { kim_number: kim, part: 1, answer_type: 'multi_number', max_primary_score: 2 };
      }
      return { kim_number: kim, part: 1, answer_type: 'number', max_primary_score: 1 };
    }),
  },
];

interface SubjectsContextValue {
  subjects: SubjectSpec[];
  topicsBySubject: Record<string, TopicNode[]>;
  getSubjectSpec: (slug: SubjectSlug) => SubjectSpec;
  loadTopics: (slug: SubjectSlug) => Promise<TopicNode[]>;
}

const SubjectsContext = createContext<SubjectsContextValue | undefined>(undefined);

export function SubjectsProvider({ children }: { children: ReactNode }) {
  const [subjects, setSubjects] = useState<SubjectSpec[]>(FALLBACK_SUBJECTS);
  const [topicsBySubject, setTopicsBySubject] = useState<Record<string, TopicNode[]>>({});

  useEffect(() => {
    let active = true;
    api
      .getSubjects()
      .then((list) => {
        if (active && Array.isArray(list) && list.length > 0) {
          setSubjects(list);
        }
      })
      .catch(() => {
        // keep fallback subjects when offline/error
      });
    return () => {
      active = false;
    };
  }, []);

  const loadTopics = useCallback(async (slug: SubjectSlug): Promise<TopicNode[]> => {
    try {
      const list = await api.getTopics(slug);
      setTopicsBySubject((prev) => ({ ...prev, [slug]: list }));
      return list;
    } catch {
      return [];
    }
  }, []);

  const getSubjectSpec = useCallback(
    (slug: SubjectSlug): SubjectSpec => {
      return (
        subjects.find((s) => s.slug === slug) ??
        FALLBACK_SUBJECTS.find((s) => s.slug === slug) ??
        subjects[0] ??
        FALLBACK_SUBJECTS[0]
      );
    },
    [subjects],
  );

  const value = useMemo<SubjectsContextValue>(
    () => ({ subjects, topicsBySubject, getSubjectSpec, loadTopics }),
    [subjects, topicsBySubject, getSubjectSpec, loadTopics],
  );

  return <SubjectsContext.Provider value={value}>{children}</SubjectsContext.Provider>;
}

export function useSubjects(): SubjectsContextValue {
  const ctx = useContext(SubjectsContext);
  if (!ctx) {
    throw new Error('useSubjects must be used inside SubjectsProvider');
  }
  return ctx;
}
