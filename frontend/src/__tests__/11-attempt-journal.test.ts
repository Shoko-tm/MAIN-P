import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeExamSummaryFromRecords,
  computeScoreHistoryFromRecords,
  getStoredAttemptToken,
  readAttemptJournal,
  upsertAttemptJournalEntry,
} from '../utils/attemptJournal';
import type { AttemptJournalEntry } from '../utils/attemptJournal';

function makeEntry(overrides: Partial<AttemptJournalEntry> = {}): AttemptJournalEntry {
  return {
    attempt_id: 1,
    attempt_token: 'tok-1',
    variant_share_code: 'ABC123',
    variant_title: 'Пробник 1',
    subject_slug: 'math_prof',
    is_full_kim: true,
    status: 'completed',
    primary_score: 10,
    max_primary_score: 32,
    test_score_100: 58,
    started_at: '2026-12-01T10:00:00Z',
    finished_at: '2026-12-01T12:00:00Z',
    ...overrides,
  };
}

describe('Spec 11: local attempt journal and guest exam summary helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('upserts by attempt_id, orders newest started first and caps journal at 50 items', () => {
    for (let i = 1; i <= 55; i += 1) {
      upsertAttemptJournalEntry(
        makeEntry({
          attempt_id: i,
          started_at: `2026-12-01T10:${String(i).padStart(2, '0')}:00Z`,
        }),
      );
    }
    upsertAttemptJournalEntry(
      makeEntry({ attempt_id: 55, status: 'completed', primary_score: 30, test_score_100: 96 }),
    );

    const items = readAttemptJournal();
    expect(items).toHaveLength(50);
    expect(items.filter((i) => i.attempt_id === 55)).toHaveLength(1);
    expect(items.find((i) => i.attempt_id === 55)?.test_score_100).toBe(96);
    // Oldest started records are evicted first.
    expect(items.some((i) => i.attempt_id === 1)).toBe(false);
  });

  it('survives corrupt localStorage values and reads attempt tokens with fallback', () => {
    localStorage.setItem('ege_attempt_journal_v1', '{broken json');
    expect(readAttemptJournal()).toEqual([]);

    upsertAttemptJournalEntry(makeEntry({ attempt_id: 77, attempt_token: 'journal-token' }));
    expect(getStoredAttemptToken(77)).toBe('journal-token');

    localStorage.setItem('ege_attempt_token_77', 'direct-token');
    expect(getStoredAttemptToken(77)).toBe('direct-token');
  });

  it('computes guest exam summary and chronological score history with backend rules', () => {
    const records: AttemptJournalEntry[] = [
      makeEntry({
        attempt_id: 3,
        started_at: '2026-12-03T10:00:00Z',
        finished_at: '2026-12-03T11:00:00Z',
        primary_score: 16,
        max_primary_score: 32,
        test_score_100: null,
        is_full_kim: false,
      }),
      makeEntry({
        attempt_id: 1,
        started_at: '2026-12-01T10:00:00Z',
        finished_at: '2026-12-01T12:00:00Z',
        primary_score: 0,
        test_score_100: 0,
      }),
      makeEntry({
        attempt_id: 2,
        started_at: '2026-12-02T10:00:00Z',
        finished_at: '2026-12-02T13:20:00Z',
        primary_score: 32,
        test_score_100: 100,
      }),
      makeEntry({
        attempt_id: 4,
        status: 'in_progress',
        finished_at: null,
        test_score_100: null,
        started_at: '2026-12-04T10:00:00Z',
      }),
    ];

    const summary = computeExamSummaryFromRecords(records);
    expect(summary.completed_attempts).toBe(3);
    expect(summary.unfinished_attempts).toBe(1);
    expect(summary.full_kim_completed).toBe(2);
    expect(summary.avg_test_score).toBe(50);
    expect(summary.best_test_score).toBe(100);
    expect(summary.last_test_score).toBe(100);
    expect(summary.test_score_delta).toBe(100);
    expect(summary.avg_duration_min).toBe(126.7); // (120 + 200 + 60) / 3 = 126.666...
    expect(summary.avg_primary_pct).toBe(50); // (50% + 0% + 100%) / 3

    const points = computeScoreHistoryFromRecords(records);
    expect(points.map((p) => p.attempt_id)).toEqual([1, 2, 3]);
  });

  it('returns null averages and zero counts for empty records', () => {
    const summary = computeExamSummaryFromRecords([]);
    expect(summary.completed_attempts).toBe(0);
    expect(summary.avg_test_score).toBeNull();
    expect(summary.test_score_delta).toBeNull();
    expect(summary.avg_primary_pct).toBeNull();
    expect(summary.avg_duration_min).toBeNull();
    expect(computeScoreHistoryFromRecords([])).toEqual([]);
  });
});
