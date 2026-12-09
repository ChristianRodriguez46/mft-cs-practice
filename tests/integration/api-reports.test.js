// Problem reports: owner-only, validated, listed with question context, marked fixed once.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { START_MS, countRows, createWorkspace, queryRows, startApi } from '../helpers/api.js';

/** @type {ReturnType<typeof createWorkspace>} */
let workspace;
before(() => {
  workspace = createWorkspace();
});
after(() => workspace.cleanup());

const VALID = Object.freeze({
  questionId: 'S2-Q32', attemptId: null, page: 'test', kind: 'figure',
  message: '  The graph did not show at all.  ', figures: ['blank'], viewport: '390x844',
});

test('the owner can report a question, list open reports and mark one fixed', async () => {
  const url = workspace.historyUrl('reports.db');
  const api = await startApi({ workspace, historyUrl: url });
  try {
    const cookie = await api.login();
    const created = await api.call('POST', '/api/v1/reports', { body: VALID, cookie });
    assert.equal(created.status, 201);
    const id = created.json.id;
    assert.match(id, /^[0-9a-f-]{36}$/);

    const stored = await queryRows(url, 'SELECT question_id, kind, message, figures_json, status, created_at FROM problem_reports');
    assert.equal(stored.length, 1);
    assert.equal(stored[0].message, 'The graph did not show at all.');
    assert.equal(stored[0].figures_json, '["blank"]');
    assert.equal(Number(stored[0].created_at), START_MS);

    const open = await api.call('GET', '/api/v1/reports', { cookie });
    assert.equal(open.status, 200);
    assert.equal(open.json.reports.length, 1);
    const [report] = open.json.reports;
    assert.equal(report.id, id);
    assert.equal(report.status, 'open');
    assert.equal(report.createdAt, new Date(START_MS).toISOString());
    assert.equal(report.question.topic, 'Language of a three-state DFA');
    assert.deepEqual(report.question.figureFiles, ['figures/set2-q32-2.png']);

    api.clock.ms += 60_000;
    assert.equal((await api.call('POST', `/api/v1/reports/${id}/fixed`, { body: {}, cookie })).status, 204);
    assert.equal((await api.call('POST', `/api/v1/reports/${id}/fixed`, { body: {}, cookie })).status, 404);
    assert.equal((await api.call('GET', '/api/v1/reports', { cookie })).json.reports.length, 0);
    const all = await api.call('GET', '/api/v1/reports?status=all', { cookie });
    assert.equal(all.json.reports[0].status, 'fixed');
    assert.equal(all.json.reports[0].fixedAt, new Date(START_MS + 60_000).toISOString());
  } finally {
    await api.close();
  }
});

test('reports refuse visitors and bad input, and write nothing when refused', async () => {
  const url = workspace.historyUrl('reports-refused.db');
  const api = await startApi({ workspace, historyUrl: url });
  try {
    await api.history.ready();
    const before = await countRows(url);
    assert.equal((await api.call('POST', '/api/v1/reports', { body: VALID })).status, 401);
    assert.equal((await api.call('GET', '/api/v1/reports')).status, 401);

    const cookie = await api.login();
    const bad = [
      { ...VALID, questionId: "S2-Q32'; DROP TABLE attempts;--" },
      { ...VALID, questionId: 'ZZ-Q999' },
      { ...VALID, kind: 'spam' },
      { ...VALID, page: 'home' },
      { ...VALID, message: 'x'.repeat(1001) },
      { ...VALID, figures: ['loaded', 42] },
      { ...VALID, viewport: '<script>' },
      { ...VALID, attemptId: 'not-an-id' },
      { ...VALID, extra: true },
    ];
    for (const body of bad) {
      const res = await api.call('POST', '/api/v1/reports', { body, cookie });
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    }
    assert.equal((await api.call('POST', '/api/v1/reports/not-a-uuid/fixed', { body: {}, cookie })).status, 400);
    assert.deepEqual(await countRows(url), before);
  } finally {
    await api.close();
  }
});
