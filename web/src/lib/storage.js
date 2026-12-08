/**
 * Browser storage for the parts of a test that live on this device:
 * the demo attempt (sessionStorage), the demo result, the last viewed
 * question, and the exam-mode flag the cheat sheet checks (localStorage).
 * Storage can be unavailable (private mode, quota); every reader copes.
 */
import { DEADLINE_GRACE_MS } from '../../../server/contracts.js';

const DEMO_STATE_KEY = 'mft.demo.attempt';
const DEMO_RESULT_KEY = 'mft.demo.result';
const EXAM_FLAG_KEY = 'mft.examInProgress';
const POSITION_PREFIX = 'mft.position.';

/**
 * @param {Storage | undefined} store
 * @param {string} key
 * @returns {any}
 */
function readJson(store, key) {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * @param {Storage | undefined} store
 * @param {string} key
 * @param {unknown} value
 * @returns {boolean} false when the value could not be stored
 */
function writeJson(store, key, value) {
  try {
    store?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {Storage | undefined} store
 * @param {string} key
 */
function removeKey(store, key) {
  try {
    store?.removeItem(key);
  } catch {
    // Storage unavailable: nothing to remove.
  }
}

function session() {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function local() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * @typedef {object} DemoAnswer
 * @property {string | null} letter
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {boolean} hinted
 * @property {number} timeMs
 * @property {string} [hint]
 */

/**
 * @typedef {object} DemoState
 * @property {any} view                   The AttemptView from POST /attempts {kind:'demo'}.
 * @property {number} clockOffsetMs       serverNow minus the device clock at start.
 * @property {Record<string, DemoAnswer>} answers
 */

/** @returns {DemoState | null} */
export function readDemoState() {
  const state = readJson(session(), DEMO_STATE_KEY);
  return state && state.view && Array.isArray(state.view.questions) ? state : null;
}

/** @param {DemoState} state */
export function saveDemoState(state) {
  return writeJson(session(), DEMO_STATE_KEY, state);
}

export function clearDemoState() {
  removeKey(session(), DEMO_STATE_KEY);
}

/** @param {{ score: any, items: any[], hintRound: number }} result */
export function saveDemoResult(result) {
  return writeJson(session(), DEMO_RESULT_KEY, result);
}

/** @returns {{ score: any, items: any[], hintRound: number } | null} */
export function readDemoResult() {
  const result = readJson(session(), DEMO_RESULT_KEY);
  return result && result.score ? result : null;
}

/**
 * Marks an exam-mode (hint round 4) test as running until its deadline.
 * @param {string} attemptId
 * @param {string} deadlineAt
 */
export function setExamFlag(attemptId, deadlineAt) {
  writeJson(local(), EXAM_FLAG_KEY, { attemptId, deadlineAt });
}

export function clearExamFlag() {
  removeKey(local(), EXAM_FLAG_KEY);
}

/**
 * True while an exam-mode test is running on this device. The flag expires
 * on its own after the deadline plus grace, in case the test ended elsewhere.
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export function isExamInProgress(nowMs = Date.now()) {
  const flag = readJson(local(), EXAM_FLAG_KEY);
  if (!flag || typeof flag.deadlineAt !== 'string') return false;
  const deadlineMs = Date.parse(flag.deadlineAt);
  if (!Number.isFinite(deadlineMs) || nowMs > deadlineMs + DEADLINE_GRACE_MS) {
    clearExamFlag();
    return false;
  }
  return true;
}

/**
 * @param {string} attemptId
 * @returns {number}
 */
export function readPosition(attemptId) {
  const value = readJson(session(), POSITION_PREFIX + attemptId);
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

/**
 * @param {string} attemptId
 * @param {number} pos
 */
export function savePosition(attemptId, pos) {
  writeJson(session(), POSITION_PREFIX + attemptId, pos);
}

/** @param {string} attemptId */
export function clearPosition(attemptId) {
  removeKey(session(), POSITION_PREFIX + attemptId);
}
