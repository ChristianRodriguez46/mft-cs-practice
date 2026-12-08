import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_AREAS, INDICATORS, TEST_DURATION_MS } from '../../server/contracts.js';
import { scoreAttempt } from '../../server/core/score.js';

/** @typedef {import('../../server/contracts.js').ContentArea} ContentArea */

/**
 * @param {ContentArea} area
 * @param {boolean} isCorrect
 */
const item = (area, isCorrect) => ({ content_area: area, isCorrect, timeMs: 1000 });

test('an empty attempt lists all areas and indicators with zeros', () => {
  const summary = scoreAttempt([], 0, 0);
  assert.equal(summary.total, 0);
  assert.equal(summary.percent, 0);
  assert.deepEqual(summary.byArea.map((a) => a.area), [...CONTENT_AREAS]);
  assert.deepEqual(summary.byIndicator.map((i) => i.indicator), Object.keys(INDICATORS));
  assert.ok(summary.byArea.every((a) => a.total === 0 && a.correct === 0));
});

test('totals, areas, indicators and percent with one decimal', () => {
  const summary = scoreAttempt([
    item('Programming', true),
    item('Programming', false),
    item('Software Engineering', true),
    item('Discrete Structures', true),
    item('Other Topics', false),
    item('Information Management', true),
  ], 1_000, 61_000);
  assert.equal(summary.correct, 4);
  assert.equal(summary.total, 6);
  assert.equal(summary.percent, 66.7);
  assert.equal(summary.timeUsedMs, 60_000);
  assert.deepEqual(summary.byArea.find((a) => a.area === 'Programming'), { area: 'Programming', correct: 1, total: 2 });
  assert.deepEqual(summary.byArea.find((a) => a.area === 'Systems'), { area: 'Systems', correct: 0, total: 0 });
  assert.deepEqual(summary.byIndicator, [
    { indicator: 'Programming and Software Engineering', correct: 2, total: 3 },
    { indicator: 'Discrete Structures and Algorithms', correct: 1, total: 1 },
    { indicator: 'Systems (architecture, OS, networking, database)', correct: 1, total: 1 },
  ]);
});

test('percent rounds to one decimal', () => {
  const items = [item('Systems', true), item('Systems', false), item('Systems', false)];
  assert.equal(scoreAttempt(items, 0, 1).percent, 33.3);
});

test('time used is capped at the test length and never negative', () => {
  assert.equal(scoreAttempt([], 0, TEST_DURATION_MS + 90_000).timeUsedMs, TEST_DURATION_MS);
  assert.equal(scoreAttempt([], 5_000, 1_000).timeUsedMs, 0);
});

test('an unknown area throws', () => {
  assert.throws(() => scoreAttempt([item(/** @type {ContentArea} */ ('Biology'), true)], 0, 1), RangeError);
});
