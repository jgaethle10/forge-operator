import assert from 'node:assert/strict';
import test from 'node:test';
import { createPuzzle, evaluatePlan, isUtcDay, scorePlan, solvePuzzle } from './engine.ts';

void test('generates deterministic, solvable daily puzzles for two years', () => {
  const start = new Date('2026-12-01T00:00:00.000Z');
  for (let offset = 0; offset < 730; offset += 1) {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + offset);
    const day = date.toISOString().slice(0, 10);
    const first = createPuzzle(day);
    const second = createPuzzle(day);
    assert.deepEqual(first, second);
    const solution = solvePuzzle(first);
    assert.ok(solution.feasiblePlans >= 1);
    assert.equal(evaluatePlan(first, solution.ids).people, solution.people);
  }
});

void test('rejects malformed selections', () => {
  const puzzle = createPuzzle('2026-12-05');
  assert.equal(evaluatePlan(puzzle, [1, 1, 2]).valid, false);
  assert.equal(evaluatePlan(puzzle, [0, 1]).valid, false);
  assert.equal(evaluatePlan(puzzle, [0, 1, 99]).valid, false);
});

void test('validates UTC days and bounds scoring', () => {
  assert.equal(isUtcDay('2026-12-05'), true);
  assert.equal(isUtcDay('2026-02-30'), false);
  assert.equal(scorePlan(20, 20), 1150);
  assert.equal(scorePlan(0, 20), 0);
});
