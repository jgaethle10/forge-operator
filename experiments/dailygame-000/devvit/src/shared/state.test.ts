import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyStats, recordDailyResult, type DailyResult } from './state.ts';

const result = (day: string, perfect = false): DailyResult => ({
  day,
  ids: [0, 1, 2],
  evaluation: { valid: true, cost: 8, power: 9, water: 10, people: 20 },
  optimum: perfect ? 20 : 24,
  score: perfect ? 1150 : 917,
  perfect,
});

void test('tracks consecutive UTC streaks and perfect days', () => {
  let stats = recordDailyResult(emptyStats(), result('2026-12-04'));
  stats = recordDailyResult(stats, result('2026-12-05', true));
  assert.deepEqual(stats, {
    lastPlayedDay: '2026-12-05',
    streak: 2,
    bestStreak: 2,
    totalPlayed: 2,
    totalPerfect: 1,
  });
});

void test('is idempotent for the same daily result and resets after a gap', () => {
  const first = recordDailyResult(emptyStats(), result('2026-12-01'));
  assert.deepEqual(recordDailyResult(first, result('2026-12-01', true)), first);
  const afterGap = recordDailyResult(first, result('2026-12-03'));
  assert.equal(afterGap.streak, 1);
  assert.equal(afterGap.totalPlayed, 2);
});
