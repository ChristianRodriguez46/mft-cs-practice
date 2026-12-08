/**
 * Weak-area weighting: how much practice each content area deserves,
 * from the owner's per-question history.
 */
import { CONTENT_AREAS, FULL_EXAM_TARGETS } from '../contracts.js';

/** @typedef {import('../contracts.js').ContentArea} ContentArea */
/** @typedef {import('../contracts.js').QuestionMeta} QuestionMeta */
/** @typedef {import('../contracts.js').HistorySnapshot} HistorySnapshot */

/**
 * Weight per area = miss rate x exam share. The miss rate is
 * 1 - (correct + 1) / (seen + 2), Laplace-smoothed over every showing of that
 * area's questions (never practiced = 0.5, always missed approaches 1). The
 * exam share is the area's full-exam target, so with no history the mix
 * matches the real test, and a weak area that carries more exam weight gets
 * more practice.
 * @param {readonly QuestionMeta[]} meta
 * @param {HistorySnapshot} history
 * @returns {Map<ContentArea, number>} all 7 areas, in CONTENT_AREAS order
 */
export function weakAreaWeights(meta, history) {
  /** @type {Map<ContentArea, { seen: number, correct: number }>} */
  const totals = new Map(CONTENT_AREAS.map((area) => [/** @type {ContentArea} */ (area), { seen: 0, correct: 0 }]));
  for (const question of meta) {
    const stats = history.perQuestion.get(question.id);
    const areaTotals = totals.get(question.content_area);
    if (!stats || !areaTotals) continue;
    areaTotals.seen += Math.max(0, stats.seen);
    areaTotals.correct += Math.min(Math.max(0, stats.correct), Math.max(0, stats.seen));
  }
  /** @type {Map<ContentArea, number>} */
  const weights = new Map();
  for (const [area, { seen, correct }] of totals) weights.set(area, (1 - (correct + 1) / (seen + 2)) * FULL_EXAM_TARGETS[area]);
  return weights;
}
