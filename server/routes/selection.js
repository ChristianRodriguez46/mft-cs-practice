/**
 * Turns a validated start request into a concrete selection: which
 * questions, in what order, and which options each shows.
 */
import { getRandomValues } from 'node:crypto';
import { assemble } from '../core/assemble.js';
import { arrangeOptions } from '../core/options.js';
import { createRng, newSeed } from '../core/rng.js';

/** @typedef {import('../contracts.js').AttemptKind} AttemptKind */
/** @typedef {import('../contracts.js').HintRound} HintRound */
/** @typedef {import('../contracts.js').StartAttemptRequest} StartAttemptRequest */
/** @typedef {import('../contracts.js').HistorySnapshot} HistorySnapshot */
/** @typedef {import('../db/bank.js').BankRepository} BankRepository */

/** @type {Readonly<Record<AttemptKind, HintRound>>} */
const DEFAULT_HINT_ROUND = Object.freeze({ full: 4, demo: 2, custom: 3, weak: 3, review: 3, topic: 3 });

/**
 * @param {StartAttemptRequest} request
 * @returns {HintRound}
 */
export function hintRoundFor(request) {
  return request.hintRound ?? DEFAULT_HINT_ROUND[request.kind];
}

/** @returns {number} a fresh 32-bit seed from the system's secure random source */
export function freshSeed() {
  return newSeed(getRandomValues(new Uint8Array(4)));
}

/**
 * Assembles and arranges a new attempt. Returns an error message instead of
 * throwing when the request cannot be satisfied.
 * @param {{ bank: BankRepository, request: StartAttemptRequest, history: HistorySnapshot, seed: number }} input
 * @returns {{ ok: true, ids: string[], notes: string[], shown: string[][], questions: import('../contracts.js').BankQuestion[] } | { ok: false, error: string, message: string }}
 */
export function buildSelection({ bank, request, history, seed }) {
  const rng = createRng(seed);
  /** @type {{ ids: string[], notes: string[] }} */
  let assembled;
  try {
    assembled = assemble({
      kind: request.kind, meta: bank.listMeta(), history, rng,
      count: request.count, areas: request.areas, reviewOf: request.reviewOf, topicOf: request.topicOf,
    });
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, error: 'invalid_request', message: error.message };
    throw error;
  }
  if (assembled.ids.length === 0) {
    return { ok: false, error: 'no_questions', message: assembled.notes[0] ?? 'No questions match this request.' };
  }
  const found = new Map(bank.getQuestions(assembled.ids).map((question) => [question.id, question]));
  const questions = assembled.ids.map((id) => found.get(id)).filter((question) => question !== undefined);
  if (questions.length !== assembled.ids.length) throw new Error('assembled question missing from the bank');
  const shown = questions.map((question) => arrangeOptions(question, rng));
  return { ok: true, ids: assembled.ids, notes: assembled.notes, shown, questions };
}

