import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';

/** @type {import('node:http').Server} */
let server;
let base = '';

before(async () => {
  const app = createApp({ config: loadConfig({}) });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  base = `http://127.0.0.1:${address.port}`;
});
after(() => server.close());

test('health answers with security headers and no caching', async () => {
  const res = await fetch(`${base}/api/v1/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('unknown API routes and data files are 404', async () => {
  for (const path of ['/api/v1/nope', '/api/nope', '/data/bank.sqlite', '/data/seed/question-bank.json', '/api/v1/../../data/bank.sqlite']) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 404, path);
  }
});

test('oversized and malformed JSON bodies are rejected', async () => {
  const big = await fetch(`${base}/api/v1/health`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ x: 'a'.repeat(5000) }) });
  assert.equal(big.status, 413);
  const bad = await fetch(`${base}/api/v1/health`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(bad.status, 400);
});

test('production refuses to start without strong secrets', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /APP_PASSCODE/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', APP_PASSCODE: 'short', SESSION_SECRET: 'x'.repeat(40), TURSO_DATABASE_URL: 'file:x.db' }), /APP_PASSCODE/);
});
