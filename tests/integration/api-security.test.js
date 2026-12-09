// AC8, AC12, AC14 and the privacy rules: path probes, read-only bank,
// passcode gate, cookie flags, CSRF guards, demo token secrecy, no visitor cookies.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openReadOnlyDatabase } from '../../server/db/bank.js';
import { DEMO_TOKEN_MAX_AGE_MS, SESSION_MAX_AGE_MS } from '../../server/security.js';
import {
  START_MS, TEST_PASSCODE, countRows, correctLetterOf, createWorkspace, queryRows, startApi,
} from '../helpers/api.js';

/** @type {ReturnType<typeof createWorkspace>} */
let workspace;
before(() => {
  workspace = createWorkspace();
});
after(() => workspace.cleanup());

test('AC8: data files and traversal probes are 404, figures only by valid name', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('probe.db') });
  try {
    for (const path of [
      '/data/bank.sqlite', '/data/seed/question-bank.json', '/api/data/bank.sqlite', '/api/v1/data/bank.sqlite',
      '/api/v1/figures/..%2F..%2Fdata%2Fbank.sqlite', '/api/v1/figures/%2e%2e%2fbank.sqlite', '/api/v1/figures/..',
      '/api/v1/figures/bank.sqlite', '/api/v1/figures/set1-q41-1.PNG', '/api/v1/figures/nope.png',
      '/api/v1/../../data/bank.sqlite', '/api/v1/%2e%2e/%2e%2e/data/bank.sqlite',
    ]) {
      const res = await api.call('GET', path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(res.text, /SQLite format|"questions"/, path);
    }
    const figure = await fetch([api.base, '/api/v1/figures/set1-q41-1.png'].join(''));
    assert.equal(figure.status, 200);
    assert.equal(figure.headers.get('content-type'), 'image/png');
    assert.equal(figure.headers.get('cache-control'), 'public, max-age=86400');
    const bytes = new Uint8Array(await figure.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  } finally {
    await api.close();
  }
});

test('AC8: the bank handle refuses writes', () => {
  const db = openReadOnlyDatabase(workspace.bankPath);
  try {
    assert.throws(() => db.exec("UPDATE questions SET stem = 'x'"), /readonly|read-only/i);
    assert.throws(() => db.exec('DELETE FROM options'), /readonly|read-only/i);
  } finally {
    db.close();
  }
});

test('AC14: health reports bank and history without leaking configuration', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('health.db') });
  try {
    const res = await api.call('GET', '/api/v1/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: true, mode: 'development', bank: workspace.bank.count(), history: 'ok' });
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.doesNotMatch(res.text, /file:|secret|passcode/i);
  } finally {
    await api.close();
  }
});

test('AC12: wrong passcode is 401, the 6th failure is 429 with Retry-After, other IPs unaffected', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('login.db') });
  try {
    const ip = { 'x-forwarded-for': '203.0.113.7' };
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await api.call('POST', '/api/v1/session', { body: { passcode: 'wrong-guess' }, headers: ip });
      assert.equal(res.status, 401, ['attempt ', String(attempt)].join(''));
      assert.equal(res.headers.get('set-cookie'), null);
    }
    const blocked = await api.call('POST', '/api/v1/session', { body: { passcode: 'wrong-guess' }, headers: ip });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    const blockedEvenIfRight = await api.call('POST', '/api/v1/session', { body: { passcode: TEST_PASSCODE }, headers: ip });
    assert.equal(blockedEvenIfRight.status, 429);

    const other = await api.call('POST', '/api/v1/session', { body: { passcode: TEST_PASSCODE }, headers: { 'x-forwarded-for': '198.51.100.9' } });
    assert.equal(other.status, 200);

    // After the 15-minute window the first address may try again.
    api.clock.ms += 15 * 60 * 1000 + 1000;
    const later = await api.call('POST', '/api/v1/session', { body: { passcode: TEST_PASSCODE }, headers: ip });
    assert.equal(later.status, 200);

    const rows = await queryRows(workspace.historyUrl('login.db'), 'SELECT ip_hash, at FROM login_failures');
    assert.equal(rows.length, 5);
    for (const row of rows) assert.doesNotMatch(String(row.ip_hash), /203\.0\.113\.7|198\.51/);
  } finally {
    await api.close();
  }
});

test('privacy: passcode failure rows older than 24 hours are pruned on the next failure', async () => {
  const url = workspace.historyUrl('prune.db');
  const api = await startApi({ workspace, historyUrl: url });
  try {
    await api.call('POST', '/api/v1/session', { body: { passcode: 'nope' }, headers: { 'x-forwarded-for': '192.0.2.1' } });
    await api.call('POST', '/api/v1/session', { body: { passcode: 'nope' }, headers: { 'x-forwarded-for': '192.0.2.2' } });
    assert.equal((await countRows(url)).login_failures, 2);
    api.clock.ms += 24 * 60 * 60 * 1000 + 1000;
    await api.call('POST', '/api/v1/session', { body: { passcode: 'nope' }, headers: { 'x-forwarded-for': '192.0.2.3' } });
    const rows = await queryRows(url, 'SELECT at FROM login_failures');
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].at), api.clock.ms);
  } finally {
    await api.close();
  }
});

test('AC12: session cookie flags, tampered and expired cookies, visitor gets 401 on owner routes', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('cookie.db'), production: true });
  try {
    const unlock = await api.call('POST', '/api/v1/session', { body: { passcode: TEST_PASSCODE } });
    assert.equal(unlock.status, 200);
    const setCookie = unlock.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /^mft_session=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Max-Age=2592000/);
    const cookie = setCookie.split(';')[0];

    assert.deepEqual((await api.call('GET', '/api/v1/session', { cookie })).json, { owner: true, ownerModeAvailable: true });
    assert.equal((await api.call('GET', '/api/v1/history', { cookie })).status, 200);

    const value = cookie.slice('mft_session='.length);
    const [issued, signature] = value.split('.');
    const flipped = signature[0] === 'A' ? ['B', signature.slice(1)].join('') : ['A', signature.slice(1)].join('');
    const tampered = [
      ['mft_session=', issued, '.', flipped].join(''),
      ['mft_session=', String(Number(issued) + 1), '.', signature].join(''),
      'mft_session=owner',
      'mft_session=',
    ];
    for (const bad of tampered) {
      assert.equal((await api.call('GET', '/api/v1/history', { cookie: bad })).status, 401, bad);
      assert.equal((await api.call('GET', '/api/v1/session', { cookie: bad })).json.owner, false);
    }

    for (const [method, path] of [
      ['GET', '/api/v1/history'], ['GET', '/api/v1/stats'], ['GET', '/api/v1/attempts/current'],
      ['GET', '/api/v1/attempts/00000000-0000-4000-8000-000000000000/review'],
      ['POST', '/api/v1/attempts/00000000-0000-4000-8000-000000000000/submit'],
      ['POST', '/api/v1/attempts/00000000-0000-4000-8000-000000000000/abandon'],
      ['PUT', '/api/v1/attempts/00000000-0000-4000-8000-000000000000/items/0'],
    ]) {
      const res = await api.call(method, path, { body: { letter: null, flagged: false, guessed: false, timeMs: 0 } });
      assert.equal(res.status, 401, [method, path].join(' '));
      assert.deepEqual(res.json, { error: 'owner_only' });
    }
    const visitorStart = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full' } });
    assert.equal(visitorStart.status, 401);

    api.clock.ms = START_MS + SESSION_MAX_AGE_MS + 1000;
    assert.equal((await api.call('GET', '/api/v1/history', { cookie })).status, 401);

    const logout = await api.call('DELETE', '/api/v1/session', { cookie });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie') ?? '', /mft_session=;/);
  } finally {
    await api.close();
  }
});

test('AC12: owner mode is unavailable without a passcode', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('nopass.db'), withPasscode: false });
  try {
    assert.deepEqual((await api.call('GET', '/api/v1/session')).json, { owner: false, ownerModeAvailable: false });
    assert.equal((await api.call('POST', '/api/v1/session', { body: { passcode: 'anything' } })).status, 403);
  } finally {
    await api.close();
  }
});

test('CSRF: cross-origin writes are 403, non-JSON writes are 415, unknown fields 400', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('csrf.db') });
  try {
    const cookie = await api.login();
    const cross = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full' }, cookie, headers: { origin: 'https://evil.example' } });
    assert.equal(cross.status, 403);
    const nullOrigin = await api.call('POST', '/api/v1/attempts', { body: { kind: 'demo' }, headers: { origin: 'null' } });
    assert.equal(nullOrigin.status, 403);
    const sameOrigin = await api.call('POST', '/api/v1/attempts', { body: { kind: 'demo' }, headers: { origin: api.base } });
    assert.equal(sameOrigin.status, 201);

    const form = await api.call('POST', '/api/v1/session', { headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(form.status, 415);
    const plain = await api.call('POST', '/api/v1/attempts', { cookie, headers: { 'content-type': 'text/plain' } });
    assert.equal(plain.status, 415);

    const extra = await api.call('POST', '/api/v1/attempts', { body: { kind: 'full', admin: true }, cookie });
    assert.equal(extra.status, 400);
    assert.equal(extra.json.error, 'invalid_request');
    const badId = await api.call('GET', '/api/v1/attempts/not-a-uuid/review', { cookie });
    assert.equal(badId.status, 400);
    const badPos = await api.call('PUT', '/api/v1/attempts/00000000-0000-4000-8000-000000000000/items/99', {
      body: { letter: null, flagged: false, guessed: false, timeMs: 0 }, cookie,
    });
    assert.equal(badPos.status, 400);
    const big = await api.call('POST', '/api/v1/session', { body: { passcode: 'x'.repeat(5000) } });
    assert.equal(big.status, 413);
    assert.doesNotMatch(big.text, /at |stack|Error:/);
  } finally {
    await api.close();
  }
});

test('start and submit are rate limited per IP', async () => {
  const api = await startApi({ workspace, historyUrl: workspace.historyUrl('ratelimit.db'), limits: {} });
  try {
    /** @type {number[]} */
    const statuses = [];
    for (let index = 0; index < 21; index += 1) statuses.push((await api.call('POST', '/api/v1/attempts', { body: { kind: 'demo' } })).status);
    assert.deepEqual(statuses.slice(0, 20), Array(20).fill(201));
    assert.equal(statuses[20], 429);
  } finally {
    await api.close();
  }
});

test('demo: token hides the selection, rejects tampering and expiry, writes nothing, sets no cookie', async () => {
  const url = workspace.historyUrl('demo.db');
  const api = await startApi({ workspace, historyUrl: url });
  try {
    // Make sure the tables exist so the counts compare real rows.
    await api.history.ready();
    const before = await countRows(url);

    const start = await api.call('POST', '/api/v1/attempts', { body: { kind: 'demo' } });
    assert.equal(start.status, 201);
    const view = start.json;
    assert.equal(view.attemptId, 'demo');
    assert.equal(view.hintRound, 2);
    assert.equal(view.questions.length, 10);
    const token = view.demoToken;
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    const decoded = Buffer.from(token, 'base64url').toString('latin1');
    for (const question of view.questions) assert.ok(!decoded.includes(question.id), 'question id readable in token');
    // Quoted, as JSON would hold them: bare `o` + digit turns up in random ciphertext by chance.
    assert.doesNotMatch(decoded, /"o\d{1,2}"|"q"|"s"|correct/);

    const hint = await api.call('POST', '/api/v1/demo/hint', { body: { token, pos: 0 } });
    assert.equal(hint.status, 200);
    assert.equal(typeof hint.json.hint, 'string');
    assert.deepEqual(Object.keys(hint.json), ['hint']);

    const middle = Math.floor(token.length / 2);
    const tampered = [token.slice(0, middle), token[middle] === 'A' ? 'B' : 'A', token.slice(middle + 1)].join('');
    assert.equal((await api.call('POST', '/api/v1/demo/hint', { body: { token: tampered, pos: 0 } })).status, 400);

    const answers = view.questions.map((/** @type {any} */ question) => ({
      pos: question.pos, letter: correctLetterOf(workspace.bank, question), flagged: false, guessed: false, hinted: question.pos === 0, timeMs: 1000,
    }));
    assert.equal((await api.call('POST', '/api/v1/demo/submit', { body: { token: tampered, answers } })).status, 400);
    assert.equal((await api.call('POST', '/api/v1/demo/submit', { body: { token, answers: answers.slice(1) } })).status, 400);

    api.clock.ms += 60_000;
    const submit = await api.call('POST', '/api/v1/demo/submit', { body: { token, answers } });
    assert.equal(submit.status, 200);
    assert.equal(submit.json.score.percent, 100);
    assert.equal(submit.json.items.length, 10);
    assert.equal(submit.json.items[0].hinted, true);

    const round3 = await api.call('POST', '/api/v1/attempts', { body: { kind: 'demo', hintRound: 3 } });
    assert.equal((await api.call('POST', '/api/v1/demo/hint', { body: { token: round3.json.demoToken, pos: 0 } })).status, 403);

    api.clock.ms += DEMO_TOKEN_MAX_AGE_MS + 1000;
    assert.equal((await api.call('POST', '/api/v1/demo/submit', { body: { token, answers } })).status, 400);

    // A visitor's whole flow, including logout, never receives a cookie.
    assert.equal((await api.call('GET', '/api/v1/session')).headers.get('set-cookie'), null);
    assert.equal((await api.call('DELETE', '/api/v1/session')).headers.get('set-cookie'), null);
    for (const res of [start, hint, submit, round3]) assert.equal(res.headers.get('set-cookie'), null);

    assert.deepEqual(await countRows(url), before);
  } finally {
    await api.close();
  }
});
