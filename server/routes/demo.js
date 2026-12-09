/**
 * Visitor demo: a short sample test whose selection travels in an encrypted
 * token, graded on the server. Nothing here reads or writes the history DB.
 */
import express from 'express';
import { DEMO_SIZE, LETTER, TEST_DURATION_MS } from '../contracts.js';
import { scoreAttempt } from '../core/score.js';
import { clampItemTime, deadlineFor, durationFor } from '../core/timer.js';
import { buildSelection, freshSeed, hintRoundFor } from './selection.js';
import { sendInvalid } from './context.js';
import { buildReviewItems, loadQuestions, safeGrade, toPublicQuestions } from './views.js';

/** @typedef {import('./context.js').RouteContext} RouteContext */
/** @typedef {import('../security.js').DemoPayload} DemoPayload */

/**
 * An empty history: demo selection never depends on the owner's record.
 * @returns {import('../contracts.js').HistorySnapshot}
 */
function emptyHistory() {
  return { recentIds: new Set(), perQuestion: new Map(), missedIds: new Set(), flaggedIds: new Set() };
}
const MAX_TOKEN_CHARS = 3000;
/** Positions beyond this cannot exist in a demo, whatever the token says. */
const MAX_DEMO_POSITIONS = DEMO_SIZE;

/**
 * Starts a demo attempt and sends its AttemptView.
 * @param {RouteContext} ctx
 * @param {import('../contracts.js').StartAttemptRequest} request
 * @param {import('express').Response} res
 */
export function startDemo(ctx, request, res) {
  const selection = buildSelection({
    bank: ctx.getBank(), request, history: emptyHistory(), seed: freshSeed(),
  });
  if (!selection.ok) {
    res.status(400).json({ error: selection.error, message: selection.message });
    return;
  }
  const nowMs = ctx.now();
  const hintRound = hintRoundFor(request);
  const demoToken = ctx.security.sealDemoToken({ questionIds: selection.ids, shownOptions: selection.shown, startedAt: nowMs, hintRound });
  const { byId } = loadQuestions(ctx.getBank(), selection.ids);
  res.status(201).json({
    attemptId: 'demo',
    demoToken,
    kind: 'demo',
    hintRound,
    startedAt: new Date(nowMs).toISOString(),
    deadlineAt: new Date(deadlineFor(nowMs, selection.ids.length)).toISOString(),
    serverNow: new Date(nowMs).toISOString(),
    notes: selection.notes,
    questions: toPublicQuestions(selection.questions, selection.shown, byId),
    items: selection.ids.map((_id, pos) => ({ pos, letter: null, flagged: false, guessed: false, hinted: false, timeMs: 0 })),
  });
}

/**
 * @param {unknown} body
 * @param {string[]} allowed
 * @param {string[]} errors
 * @returns {body is Record<string, unknown>}
 */
function isObjectWith(body, allowed, errors) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    errors.push('body must be a JSON object');
    return false;
  }
  for (const key of Object.keys(body)) if (!allowed.includes(key)) errors.push(['unknown field: ', key.slice(0, 40)].join(''));
  return true;
}

/**
 * @param {unknown} token
 * @param {string[]} errors
 */
function checkTokenField(token, errors) {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_CHARS) errors.push('token is not valid');
}

/**
 * @param {unknown} body
 * @returns {{ ok: true, token: string, pos: number } | { ok: false, errors: string[] }}
 */
export function validateDemoHint(body) {
  /** @type {string[]} */
  const errors = [];
  if (!isObjectWith(body, ['token', 'pos'], errors)) return { ok: false, errors };
  checkTokenField(body.token, errors);
  if (!Number.isInteger(body.pos) || /** @type {number} */ (body.pos) < 0 || /** @type {number} */ (body.pos) >= MAX_DEMO_POSITIONS) errors.push('pos is not valid');
  if (errors.length) return { ok: false, errors };
  return { ok: true, token: /** @type {string} */ (body.token), pos: /** @type {number} */ (body.pos) };
}

/**
 * @typedef {object} DemoAnswer
 * @property {number} pos
 * @property {string | null} letter
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {boolean} hinted
 * @property {number} timeMs
 */

/**
 * @param {unknown} body
 * @returns {{ ok: true, token: string, answers: DemoAnswer[] } | { ok: false, errors: string[] }}
 */
export function validateDemoSubmit(body) {
  /** @type {string[]} */
  const errors = [];
  if (!isObjectWith(body, ['token', 'answers'], errors)) return { ok: false, errors };
  checkTokenField(body.token, errors);
  const { answers } = body;
  if (!Array.isArray(answers) || answers.length === 0 || answers.length > MAX_DEMO_POSITIONS) {
    errors.push('answers must be a list with one entry per question');
    return { ok: false, errors };
  }
  answers.forEach((answer, index) => {
    /** @type {string[]} */
    const answerErrors = [];
    if (!isObjectWith(answer, ['pos', 'letter', 'flagged', 'guessed', 'hinted', 'timeMs'], answerErrors)) {
      errors.push(['answer ', String(index), ' must be an object'].join(''));
      return;
    }
    const { pos, letter, flagged, guessed, hinted, timeMs } = answer;
    if (!Number.isInteger(pos) || /** @type {number} */ (pos) < 0 || /** @type {number} */ (pos) >= MAX_DEMO_POSITIONS) answerErrors.push('pos is not valid');
    if (letter !== null && (typeof letter !== 'string' || !LETTER.test(letter))) answerErrors.push('letter must be A-E or null');
    if (typeof flagged !== 'boolean' || typeof guessed !== 'boolean' || typeof hinted !== 'boolean') answerErrors.push('flagged, guessed and hinted must be true or false');
    if (!Number.isInteger(timeMs) || /** @type {number} */ (timeMs) < 0 || /** @type {number} */ (timeMs) > TEST_DURATION_MS) answerErrors.push('timeMs is out of range');
    for (const message of answerErrors) errors.push(['answer ', String(index), ': ', message].join(''));
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, token: /** @type {string} */ (body.token), answers: /** @type {DemoAnswer[]} */ (answers) };
}

/**
 * @param {RouteContext} ctx
 */
export function createDemoRouter(ctx) {
  const router = express.Router();

  /**
   * @param {import('express').Response} res
   * @param {string} token
   * @returns {DemoPayload | null}
   */
  function openToken(res, token) {
    const payload = ctx.security.openDemoToken(token, ctx.now());
    if (!payload) res.status(400).json({ error: 'invalid_token' });
    return payload;
  }

  router.post('/demo/hint', ctx.limits.writes, (req, res) => {
    const input = validateDemoHint(req.body);
    if (!input.ok) {
      sendInvalid(res, input.errors);
      return;
    }
    const payload = openToken(res, input.token);
    if (!payload) return;
    if (payload.hintRound !== 2) {
      res.status(403).json({ error: 'hints_unavailable' });
      return;
    }
    const questionId = payload.questionIds[input.pos];
    const question = questionId ? ctx.getBank().getQuestions([questionId])[0] : undefined;
    if (!question) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.json({ hint: question.hint });
  });

  router.post('/demo/submit', ctx.limits.writes, ctx.limits.starts, (req, res) => {
    const input = validateDemoSubmit(req.body);
    if (!input.ok) {
      sendInvalid(res, input.errors);
      return;
    }
    const payload = openToken(res, input.token);
    if (!payload) return;
    const count = payload.questionIds.length;
    const positions = new Set(input.answers.map((answer) => answer.pos));
    if (input.answers.length !== count || positions.size !== count || [...positions].some((pos) => pos >= count)) {
      sendInvalid(res, ['answers must have exactly one entry per question']);
      return;
    }
    const nowMs = ctx.now();
    const elapsedCapMs = Math.min(Math.max(0, nowMs - payload.startedAt), durationFor(count));
    let budgetMs = elapsedCapMs;
    const answers = [...input.answers].sort((a, b) => a.pos - b.pos).map((answer) => {
      const timeMs = Math.min(clampItemTime(answer.timeMs), budgetMs);
      budgetMs -= timeMs;
      return { ...answer, timeMs };
    });
    const { questions, byId } = loadQuestions(ctx.getBank(), payload.questionIds);
    const scored = answers.map((answer) => {
      const question = questions[answer.pos];
      return {
        content_area: question ? question.content_area : /** @type {import('../contracts.js').ContentArea} */ ('Other Topics'),
        isCorrect: safeGrade(question, payload.shownOptions[answer.pos], answer.letter).isCorrect,
        timeMs: answer.timeMs,
      };
    });
    const score = scoreAttempt(scored, payload.startedAt, nowMs, durationFor(count));
    res.json({ score, items: buildReviewItems(questions, payload.shownOptions, byId, answers) });
  });

  return router;
}
