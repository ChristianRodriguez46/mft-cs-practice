// AC1, AC2, AC3, AC6, AC16, AC17 against the real API with a temporary bank,
// a throwaway libSQL history file and a fake clock.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_AREAS, DEADLINE_GRACE_MS, FULL_EXAM_SIZE, FULL_EXAM_TARGETS, INDICATORS, TEST_DURATION_MS,
} from '../../server/contracts.js';
import { START_MS, correctLetterOf, createWorkspace, startApi, wrongLetter } from '../helpers/api.js';

/** @type {ReturnType<typeof createWorkspace>} */
let workspace;
before(() => {
  workspace = createWorkspace();
});
after(() => workspace.cleanup());

const MIN_SECRET_TEXT = 20;

/**
 * Every piece of answer-revealing text in the bank (long enough to be unique).
 * @param {boolean} includeHints
 */
function secretTexts(includeHints) {
  const all = workspace.bank.getQuestions(workspace.bank.listMeta().map((meta) => meta.id));
  /** @type {Set<string>} */
  const texts = new Set();
  for (const question of all) {
    const candidates = [...question.explanation, question.key_idea, question.trap, question.basis ?? ''];
    if (includeHints) candidates.push(question.hint);
    for (const option of question.options) if (option.why_wrong) candidates.push(option.why_wrong);
    for (const text of candidates) if (text.length >= MIN_SECRET_TEXT) texts.add(text);
  }
  return [...texts];
}

/**
 * @param {string} body
 * @param {string[]} secrets
 * @param {string} label
 */
function assertNoLeak(body, secrets, label) {
  assert.doesNotMatch(body, /"o\d{1,2}"/, [label, ': option id'].join(''));
  assert.doesNotMatch(body, /\{\{o\d/, [label, ': option reference token'].join(''));
  assert.doesNotMatch(body, /"correct"|"is_correct"|"why_wrong"|"key_idea"|"keyIdea"|"explanation"|"trap"|"basis"|"hint"/, [label, ': answer field'].join(''));
  for (const secret of secrets) assert.ok(!body.includes(JSON.stringify(secret).slice(1, -1)), [label, ': leaked bank text'].join(''));
}

/** @param {any[]} questions */
function areaCounts(questions) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const question of questions) counts[question.content_area] = (counts[question.content_area] ?? 0) + 1;
  return counts;
}

test('AC1: two full exams differ, keep per-area counts and whole ordered groups', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ac1.db') });
  try {
    const cookie = await api.login();
    const meta = new Map(workspace.bank.listMeta().map((m) => [m.id, m]));
    /** @type {Record<string, number>} */
    const available = {};
    for (const m of meta.values()) available[m.content_area] = (available[m.content_area] ?? 0) + 1;

    /** @type {string[][]} */
    const exams = [];
    for (let round = 0; round < 2; round += 1) {
      const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full' }, cookie });
      assert.equal(start.status, 201);
      const view = start.json;
      assert.equal(view.hintRound, 4);
      assert.equal(view.questions.length, FULL_EXAM_SIZE);
      const counts = areaCounts(view.questions);
      for (const area of CONTENT_AREAS) {
        const target = FULL_EXAM_TARGETS[/** @type {keyof typeof FULL_EXAM_TARGETS} */ (area)];
        assert.ok((counts[area] ?? 0) >= Math.min(target, available[area]), area);
      }
      for (const question of view.questions) {
        if (!question.group) continue;
        const members = view.questions.slice(question.group.first_pos, question.group.last_pos + 1);
        assert.ok(members.every((/** @type {any} */ member) => member.group?.id === question.group.id), 'group is contiguous');
        const order = members.map((/** @type {any} */ member) => meta.get(member.id)?.group_pos);
        assert.deepEqual(order, [...order].sort((a, b) => Number(a) - Number(b)), 'group keeps its order');
      }
      exams.push(view.questions.map((/** @type {any} */ q) => q.id));
      assert.equal((await api.call('POST', ['/api/v1/attempts/', view.attemptId, '/abandon'].join(''), { cookie })).status, 204);
    }
    assert.notDeepEqual(exams[0], exams[1]);
  } finally {
    await api.close();
  }
});

test('AC2: one attempt at a time; saves accepted until deadline + grace, then locked and auto-submitted', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ac2.db') });
  try {
    const cookie = await api.login();
    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'custom', areas: ['Programming'], count: 5 }, cookie });
    assert.equal(start.status, 201);
    const view = start.json;
    assert.equal(view.startedAt, new Date(START_MS).toISOString());
    // 5 questions at the real pace (about 1:49 each) round up to 10 minutes.
    const durationMs = 10 * 60_000;
    assert.equal(view.deadlineAt, new Date(START_MS + durationMs).toISOString());
    assert.equal(view.hintRound, 3);

    const second = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full' }, cookie });
    assert.equal(second.status, 409);
    assert.deepEqual(second.json, { error: 'attempt_in_progress', attemptId: view.attemptId });

    const save = (/** @type {number} */ pos) => api.call('PUT', ['/api/v1/attempts/', view.attemptId, '/items/', String(pos)].join(''), {
      body: { letter: 'A', flagged: false, guessed: false, timeMs: 1000 }, cookie,
    });
    api.clock.ms = START_MS + durationMs + DEADLINE_GRACE_MS - 1000;
    assert.equal((await save(0)).status, 204);
    assert.equal((await api.call('GET', '/api/v1/attempts/current', { cookie })).status, 200);

    api.clock.ms = START_MS + durationMs + DEADLINE_GRACE_MS + 1000;
    const late = await save(1);
    assert.equal(late.status, 409);
    assert.deepEqual(late.json, { error: 'locked' });

    assert.equal((await api.call('GET', '/api/v1/attempts/current', { cookie })).status, 204);
    const review = await api.call('GET', ['/api/v1/attempts/', view.attemptId, '/review'].join(''), { cookie });
    assert.equal(review.status, 200);
    assert.equal(review.json.score.timeUsedMs, durationMs);

    // Submitting again returns the same stored score.
    const again = await api.call('POST', ['/api/v1/attempts/', view.attemptId, '/submit'].join(''), { cookie });
    assert.equal(again.status, 200);
    assert.deepEqual(again.json.score, review.json.score);
    assert.equal((await save(0)).status, 409);
  } finally {
    await api.close();
  }
});

test('AC2: a locked in-progress attempt is auto-submitted when a new one starts', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ac2b.db') });
  try {
    const cookie = await api.login();
    const first = await api.call('POST', '/api/v1/attempts', { body: { kind: 'custom', areas: ['Systems'], count: 5 }, cookie });
    api.clock.ms = START_MS + TEST_DURATION_MS + DEADLINE_GRACE_MS + 1;
    const second = await api.call('POST', '/api/v1/attempts', { body: { kind: 'custom', areas: ['Systems'], count: 5 }, cookie });
    assert.equal(second.status, 201);
    const history = await api.call('GET', '/api/v1/history', { cookie });
    assert.deepEqual(history.json.attempts.map((/** @type {any} */ a) => a.id), [first.json.attemptId]);
  } finally {
    await api.close();
  }
});

test('AC3: no in-test response reveals answers, option ids, explanations, keys or traps', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ac3.db') });
  try {
    const cookie = await api.login();
    const secrets = secretTexts(true);
    const secretsButHints = secretTexts(false);

    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full', hintRound: 2 }, cookie });
    assert.equal(start.status, 201);
    const view = start.json;
    assertNoLeak(start.text, secrets, 'start');
    for (const question of view.questions) {
      assert.deepEqual(Object.keys(question).sort(), [
        'code', 'code_lang', 'code_line_numbers', 'content_area', 'figures', 'format', 'group', 'id', 'options', 'pos', 'statements', 'stem', 'tables',
      ]);
      for (const option of question.options) assert.deepEqual(Object.keys(option), ['letter', 'text']);
      for (const figure of question.figures) assert.match(figure.url, /^\/api\/v1\/figures\/[a-z0-9-]+\.png$/);
    }
    // Later group members repeat the first member's exhibit.
    const grouped = view.questions.filter((/** @type {any} */ q) => q.group && q.pos > q.group.first_pos);
    for (const member of grouped) {
      const first = view.questions[member.group.first_pos];
      assert.equal(member.group.intro, first.group.intro);
      assert.ok(member.group.intro.length > 0);
    }

    for (const question of view.questions) {
      const res = await api.call('PUT', ['/api/v1/attempts/', view.attemptId, '/items/', String(question.pos)].join(''), {
        body: { letter: question.options[0].letter, flagged: question.pos % 3 === 0, guessed: false, timeMs: 500 }, cookie,
      });
      assert.equal(res.status, 204);
      assert.equal(res.text, '');
    }
    const hint = await api.call('POST', ['/api/v1/attempts/', view.attemptId, '/items/0/hint'].join(''), { cookie });
    assert.equal(hint.status, 200);
    assert.deepEqual(Object.keys(hint.json), ['hint']);
    assertNoLeak(hint.text.replace(/"hint"/, '"h"'), secretsButHints, 'hint');

    const current = await api.call('GET', '/api/v1/attempts/current', { cookie });
    assert.equal(current.status, 200);
    assertNoLeak(current.text, secrets, 'current');
    assert.equal(current.json.items[0].hinted, true);
    assert.equal(current.json.items[3].flagged, true);

    const notYet = await api.call('GET', ['/api/v1/attempts/', view.attemptId, '/review'].join(''), { cookie });
    assert.equal(notYet.status, 403);
    assertNoLeak(notYet.text, secrets, 'early review');
    assert.ok(grouped.length > 0, 'the exam contained a group to check');

    // The scanner itself works: the review after submit does contain answer text.
    assert.equal((await api.call('POST', ['/api/v1/attempts/', view.attemptId, '/submit'].join(''), { cookie })).status, 200);
    const review = await api.call('GET', ['/api/v1/attempts/', view.attemptId, '/review'].join(''), { cookie });
    assert.ok(secrets.some((secret) => review.text.includes(JSON.stringify(secret).slice(1, -1))), 'scanner finds bank text in the review');
  } finally {
    await api.close();
  }
});

test('hints are refused outside round 2', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('hint.db') });
  try {
    const cookie = await api.login();
    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'custom', areas: ['Programming'], count: 5 }, cookie });
    const hint = await api.call('POST', ['/api/v1/attempts/', start.json.attemptId, '/items/0/hint'].join(''), { cookie });
    assert.equal(hint.status, 403);
  } finally {
    await api.close();
  }
});

test('AC6 and AC17: results and review match the attempt; item times are capped and sum within time used', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ac6.db') });
  try {
    const cookie = await api.login();
    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full' }, cookie });
    const view = start.json;
    const itemPath = (/** @type {number} */ pos) => ['/api/v1/attempts/', view.attemptId, '/items/', String(pos)].join('');

    /** @type {Map<number, string>} */
    const chosen = new Map();
    api.clock.ms = START_MS + 60_000;
    // 50 s on question 0 fits; 50 s more on question 1 only has 10 s left in the first minute.
    const q0 = view.questions[0];
    chosen.set(0, correctLetterOf(workspace.bank, q0));
    assert.equal((await api.call('PUT', itemPath(0), { body: { letter: chosen.get(0), flagged: false, guessed: false, timeMs: 50_000 }, cookie })).status, 204);
    const q1 = view.questions[1];
    chosen.set(1, wrongLetter(correctLetterOf(workspace.bank, q1), q1.options));
    assert.equal((await api.call('PUT', itemPath(1), { body: { letter: chosen.get(1), flagged: true, guessed: true, timeMs: 50_000 }, cookie })).status, 204);
    // A smaller value later never shrinks the recorded time.
    assert.equal((await api.call('PUT', itemPath(0), { body: { letter: chosen.get(0), flagged: false, guessed: false, timeMs: 10 }, cookie })).status, 204);

    let current = (await api.call('GET', '/api/v1/attempts/current', { cookie })).json;
    assert.equal(current.items[0].timeMs, 50_000);
    assert.equal(current.items[1].timeMs, 10_000);

    // A time far beyond the elapsed window is capped to what is left.
    api.clock.ms = START_MS + 30 * 60_000;
    assert.equal((await api.call('PUT', itemPath(2), { body: { letter: null, flagged: false, guessed: false, timeMs: TEST_DURATION_MS } , cookie })).status, 204);
    current = (await api.call('GET', '/api/v1/attempts/current', { cookie })).json;
    assert.equal(current.items[2].timeMs, 30 * 60_000 - 60_000);

    api.clock.ms = START_MS + 45 * 60_000;
    const submit = await api.call('POST', ['/api/v1/attempts/', view.attemptId, '/submit'].join(''), { cookie });
    assert.equal(submit.status, 200);
    const score = submit.json.score;
    assert.equal(score.total, FULL_EXAM_SIZE);
    assert.equal(score.correct, 1);
    assert.equal(score.timeUsedMs, 45 * 60_000);
    assert.deepEqual(score.byArea.map((/** @type {any} */ a) => a.area), CONTENT_AREAS);
    assert.deepEqual(score.byIndicator.map((/** @type {any} */ i) => i.indicator), Object.keys(INDICATORS));

    const review = await api.call('GET', ['/api/v1/attempts/', view.attemptId, '/review'].join(''), { cookie });
    assert.equal(review.status, 200);
    assert.deepEqual(review.json.score, score);
    const items = review.json.items;
    assert.equal(items.length, FULL_EXAM_SIZE);
    const timeSum = items.reduce((/** @type {number} */ sum, /** @type {any} */ item) => sum + item.timeMs, 0);
    assert.ok(timeSum <= score.timeUsedMs, 'item times sum within time used');

    assert.equal(items[0].yourLetter, chosen.get(0));
    assert.equal(items[0].isCorrect, true);
    assert.equal(items[1].isCorrect, false);
    assert.equal(items[1].flagged, true);
    assert.equal(items[1].guessed, true);
    assert.equal(items[2].yourLetter, null);

    let checkedReferences = 0;
    for (const item of items) {
      const bankQuestion = workspace.bank.getQuestions([item.question.id])[0];
      assert.deepEqual(item.question.options, view.questions[item.question.pos].options, 'same letters as during the test');
      assert.equal(item.correctLetter, correctLetterOf(workspace.bank, item.question));
      assert.equal(item.hint, bankQuestion.hint);
      assert.equal(item.keyIdea.length > 0, true);
      assert.equal(item.explanation.length, bankQuestion.explanation.length);
      assert.equal(item.optionNotes.length, item.question.options.length);
      const all = [...item.explanation, item.trap, ...item.optionNotes.map((/** @type {any} */ n) => n.whyWrong ?? '')].join('\n');
      assert.doesNotMatch(all, /\{\{o\d/);
      for (const option of item.question.options) {
        const reference = ['(', option.letter, ') ', option.text].join('');
        if (all.includes(reference)) checkedReferences += 1;
      }
      const correctNote = item.optionNotes.find((/** @type {any} */ n) => n.letter === item.correctLetter);
      assert.equal(correctNote.whyWrong, null);
    }
    assert.ok(checkedReferences > 0, 'some option references rendered with this attempt\'s letters');
  } finally {
    await api.close();
  }
});

test('AC16: topic practice draws from the topic, then its section or area', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ac16.db') });
  try {
    const cookie = await api.login();
    const meta = workspace.bank.listMeta();
    const base = meta.find((m) => m.group_id === null && m.content_area === 'Programming');
    assert.ok(base);
    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'topic', topicOf: base.id }, cookie });
    assert.equal(start.status, 201);
    const view = start.json;
    assert.equal(view.kind, 'topic');
    assert.equal(view.hintRound, 3);
    assert.ok(view.questions.length >= 1 && view.questions.length <= 6);
    const byId = new Map(meta.map((m) => [m.id, m]));
    for (const question of view.questions) {
      const m = byId.get(question.id);
      assert.equal(m?.content_area, base.content_area);
      if (view.notes.length === 0) assert.equal(m?.topic, base.topic);
    }
    assert.equal((await api.call('POST', ['/api/v1/attempts/', view.attemptId, '/abandon'].join(''), { cookie })).status, 204);
    const unknown = await api.call('POST', '/api/v1/attempts', { body: { kind: 'topic', topicOf: 'ZZ9-Q999' }, cookie });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.json.error, 'no_questions');
  } finally {
    await api.close();
  }
});

test('abandon excludes the attempt from history and blocks review', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('abandon.db') });
  try {
    const cookie = await api.login();
    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'custom', areas: ['Programming'], count: 5 }, cookie });
    const id = start.json.attemptId;
    assert.equal((await api.call('POST', ['/api/v1/attempts/', id, '/abandon'].join(''), { cookie })).status, 204);
    assert.equal((await api.call('POST', ['/api/v1/attempts/', id, '/abandon'].join(''), { cookie })).status, 204);
    assert.equal((await api.call('POST', ['/api/v1/attempts/', id, '/submit'].join(''), { cookie })).status, 409);
    assert.equal((await api.call('GET', ['/api/v1/attempts/', id, '/review'].join(''), { cookie })).status, 403);
    assert.deepEqual((await api.call('GET', '/api/v1/history', { cookie })).json, { attempts: [] });
    assert.equal((await api.call('GET', '/api/v1/attempts/current', { cookie })).status, 204);
    const review = await api.call('POST', '/api/v1/attempts', { body: { kind: 'review' }, cookie });
    assert.equal(review.status, 400);
    assert.equal(review.json.error, 'no_questions');
  } finally {
    await api.close();
  }
});
