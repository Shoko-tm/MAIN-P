import type {
  AttemptStatus,
  ExamSummaryStats,
  ScoreHistoryPoint,
  SubjectSlug,
} from '../types/api';

export const ATTEMPT_JOURNAL_KEY = 'ege_attempt_journal_v1';
export const MAX_JOURNAL_ENTRIES = 50;

export interface AttemptJournalEntry {
  attempt_id: number;
  attempt_token?: string;
  variant_share_code: string;
  variant_title: string;
  subject_slug: SubjectSlug;
  is_full_kim: boolean;
  status: AttemptStatus | string;
  primary_score: number;
  max_primary_score: number;
  test_score_100: number | null;
  started_at: string;
  finished_at: string | null;
}

function isValidEntry(raw: unknown): raw is AttemptJournalEntry {
  if (typeof raw !== 'object' || raw === null) return false;
  const item = raw as Record<string, unknown>;
  return (
    Number.isInteger(item.attempt_id) &&
    typeof item.variant_share_code === 'string' &&
    typeof item.variant_title === 'string' &&
    typeof item.subject_slug === 'string' &&
    item.subject_slug.trim().length > 0 &&
    typeof item.status === 'string' &&
    typeof item.primary_score === 'number' &&
    typeof item.max_primary_score === 'number' &&
    typeof item.started_at === 'string'
  );
}

function timestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? 0 : ms;
}

function byStartedDesc(a: AttemptJournalEntry, b: AttemptJournalEntry): number {
  const diff = timestampMs(b.started_at) - timestampMs(a.started_at);
  return diff !== 0 ? diff : b.attempt_id - a.attempt_id;
}

export function readAttemptJournal(): AttemptJournalEntry[] {
  try {
    const raw = localStorage.getItem(ATTEMPT_JOURNAL_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries = parsed.filter(isValidEntry);
    entries.sort(byStartedDesc);
    return entries.slice(0, MAX_JOURNAL_ENTRIES);
  } catch {
    return [];
  }
}

export function getAttemptJournalEntry(attemptId: number): AttemptJournalEntry | undefined {
  return readAttemptJournal().find((entry) => entry.attempt_id === attemptId);
}

export function upsertAttemptJournalEntry(entry: AttemptJournalEntry): void {
  try {
    const others = readAttemptJournal().filter((item) => item.attempt_id !== entry.attempt_id);
    const next = [entry, ...others].sort(byStartedDesc).slice(0, MAX_JOURNAL_ENTRIES);
    localStorage.setItem(ATTEMPT_JOURNAL_KEY, JSON.stringify(next));
  } catch {
    // Quota or disabled storage never blocks an exam attempt.
  }
}

export function getStoredAttemptToken(attemptId: number): string | undefined {
  try {
    const direct = localStorage.getItem(`ege_attempt_token_${attemptId}`);
    if (direct) return direct;
  } catch {
    // fall through to journal
  }
  const journalToken = getAttemptJournalEntry(attemptId)?.attempt_token;
  return journalToken || undefined;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeDurationMinutes(
  startedAt: string,
  finishedAt: string | null | undefined,
): number | null {
  if (!finishedAt) return null;
  const startMs = Date.parse(startedAt);
  const finishMs = Date.parse(finishedAt);
  if (Number.isNaN(startMs) || Number.isNaN(finishMs)) return null;
  const minutes = (finishMs - startMs) / 60000;
  if (minutes < 0) return null;
  return round1(minutes);
}

function computeSummaryFromAttempts(
  records: Array<{
    status: string;
    started_at: string;
    finished_at: string | null;
    primary_score: number;
    max_primary_score: number;
    test_score_100: number | null;
    is_full_kim: boolean;
  }>,
): ExamSummaryStats {
  const completed = records.filter((r) => r.status === 'completed');
  const unfinished = records.filter((r) => r.status !== 'completed');
  const chrono = [...completed].sort((a, b) => {
    const fa = timestampMs(a.finished_at || a.started_at);
    const fb = timestampMs(b.finished_at || b.started_at);
    if (fa !== fb) return fa - fb;
    return timestampMs(a.started_at) - timestampMs(b.started_at);
  });

  const testScores = chrono
    .map((r) => r.test_score_100)
    .filter((score): score is number => score !== null);
  const primaryPcts = chrono
    .filter((r) => r.max_primary_score > 0)
    .map((r) => (r.primary_score / r.max_primary_score) * 100);
  const durations = chrono
    .map((r) => computeDurationMinutes(r.started_at, r.finished_at))
    .filter((value): value is number => value !== null);

  return {
    completed_attempts: completed.length,
    unfinished_attempts: unfinished.length,
    full_kim_completed: completed.filter((r) => r.is_full_kim).length,
    avg_test_score: testScores.length > 0 ? round1(testScores.reduce((a, b) => a + b, 0) / testScores.length) : null,
    best_test_score: testScores.length > 0 ? Math.max(...testScores) : null,
    last_test_score: testScores.length > 0 ? testScores[testScores.length - 1] : null,
    test_score_delta:
      testScores.length >= 2 ? testScores[testScores.length - 1] - testScores[0] : null,
    avg_primary_pct:
      primaryPcts.length > 0
        ? round1(primaryPcts.reduce((a, b) => a + b, 0) / primaryPcts.length)
        : null,
    avg_duration_min:
      durations.length > 0
        ? round1(durations.reduce((a, b) => a + b, 0) / durations.length)
        : null,
  };
}

export function computeExamSummaryFromRecords(records: AttemptJournalEntry[]): ExamSummaryStats {
  return computeSummaryFromAttempts(records);
}

export function computeScoreHistoryFromRecords(records: AttemptJournalEntry[]): ScoreHistoryPoint[] {
  const completed = records.filter((r) => r.status === 'completed');
  const chrono = [...completed].sort((a, b) => {
    const fa = timestampMs(a.finished_at || a.started_at);
    const fb = timestampMs(b.finished_at || b.started_at);
    if (fa !== fb) return fa - fb;
    const sa = timestampMs(a.started_at) - timestampMs(b.started_at);
    return sa !== 0 ? sa : a.attempt_id - b.attempt_id;
  });

  return chrono.slice(-30).map((r) => ({
    attempt_id: r.attempt_id,
    variant_share_code: r.variant_share_code,
    variant_title: r.variant_title,
    is_full_kim: r.is_full_kim,
    primary_score: r.primary_score,
    max_primary_score: r.max_primary_score,
    test_score_100: r.test_score_100,
    finished_at: r.finished_at,
    duration_min: computeDurationMinutes(r.started_at, r.finished_at),
  }));
}
