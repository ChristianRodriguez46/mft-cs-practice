/**
 * Timer math for a 2-hour attempt. Every function takes times as
 * millisecond numbers from the caller's clock. Safe to import in the browser.
 */
import { DEADLINE_GRACE_MS, PACE_MS_PER_QUESTION, TEST_DURATION_MS, WARNING_MINUTES } from '../contracts.js';

const MS_PER_MINUTE = 60 * 1000;

/**
 * @param {number} startMs
 * @returns {number} deadline in ms
 */
export function deadlineFor(startMs) {
  return startMs + TEST_DURATION_MS;
}

/**
 * @param {number} deadlineMs
 * @param {number} nowMs
 * @returns {number} time left, never negative
 */
export function remainingMs(deadlineMs, nowMs) {
  return Math.max(0, deadlineMs - nowMs);
}

/**
 * True once the grace period after the deadline has passed; answers are refused from then on.
 * @param {number} deadlineMs
 * @param {number} nowMs
 * @returns {boolean}
 */
export function isLocked(deadlineMs, nowMs) {
  return nowMs > deadlineMs + DEADLINE_GRACE_MS;
}

/**
 * Warning thresholds crossed between two timer readings, largest first.
 * A threshold counts as crossed when the earlier reading was above it and
 * the later one is at or below it.
 * @param {number} prevRemainingMs
 * @param {number} currentRemainingMs
 * @returns {number[]} minutes from WARNING_MINUTES
 */
export function warningsCrossed(prevRemainingMs, currentRemainingMs) {
  return WARNING_MINUTES.filter((minutes) => {
    const thresholdMs = minutes * MS_PER_MINUTE;
    return prevRemainingMs > thresholdMs && currentRemainingMs <= thresholdMs;
  });
}

/**
 * Formats time left as H:MM:SS, rounding up to the whole second so the
 * clock reads 0:00:00 only when time is up.
 * @param {number} ms
 * @returns {string}
 */
export function formatClock(ms) {
  const totalSeconds = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Compares progress with the real test's pace (about 1:49 per question).
 * @param {number} answeredCount
 * @param {number} elapsedMs
 * @returns {{ expectedMs: number, aheadByMs: number }} aheadByMs > 0 means ahead of pace
 */
export function paceStatus(answeredCount, elapsedMs) {
  const expectedMs = Math.max(0, answeredCount) * PACE_MS_PER_QUESTION;
  return { expectedMs, aheadByMs: expectedMs - Math.max(0, elapsedMs) };
}

/**
 * Clamps a per-question time to [0, TEST_DURATION_MS].
 * @param {number} ms
 * @returns {number}
 */
export function clampItemTime(ms) {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(Math.max(0, Math.round(ms)), TEST_DURATION_MS);
}
