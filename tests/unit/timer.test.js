import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEADLINE_GRACE_MS, FULL_EXAM_SIZE, PACE_MS_PER_QUESTION, TEST_DURATION_MS } from '../../server/contracts.js';
import {
  clampItemTime, deadlineFor, durationFor, formatClock, isLocked, paceStatus, remainingMs, warningsCrossed,
} from '../../server/core/timer.js';

const MIN = 60_000;

test('a full exam gets two hours; remaining never goes negative', () => {
  const start = 1_700_000_000_000;
  const deadline = deadlineFor(start, FULL_EXAM_SIZE);
  assert.equal(deadline - start, TEST_DURATION_MS);
  assert.equal(remainingMs(deadline, start), TEST_DURATION_MS);
  assert.equal(remainingMs(deadline, deadline + 5_000), 0);
});

test('shorter tests get the real pace, rounded up to a whole minute', () => {
  assert.equal(durationFor(1), 2 * MIN);
  assert.equal(durationFor(5), 10 * MIN);
  assert.equal(durationFor(10), 19 * MIN);
  assert.equal(durationFor(20), 37 * MIN);
  assert.equal(durationFor(FULL_EXAM_SIZE), TEST_DURATION_MS);
  assert.equal(durationFor(500), TEST_DURATION_MS);
  assert.equal(durationFor(0), TEST_DURATION_MS);
});

test('locked only after deadline plus grace', () => {
  const deadline = 10 * MIN;
  assert.equal(isLocked(deadline, deadline), false);
  assert.equal(isLocked(deadline, deadline + DEADLINE_GRACE_MS), false);
  assert.equal(isLocked(deadline, deadline + DEADLINE_GRACE_MS + 1), true);
});

test('warnings fire once when a threshold is crossed', () => {
  assert.deepEqual(warningsCrossed(30 * MIN + 1, 30 * MIN), [30]);
  assert.deepEqual(warningsCrossed(30 * MIN, 30 * MIN - 1000), []);
  assert.deepEqual(warningsCrossed(40 * MIN, 39 * MIN), []);
});

test('one tick can cross two thresholds (for example after the tab slept)', () => {
  assert.deepEqual(warningsCrossed(11 * MIN, 4 * MIN), [10, 5]);
  assert.deepEqual(warningsCrossed(TEST_DURATION_MS, 0), [30, 10, 5]);
});

test('clock formats H:MM:SS and rounds up to the second', () => {
  assert.equal(formatClock(TEST_DURATION_MS), '2:00:00');
  assert.equal(formatClock(TEST_DURATION_MS - 1000), '1:59:59');
  assert.equal(formatClock(TEST_DURATION_MS - 1), '2:00:00');
  assert.equal(formatClock(4 * MIN + 5000), '0:04:05');
  assert.equal(formatClock(1), '0:00:01');
  assert.equal(formatClock(0), '0:00:00');
  assert.equal(formatClock(-500), '0:00:00');
  assert.equal(formatClock(Number.NaN), '0:00:00');
});

test('pace compares answered questions with 1:49 each', () => {
  assert.deepEqual(paceStatus(0, 0), { expectedMs: 0, aheadByMs: 0 });
  const status = paceStatus(10, 15 * MIN);
  assert.equal(status.expectedMs, 10 * PACE_MS_PER_QUESTION);
  assert.equal(status.aheadByMs, 10 * PACE_MS_PER_QUESTION - 15 * MIN);
  assert.ok(status.aheadByMs > 0);
  assert.ok(paceStatus(2, 10 * MIN).aheadByMs < 0);
});

test('item time is clamped to the test length', () => {
  assert.equal(clampItemTime(-5), 0);
  assert.equal(clampItemTime(12_345), 12_345);
  assert.equal(clampItemTime(TEST_DURATION_MS * 3), TEST_DURATION_MS);
  assert.equal(clampItemTime(Number.POSITIVE_INFINITY), 0);
  assert.equal(clampItemTime(Number.NaN), 0);
});
