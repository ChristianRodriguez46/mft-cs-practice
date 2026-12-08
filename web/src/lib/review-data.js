/**
 * Loads a submitted attempt's score and review items, from the server for
 * owner attempts (?id=<uuid>) or from sessionStorage for the demo (?demo=1).
 */
import { describeFailure, paths, requestApi } from './api.js';
import { readDemoResult } from './storage.js';

const ATTEMPT_ID = /^[0-9a-f-]{36}$/i;

/**
 * @typedef {object} ReviewData
 * @property {any} score             ScoreSummary
 * @property {any[]} items           ReviewItem[]
 * @property {number | null} hintRound
 * @property {string} attemptId
 * @property {boolean} isDemo
 */

/**
 * @returns {Promise<{ kind: 'ok', data: ReviewData } | { kind: 'empty', message?: string } | { kind: 'error', message: string }>}
 */
export async function loadReviewData() {
  const params = new URLSearchParams(window.location.search);
  if (params.has('demo')) {
    const result = readDemoResult();
    if (!result) return { kind: 'empty' };
    return {
      kind: 'ok',
      data: { score: result.score, items: Array.isArray(result.items) ? result.items : [], hintRound: Number(result.hintRound) || 2, attemptId: 'demo', isDemo: true },
    };
  }
  const attemptId = params.get('id') ?? '';
  if (!ATTEMPT_ID.test(attemptId)) return { kind: 'empty' };
  const result = await requestApi('GET', paths.review(attemptId));
  if (result.status === 200 && result.data?.score) {
    const hintRound = Number(result.data.hintRound) || (await findHintRound(attemptId));
    return {
      kind: 'ok',
      data: { score: result.data.score, items: Array.isArray(result.data.items) ? result.data.items : [], hintRound, attemptId, isDemo: false },
    };
  }
  if (result.status === 404) return { kind: 'empty' };
  if (result.status === 403 || result.status === 409) return { kind: 'empty', message: 'This test is still in progress. Finish it to see the results.' };
  return { kind: 'error', message: describeFailure(result) };
}

/**
 * The review response has no hint round; the history list does.
 * @param {string} attemptId
 * @returns {Promise<number | null>}
 */
async function findHintRound(attemptId) {
  const history = await requestApi('GET', paths.history);
  const attempts = Array.isArray(history.data?.attempts) ? history.data.attempts : [];
  const match = attempts.find((/** @type {any} */ attempt) => attempt.id === attemptId);
  return Number(match?.hintRound) || null;
}

/**
 * Query string that points the results and review pages at the same attempt.
 * @param {ReviewData} data
 * @returns {string}
 */
export function attemptQuery(data) {
  return data.isDemo ? '?demo=1' : `?id=${encodeURIComponent(data.attemptId)}`;
}
