/**
 * Owner attempts: start, resume, autosave, hint, submit, abandon, review.
 * POST /attempts with kind "demo" is open to visitors and handled by the demo module.
 */
import express from 'express';
import { randomUUID } from 'node:crypto';
import {
  DEADLINE_GRACE_MS, TEST_DURATION_MS, isAttemptId, parsePos, validateSaveItem, validateStartAttempt,
} from '../contracts.js';
import { scoreAttempt } from '../core/score.js';
import { clampItemTime, deadlineFor, isLocked } from '../core/timer.js';
import { isEmptyBody, requireOwner, sendInvalid } from './context.js';
import { startDemo } from './demo.js';
import { buildSelection, freshSeed, hintRoundFor } from './selection.js';
import { buildReviewItems, loadQuestions, safeGrade, toPublicQuestions } from './views.js';

/** @typedef {import('../contracts.js').AttemptKind} AttemptKind */
/** @typedef {import('../contracts.js').HintRound} HintRound */
/** @typedef {import('../contracts.js').StartAttemptRequest} StartAttemptRequest */
/** @typedef {import('../contracts.js').HistorySnapshot} HistorySnapshot */
/** @typedef {import('../contracts.js').ScoreSummary} ScoreSummary */
/** @typedef {import('../db/history.js').HistoryRepository} HistoryRepository */
/** @typedef {import('../db/history.js').AttemptRecord} AttemptRecord */
/** @typedef {import('../db/history.js').ItemRecord} ItemRecord */
/** @typedef {import('../db/bank.js').BankRepository} BankRepository */
/** @typedef {import('./context.js').RouteContext} RouteContext */

/**
 * @param {ItemRecord} item
 */
function toViewItem(item) {
  return { pos: item.pos, letter: item.chosenLetter, flagged: item.flagged, guessed: item.guessed, hinted: item.hinted, timeMs: item.timeMs };
}

/**
 * @param {BankRepository} bank
 * @param {AttemptRecord} attempt
 * @param {ItemRecord[]} items
 * @param {number} nowMs
 * @returns {import('../contracts.js').AttemptView}
 */
function attemptView(bank, attempt, items, nowMs) {
  const { questions, byId } = loadQuestions(bank, items.map((item) => item.questionId));
  return {
    attemptId: attempt.id,
    kind: attempt.kind,
    hintRound: attempt.hintRound,
    startedAt: new Date(attempt.createdAt).toISOString(),
    deadlineAt: new Date(attempt.deadlineAt).toISOString(),
    serverNow: new Date(nowMs).toISOString(),
    notes: attempt.notes,
    questions: toPublicQuestions(questions, items.map((item) => item.shownOptions), byId),
    items: items.map(toViewItem),
  };
}

/**
 * @param {AttemptRecord} attempt
 * @param {ItemRecord[]} items
 * @returns {ScoreSummary}
 */
function storedScore(attempt, items) {
  const scored = items.map((item) => ({ content_area: item.contentArea, isCorrect: item.isCorrect === true, timeMs: item.timeMs }));
  return scoreAttempt(scored, attempt.createdAt, attempt.submittedAt ?? attempt.createdAt, attempt.deadlineAt - attempt.createdAt);
}

/**
 * Grades and closes an in-progress attempt. Safe to call twice: whoever
 * loses the race reads the stored result.
 * @param {HistoryRepository} history
 * @param {BankRepository} bank
 * @param {AttemptRecord} attempt
 * @param {number} nowMs
 * @returns {Promise<{ attempt: AttemptRecord, score: ScoreSummary } | null>} null if the attempt was abandoned meanwhile
 */
export async function finalizeAttempt(history, bank, attempt, nowMs) {
  const items = await history.getItems(attempt.id);
  if (attempt.status === 'in_progress') {
    const { questions } = loadQuestions(bank, items.map((item) => item.questionId));
    const graded = items.map((item, index) => ({
      pos: item.pos,
      isCorrect: safeGrade(questions[index], item.shownOptions, item.chosenLetter).isCorrect,
    }));
    const submittedAt = Math.min(nowMs, attempt.deadlineAt + DEADLINE_GRACE_MS);
    await history.submitAttempt(attempt.id, submittedAt, graded);
  }
  const latest = await history.getAttempt(attempt.id);
  if (!latest || latest.status !== 'submitted') return null;
  const latestItems = await history.getItems(attempt.id);
  return { attempt: latest, score: storedScore(latest, latestItems) };
}

/**
 * @param {RouteContext} ctx
 */
export function createAttemptsRouter(ctx) {
  const router = express.Router();

  /**
   * Loads an attempt named by :id, answering 400/404 itself when it cannot.
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @returns {Promise<{ history: HistoryRepository, attempt: AttemptRecord } | null>}
   */
  async function loadAttempt(req, res) {
    const id = req.params.id;
    if (!isAttemptId(id)) {
      sendInvalid(res, ['attempt id is not valid']);
      return null;
    }
    const history = await ctx.getHistory();
    const attempt = await history.getAttempt(id);
    if (!attempt) {
      res.status(404).json({ error: 'not_found' });
      return null;
    }
    return { history, attempt };
  }

  router.post('/attempts', ctx.limits.writes, ctx.limits.starts, async (req, res, next) => {
    const input = validateStartAttempt(req.body);
    if (!input.ok) {
      sendInvalid(res, input.errors);
      return;
    }
    const request = input.value;
    if (request.kind === 'demo') {
      startDemo(ctx, request, res);
      return;
    }
    if (res.locals.owner !== true) {
      requireOwner(req, res, next);
      return;
    }
    const history = await ctx.getHistory();
    const bank = ctx.getBank();
    let nowMs = ctx.now();
    const current = await history.findInProgress();
    if (current) {
      if (!isLocked(current.deadlineAt, nowMs)) {
        res.status(409).json({ error: 'attempt_in_progress', attemptId: current.id });
        return;
      }
      await finalizeAttempt(history, bank, current, nowMs);
    }

    const seed = freshSeed();
    const selection = buildSelection({ bank, request, history: await history.snapshot(), seed });
    if (!selection.ok) {
      res.status(400).json({ error: selection.error, message: selection.message });
      return;
    }
    nowMs = ctx.now();
    const attemptId = randomUUID();
    const hintRound = hintRoundFor(request);
    const created = await history.createAttempt({
      id: attemptId,
      kind: request.kind,
      hintRound,
      seed,
      notes: selection.notes,
      createdAt: nowMs,
      deadlineAt: deadlineFor(nowMs, selection.questions.length),
      items: selection.questions.map((question, pos) => ({
        pos, questionId: question.id, contentArea: question.content_area, shownOptions: selection.shown[pos],
      })),
    });
    if (!created) {
      const other = await history.findInProgress();
      res.status(409).json({ error: 'attempt_in_progress', attemptId: other?.id ?? null });
      return;
    }
    const attempt = /** @type {AttemptRecord} */ (await history.getAttempt(attemptId));
    res.status(201).json(attemptView(bank, attempt, await history.getItems(attemptId), nowMs));
  });

  router.get('/attempts/current', requireOwner, async (_req, res) => {
    const history = await ctx.getHistory();
    const attempt = await history.findInProgress();
    const nowMs = ctx.now();
    if (!attempt) {
      res.status(204).end();
      return;
    }
    if (isLocked(attempt.deadlineAt, nowMs)) {
      await finalizeAttempt(history, ctx.getBank(), attempt, nowMs);
      res.status(204).end();
      return;
    }
    res.json(attemptView(ctx.getBank(), attempt, await history.getItems(attempt.id), nowMs));
  });

  router.put('/attempts/:id/items/:pos', requireOwner, ctx.limits.writes, async (req, res) => {
    const pos = parsePos(req.params.pos);
    if (pos === null) {
      sendInvalid(res, ['pos is not valid']);
      return;
    }
    const input = validateSaveItem(req.body);
    if (!input.ok) {
      sendInvalid(res, input.errors);
      return;
    }
    const loaded = await loadAttempt(req, res);
    if (!loaded) return;
    const { history, attempt } = loaded;
    const nowMs = ctx.now();
    if (attempt.status !== 'in_progress') {
      res.status(409).json({ error: 'not_in_progress' });
      return;
    }
    if (isLocked(attempt.deadlineAt, nowMs)) {
      res.status(409).json({ error: 'locked' });
      return;
    }
    const elapsedCapMs = Math.min(Math.max(0, nowMs - attempt.createdAt), TEST_DURATION_MS);
    const saved = await history.saveItem({
      attemptId: attempt.id,
      pos,
      letter: input.value.letter,
      flagged: input.value.flagged,
      guessed: input.value.guessed,
      timeMs: Math.min(clampItemTime(input.value.timeMs), elapsedCapMs),
      elapsedCapMs,
      updatedAt: nowMs,
    });
    if (!saved) {
      const latest = await history.getAttempt(attempt.id);
      if (latest && latest.status !== 'in_progress') res.status(409).json({ error: 'not_in_progress' });
      else res.status(404).json({ error: 'not_found' });
      return;
    }
    res.status(204).end();
  });

  router.post('/attempts/:id/items/:pos/hint', requireOwner, ctx.limits.writes, async (req, res) => {
    const pos = parsePos(req.params.pos);
    if (pos === null) {
      sendInvalid(res, ['pos is not valid']);
      return;
    }
    if (!isEmptyBody(req.body)) {
      sendInvalid(res, ['this action takes no fields']);
      return;
    }
    const loaded = await loadAttempt(req, res);
    if (!loaded) return;
    const { history, attempt } = loaded;
    if (attempt.hintRound !== 2) {
      res.status(403).json({ error: 'hints_unavailable' });
      return;
    }
    if (attempt.status !== 'in_progress' || isLocked(attempt.deadlineAt, ctx.now())) {
      res.status(409).json({ error: 'not_in_progress' });
      return;
    }
    const item = (await history.getItems(attempt.id)).find((candidate) => candidate.pos === pos);
    const question = item ? ctx.getBank().getQuestions([item.questionId])[0] : undefined;
    if (!item || !question) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    await history.markHinted(attempt.id, pos, ctx.now());
    res.json({ hint: question.hint });
  });

  router.post('/attempts/:id/submit', requireOwner, ctx.limits.writes, ctx.limits.starts, async (req, res) => {
    if (!isEmptyBody(req.body)) {
      sendInvalid(res, ['this action takes no fields']);
      return;
    }
    const loaded = await loadAttempt(req, res);
    if (!loaded) return;
    const { history, attempt } = loaded;
    if (attempt.status === 'abandoned') {
      res.status(409).json({ error: 'abandoned' });
      return;
    }
    const result = await finalizeAttempt(history, ctx.getBank(), attempt, ctx.now());
    if (!result) {
      res.status(409).json({ error: 'abandoned' });
      return;
    }
    res.json({ score: result.score });
  });

  router.post('/attempts/:id/abandon', requireOwner, ctx.limits.writes, async (req, res) => {
    if (!isEmptyBody(req.body)) {
      sendInvalid(res, ['this action takes no fields']);
      return;
    }
    const loaded = await loadAttempt(req, res);
    if (!loaded) return;
    const { history, attempt } = loaded;
    if (attempt.status === 'submitted') {
      res.status(409).json({ error: 'already_submitted' });
      return;
    }
    if (attempt.status === 'in_progress') await history.abandonAttempt(attempt.id);
    const latest = await history.getAttempt(attempt.id);
    if (latest?.status === 'submitted') {
      res.status(409).json({ error: 'already_submitted' });
      return;
    }
    res.status(204).end();
  });

  router.get('/attempts/:id/review', requireOwner, async (req, res) => {
    const loaded = await loadAttempt(req, res);
    if (!loaded) return;
    const { history, attempt } = loaded;
    if (attempt.status !== 'submitted') {
      res.status(403).json({ error: 'not_submitted' });
      return;
    }
    const items = await history.getItems(attempt.id);
    const { questions, byId } = loadQuestions(ctx.getBank(), items.map((item) => item.questionId));
    const shown = items.map((item) => item.shownOptions);
    const answers = items.map((item) => ({
      pos: item.pos, letter: item.chosenLetter, flagged: item.flagged, guessed: item.guessed, hinted: item.hinted, timeMs: item.timeMs,
    }));
    res.json({ score: storedScore(attempt, items), items: buildReviewItems(questions, shown, byId, answers) });
  });

  return router;
}
