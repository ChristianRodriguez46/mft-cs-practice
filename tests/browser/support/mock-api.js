/**
 * In-browser mock of the /api/v1 contract for UI tests. Question data comes
 * from tests/browser/fixtures/questions.json (real bank questions, answers
 * stripped from the public view). History and stats are fake.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONTENT_AREAS, INDICATORS, TEST_DURATION_MS } from '../../../server/contracts.js';

const fixtureDir = fileURLToPath(new URL('../fixtures/', import.meta.url));
/** @type {{ questions: any[], answers: any[] }} */
export const fixtures = JSON.parse(readFileSync(`${fixtureDir}questions.json`, 'utf8'));

export const ATTEMPT_ID = '3f6c2a1e-8b4d-4c5e-9a7f-1b2c3d4e5f60';
export const PASSCODE = 'fake-passcode-for-tests';
const DEMO_TOKEN = 'fake-demo-token';

/**
 * @typedef {object} MockOptions
 * @property {boolean} [owner]               Session is in owner mode (default true).
 * @property {boolean} [ownerModeAvailable]  Default true.
 * @property {boolean} [inProgress]          An owner attempt is already running (default false).
 * @property {2 | 3 | 4} [hintRound]         Hint round of the running attempt (default 4).
 * @property {string} [kind]                 Kind of the running attempt (default 'full').
 * @property {number} [startedAtMs]          Start time of the running attempt (default now).
 * @property {boolean} [submitted]           The attempt is already submitted (review data available).
 * @property {boolean} [emptyHistory]
 * @property {number} [rateLimitAfter]       POST /session answers 429 after this many tries.
 * @property {boolean} [brokenFigures]       Every figure request answers 404.
 * @property {any[]} [reports]               Open problem reports the history page lists.
 */

/**
 * Fake per-item answers used for review and results tests:
 * pos 0 correct, pos 1 wrong + flagged, pos 2 unanswered, pos 3 correct + guessed, pos 4 hinted.
 * @returns {Map<number, any>}
 */
function sampleAnswers() {
  const items = new Map();
  for (const answer of fixtures.answers) {
    const wrongLetter = answer.correctLetter === 'A' ? 'B' : 'A';
    const letterByPos = /** @type {Record<number, string | null>} */ ({ 1: wrongLetter, 2: null });
    const letter = answer.pos in letterByPos ? letterByPos[answer.pos] : answer.correctLetter;
    items.set(answer.pos, { pos: answer.pos, letter, flagged: answer.pos === 1, guessed: answer.pos === 3, hinted: answer.pos === 4, timeMs: 45000 + answer.pos * 10000 });
  }
  return items;
}

/**
 * @param {Map<number, any>} items
 * @param {number} timeUsedMs
 */
export function scoreFor(items, timeUsedMs) {
  const byArea = new Map(CONTENT_AREAS.map((area) => [area, { area, correct: 0, total: 0 }]));
  let correct = 0;
  for (const question of fixtures.questions) {
    const row = byArea.get(question.content_area);
    const isCorrect = items.get(question.pos)?.letter === fixtures.answers[question.pos].correctLetter;
    if (row) {
      row.total += 1;
      if (isCorrect) row.correct += 1;
    }
    if (isCorrect) correct += 1;
  }
  const total = fixtures.questions.length;
  const byIndicator = Object.entries(INDICATORS).map(([indicator, areas]) => {
    const rows = areas.map((area) => byArea.get(area) ?? { correct: 0, total: 0 });
    return { indicator, correct: rows.reduce((s, r) => s + r.correct, 0), total: rows.reduce((s, r) => s + r.total, 0) };
  });
  return { correct, total, percent: Math.round((correct / total) * 1000) / 10, timeUsedMs, byArea: [...byArea.values()], byIndicator };
}

/**
 * @param {Map<number, any>} items
 */
function reviewItems(items) {
  return fixtures.questions.map((question) => {
    const answer = fixtures.answers[question.pos];
    const item = items.get(question.pos) ?? { letter: null, flagged: false, guessed: false, hinted: false, timeMs: 0 };
    return {
      question,
      yourLetter: item.letter,
      correctLetter: answer.correctLetter,
      isCorrect: item.letter === answer.correctLetter,
      flagged: item.flagged,
      guessed: item.guessed,
      hinted: item.hinted,
      timeMs: item.timeMs,
      hint: answer.hint,
      explanation: answer.explanation,
      keyIdea: answer.keyIdea,
      trap: answer.trap,
      optionNotes: answer.optionNotes,
    };
  });
}

function fakeHistory() {
  const base = Date.parse('2026-11-20T15:00:00Z');
  const day = 24 * 60 * 60 * 1000;
  const attempts = [0, 1, 2, 3].map((i) => {
    const correct = [30, 36, 41, 44][i];
    return {
      id: `${ATTEMPT_ID.slice(0, -2)}${String(10 + i)}`,
      kind: i === 2 ? 'custom' : 'full',
      hintRound: i === 2 ? 3 : 4,
      startedAt: new Date(base + i * 3 * day).toISOString(),
      submittedAt: new Date(base + i * 3 * day + 100 * 60000).toISOString(),
      correct,
      total: 66,
      percent: Math.round((correct / 66) * 1000) / 10,
      timeUsedMs: (95 + i * 5) * 60000,
    };
  });
  const areas = CONTENT_AREAS.map((area, a) => ({
    area,
    seen: 40,
    correct: 25,
    avgTimeMs: a === 6 ? null : 80000 + a * 9000,
    timedCount: a === 6 ? 0 : 40,
    trend: attempts.map((attempt, i) => ({ attemptId: attempt.id, submittedAt: attempt.submittedAt, correct: Math.min(4 + i + (a % 3), 10), total: 10 })),
  }));
  const questions = fixtures.questions.map((q, i) => ({ id: q.id, contentArea: q.content_area, seen: 4, correct: i % 4, lastCorrect: i % 2 === 0 }));
  return { attempts, stats: { paceMsPerQuestion: 109091, areas, questions } };
}

/**
 * Installs the mock on a page. Returns a handle for inspecting calls and
 * steering the fake server clock.
 * @param {import('@playwright/test').Page} page
 * @param {MockOptions} [options]
 */
export async function mockApi(page, options = {}) {
  const startedAtMs = options.startedAtMs ?? Date.now();
  const api = {
    owner: options.owner ?? true,
    ownerModeAvailable: options.ownerModeAvailable ?? true,
    /** @type {{ method: string, path: string, body: any }[]} */
    calls: [],
    /** Fake server clock; null means the Node clock. */
    /** @type {number | null} */
    serverNowMs: null,
    attempt: /** @type {any} */ (null),
    submittedItems: options.submitted ? sampleAnswers() : /** @type {Map<number, any> | null} */ (null),
    submittedScore: /** @type {any} */ (null),
    sessionTries: 0,
    rejectedWrites: 0,
    /** @type {any[]} */
    reports: [...(options.reports ?? [])],
    /** @param {string} path */
    callsTo(path) {
      return this.calls.filter((call) => call.path === path);
    },
  };
  if (options.submitted && api.submittedItems) api.submittedScore = scoreFor(api.submittedItems, 4_980_000);

  /**
   * @param {string} kind
   * @param {number} hintRound
   * @param {number} startMs
   */
  function newAttempt(kind, hintRound, startMs) {
    const items = new Map(fixtures.questions.map((q) => [q.pos, { pos: q.pos, letter: null, flagged: false, guessed: false, hinted: false, timeMs: 0 }]));
    return { attemptId: kind === 'demo' ? 'demo' : ATTEMPT_ID, kind, hintRound, startedAtMs: startMs, items };
  }
  if (options.inProgress) api.attempt = newAttempt(options.kind ?? 'full', options.hintRound ?? 4, startedAtMs);

  const nowMs = () => api.serverNowMs ?? Date.now();

  /** @param {any} attempt */
  function attemptView(attempt) {
    return {
      attemptId: attempt.attemptId,
      ...(attempt.kind === 'demo' ? { demoToken: DEMO_TOKEN } : {}),
      kind: attempt.kind,
      hintRound: attempt.hintRound,
      startedAt: new Date(attempt.startedAtMs).toISOString(),
      deadlineAt: new Date(attempt.startedAtMs + TEST_DURATION_MS).toISOString(),
      serverNow: new Date(nowMs()).toISOString(),
      notes: [],
      questions: fixtures.questions,
      items: [...attempt.items.values()],
    };
  }

  await page.route(/\/api\/v1\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = request.method();
    /** @type {any} */
    let body;
    try {
      body = request.postDataJSON();
    } catch {
      body = null;
    }
    api.calls.push({ method, path, body });

    /** @param {number} status @param {unknown} [json] */
    const reply = (status, json) =>
      json === undefined ? route.fulfill({ status }) : route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) });

    // Mirror the server's guard: every write must carry a JSON body.
    if (method !== 'GET' && !String(request.headers()['content-type'] ?? '').startsWith('application/json')) {
      api.rejectedWrites += 1;
      return reply(415, { error: 'unsupported_media_type' });
    }
    if (path.startsWith('/figures/')) {
      const file = path.replace('/figures/', '');
      if (options.brokenFigures || !/^[a-z0-9-]+\.png$/.test(file)) return reply(404, { error: 'not_found' });
      return route.fulfill({ status: 200, contentType: 'image/png', body: readFileSync(`${fixtureDir}figures/${file}`) });
    }
    if (path === '/session') {
      if (method === 'GET') return reply(200, { owner: api.owner, ownerModeAvailable: api.ownerModeAvailable });
      if (method === 'DELETE') {
        api.owner = false;
        return reply(204);
      }
      api.sessionTries += 1;
      if (options.rateLimitAfter !== undefined && api.sessionTries > options.rateLimitAfter) return reply(429, { error: 'too_many_attempts', retryAfterSeconds: 600 });
      if (body?.passcode === PASSCODE) {
        api.owner = true;
        return reply(200, { owner: true, ownerModeAvailable: true });
      }
      return reply(401, { error: 'wrong_passcode' });
    }
    if (path === '/attempts' && method === 'POST') {
      if (body?.kind === 'demo') return reply(201, attemptView(newAttempt('demo', 2, nowMs())));
      if (!api.owner) return reply(401, { error: 'owner_only' });
      if (api.attempt) return reply(409, { error: 'attempt_in_progress', attemptId: api.attempt.attemptId });
      api.attempt = newAttempt(body.kind, body.hintRound ?? (body.kind === 'full' ? 4 : 3), nowMs());
      return reply(201, attemptView(api.attempt));
    }
    if (path === '/attempts/current') {
      if (!api.owner) return reply(401, { error: 'owner_only' });
      return api.attempt ? reply(200, attemptView(api.attempt)) : reply(204);
    }
    const itemMatch = path.match(/^\/attempts\/([^/]+)\/items\/(\d+)(\/hint)?$/);
    if (itemMatch && api.attempt) {
      const item = api.attempt.items.get(Number(itemMatch[2]));
      if (itemMatch[3]) {
        item.hinted = true;
        return reply(200, { hint: fixtures.answers[Number(itemMatch[2])].hint });
      }
      Object.assign(item, body);
      return reply(204);
    }
    const actionMatch = path.match(/^\/attempts\/([^/]+)\/(submit|abandon|review)$/);
    if (actionMatch) {
      const action = actionMatch[2];
      if (action === 'abandon') {
        api.attempt = null;
        return reply(204);
      }
      if (action === 'submit') {
        if (!api.attempt) return reply(409, { error: 'not_in_progress' });
        api.submittedItems = api.attempt.items;
        api.submittedScore = scoreFor(api.attempt.items, Math.min(nowMs() - api.attempt.startedAtMs, TEST_DURATION_MS));
        api.attempt = null;
        return reply(200, { score: api.submittedScore });
      }
      if (!api.submittedItems) return reply(404, { error: 'not_found' });
      return reply(200, { score: api.submittedScore, items: reviewItems(api.submittedItems) });
    }
    if (path === '/demo/hint') return reply(200, { hint: fixtures.answers[Number(body?.pos)].hint });
    if (path === '/demo/submit') {
      const items = new Map(body.answers.map((/** @type {any} */ a) => [a.pos, a]));
      return reply(200, { score: scoreFor(items, 600000), items: reviewItems(items) });
    }
    if (path === '/history') {
      if (!api.owner) return reply(401, { error: 'owner_only' });
      if (options.emptyHistory) return reply(200, { attempts: [] });
      const attempts = fakeHistory().attempts;
      if (api.submittedScore) {
        attempts.unshift({ id: ATTEMPT_ID, kind: options.kind ?? 'full', hintRound: options.hintRound ?? 3, startedAt: new Date(startedAtMs).toISOString(), submittedAt: new Date(startedAtMs + api.submittedScore.timeUsedMs).toISOString(), ...api.submittedScore, byArea: undefined, byIndicator: undefined });
      }
      return reply(200, { attempts });
    }
    if (path === '/reports') {
      if (!api.owner) return reply(401, { error: 'owner_only' });
      if (method === 'GET') return reply(200, { reports: api.reports });
      const id = `00000000-0000-4000-8000-${String(api.reports.length + 1).padStart(12, '0')}`;
      api.reports.unshift({ ...body, id, createdAt: new Date(nowMs()).toISOString(), status: 'open', fixedAt: null, question: null });
      return reply(201, { id });
    }
    const fixedMatch = path.match(/^\/reports\/([^/]+)\/fixed$/);
    if (fixedMatch) {
      const before = api.reports.length;
      api.reports = api.reports.filter((report) => report.id !== fixedMatch[1]);
      return reply(api.reports.length < before ? 204 : 404);
    }
    if (path === '/stats') {
      if (!api.owner) return reply(401, { error: 'owner_only' });
      return reply(200, options.emptyHistory ? { paceMsPerQuestion: 109091, areas: [], questions: [] } : fakeHistory().stats);
    }
    return reply(404, { error: 'not_found' });
  });
  return api;
}

/**
 * Collects console errors, page errors and CSP violations.
 * @param {import('@playwright/test').Page} page
 * @param {{ allow?: RegExp[] }} [options]  Messages matching these are expected (e.g. a deliberate 401).
 * @returns {string[]}
 */
export function collectProblems(page, options = {}) {
  /** @type {string[]} */
  const problems = [];
  const allow = options.allow ?? [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (!allow.some((pattern) => pattern.test(text))) problems.push(text);
  });
  page.on('pageerror', (err) => problems.push(err.message));
  return problems;
}
