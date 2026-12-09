// AC7: history persists in the libSQL file across app instances, drives
// weak, review and topic practice, and demo attempts write nothing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_AREAS, PACE_MS_PER_QUESTION } from '../../server/contracts.js';
import { openHistory } from '../../server/db/history.js';
import { MIGRATIONS } from '../../server/db/migrations/index.js';
import {
  START_MS, correctLetterOf, countRows, createWorkspace, startApi, wrongLetter,
} from '../helpers/api.js';

/** @type {ReturnType<typeof createWorkspace>} */
let workspace;
before(() => {
  workspace = createWorkspace();
});
after(() => workspace.cleanup());

test('AC7: history persists across instances and drives weak, review and topic practice; demo writes nothing', async () => {
  const url = workspace.historyUrl('ac7.db');
  const clock = { ms: START_MS };
  const first = await startApi({ workspace, historyUrl: url, clock });
  /** @type {Set<string>} */
  const missed = new Set();
  /** @type {Set<string>} */
  const flagged = new Set();
  let attemptId = '';
  try {
    const cookie = await first.login();
    const start = await first.call('POST', '/api/v1/attempts', { body: { kind: 'custom', areas: ['Programming', 'Systems'], count: 10 }, cookie });
    assert.equal(start.status, 201);
    attemptId = start.json.attemptId;
    clock.ms += 10 * 60_000;
    for (const question of start.json.questions) {
      const right = correctLetterOf(workspace.bank, question);
      const answerWrong = question.pos % 2 === 0;
      if (answerWrong) missed.add(question.id);
      if (question.pos === 1) flagged.add(question.id);
      const res = await first.call('PUT', ['/api/v1/attempts/', attemptId, '/items/', String(question.pos)].join(''), {
        body: { letter: answerWrong ? wrongLetter(right, question.options) : right, flagged: question.pos === 1, guessed: false, timeMs: 30_000 }, cookie,
      });
      assert.equal(res.status, 204);
    }
    const submit = await first.call('POST', ['/api/v1/attempts/', attemptId, '/submit'].join(''), { cookie });
    assert.equal(submit.json.score.correct, 5);
  } finally {
    await first.close();
  }

  const second = await startApi({ workspace, historyUrl: url, clock });
  try {
    const cookie = await second.login();
    const history = await second.call('GET', '/api/v1/history', { cookie });
    assert.equal(history.status, 200);
    assert.equal(history.json.attempts.length, 1);
    const summary = history.json.attempts[0];
    assert.equal(summary.id, attemptId);
    assert.equal(summary.correct, 5);
    assert.equal(summary.total, 10);
    assert.equal(summary.percent, 50);
    assert.equal(summary.timeUsedMs, 10 * 60_000);

    const stats = await second.call('GET', '/api/v1/stats', { cookie });
    assert.equal(stats.status, 200);
    assert.equal(stats.json.paceMsPerQuestion, PACE_MS_PER_QUESTION);
    assert.deepEqual(stats.json.areas.map((/** @type {any} */ a) => a.area), CONTENT_AREAS);
    const seen = stats.json.areas.reduce((/** @type {number} */ sum, /** @type {any} */ a) => sum + a.seen, 0);
    assert.equal(seen, 10);
    for (const area of stats.json.areas) if (area.seen > 0) assert.equal(area.avgTimeMs, 30_000);
    assert.equal(stats.json.questions.length, 10);

    const missedOnly = await second.call('POST', '/api/v1/attempts', { body: { kind: 'review', reviewOf: 'missed' }, cookie });
    assert.equal(missedOnly.status, 201);
    for (const question of missedOnly.json.questions) {
      if (!question.group) assert.ok(missed.has(question.id), question.id);
    }
    assert.ok(missedOnly.json.questions.some((/** @type {any} */ q) => missed.has(q.id)));
    await second.call('POST', ['/api/v1/attempts/', missedOnly.json.attemptId, '/abandon'].join(''), { cookie });

    const flaggedOnly = await second.call('POST', '/api/v1/attempts', { body: { kind: 'review', reviewOf: 'flagged' }, cookie });
    assert.equal(flaggedOnly.status, 201);
    assert.ok(flaggedOnly.json.questions.some((/** @type {any} */ q) => flagged.has(q.id)));
    await second.call('POST', ['/api/v1/attempts/', flaggedOnly.json.attemptId, '/abandon'].join(''), { cookie });

    const weak = await second.call('POST', '/api/v1/attempts', { body: { kind: 'weak', count: 10 }, cookie });
    assert.equal(weak.status, 201);
    assert.equal(weak.json.questions.length, 10);
    await second.call('POST', ['/api/v1/attempts/', weak.json.attemptId, '/abandon'].join(''), { cookie });

    const topic = await second.call('POST', '/api/v1/attempts', { body: { kind: 'topic', topicOf: [...missed][0] }, cookie });
    assert.equal(topic.status, 201);
    await second.call('POST', ['/api/v1/attempts/', topic.json.attemptId, '/abandon'].join(''), { cookie });

    // Abandoned attempts do not count in history or stats.
    assert.equal((await second.call('GET', '/api/v1/history', { cookie })).json.attempts.length, 1);

    // A visitor's demo changes no row in any table.
    const before = await countRows(url);
    const demo = await second.call('POST', '/api/v1/attempts', { body: { kind: 'demo' } });
    const answers = demo.json.questions.map((/** @type {any} */ q) => ({ pos: q.pos, letter: null, flagged: true, guessed: false, hinted: false, timeMs: 0 }));
    await second.call('POST', '/api/v1/demo/hint', { body: { token: demo.json.demoToken, pos: 1 } });
    const graded = await second.call('POST', '/api/v1/demo/submit', { body: { token: demo.json.demoToken, answers } });
    assert.equal(graded.status, 200);
    assert.deepEqual(await countRows(url), before);
  } finally {
    await second.close();
  }

  const repository = openHistory({ url });
  try {
    await repository.ready();
    const exported = await repository.exportAll();
    assert.equal(exported.attempts.length, 5);
    assert.equal(exported.items.filter((item) => item.attempt_id === attemptId).length, 10);
    const snapshot = await repository.snapshot();
    assert.deepEqual([...snapshot.missedIds].sort(), [...missed].sort());
    assert.deepEqual([...snapshot.flaggedIds], [...flagged]);
  } finally {
    repository.close();
  }
});

test('migrations are idempotent and recorded once', async () => {
  const url = workspace.historyUrl('migrate.db');
  const one = openHistory({ url });
  const two = openHistory({ url });
  try {
    await Promise.all([one.ready(), two.ready()]);
    await one.ready();
    assert.equal((await countRows(url)).schema_migrations, MIGRATIONS.length);
  } finally {
    one.close();
    two.close();
  }
});
