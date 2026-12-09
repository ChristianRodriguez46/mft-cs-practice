/**
 * Score summary for a submitted attempt.
 */
import { CONTENT_AREAS, INDICATORS, TEST_DURATION_MS } from '../contracts.js';

/** @typedef {import('../contracts.js').ContentArea} ContentArea */
/** @typedef {import('../contracts.js').ScoreSummary} ScoreSummary */

/**
 * @typedef {object} ScoredItem
 * @property {ContentArea} content_area
 * @property {boolean} isCorrect
 * @property {number} timeMs
 */

/**
 * @param {readonly ScoredItem[]} items
 * @param {number} startedAtMs
 * @param {number} submittedAtMs
 * @param {number} [maxMs]  the test's time limit; time used never exceeds it
 * @returns {ScoreSummary}
 */
export function scoreAttempt(items, startedAtMs, submittedAtMs, maxMs = TEST_DURATION_MS) {
  /** @type {Map<ContentArea, { correct: number, total: number }>} */
  const byArea = new Map(CONTENT_AREAS.map((area) => [/** @type {ContentArea} */ (area), { correct: 0, total: 0 }]));
  let correct = 0;
  for (const item of items) {
    const tally = byArea.get(item.content_area);
    if (!tally) throw new RangeError(`unknown content area: ${String(item.content_area).slice(0, 40)}`);
    tally.total += 1;
    if (item.isCorrect) {
      tally.correct += 1;
      correct += 1;
    }
  }
  const total = items.length;
  return {
    correct,
    total,
    percent: total === 0 ? 0 : Math.round((correct / total) * 1000) / 10,
    timeUsedMs: Math.min(Math.max(0, submittedAtMs - startedAtMs), maxMs),
    byArea: [...byArea].map(([area, tally]) => ({ area, ...tally })),
    byIndicator: Object.entries(INDICATORS).map(([indicator, areas]) => {
      let indicatorCorrect = 0;
      let indicatorTotal = 0;
      for (const area of areas) {
        const tally = /** @type {{ correct: number, total: number }} */ (byArea.get(area));
        indicatorCorrect += tally.correct;
        indicatorTotal += tally.total;
      }
      return { indicator, correct: indicatorCorrect, total: indicatorTotal };
    }),
  };
}
