import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SECURITY_HEADERS } from '../../server/headers.js';

test('vercel.json sends the same security headers as Express', () => {
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const all = vercel.headers.find((/** @type {{source: string}} */ h) => h.source === '/(.*)');
  assert.ok(all, 'vercel.json has a catch-all headers rule');
  assert.deepEqual(all.headers, SECURITY_HEADERS);
});

test('the CSP allows no inline scripts or styles and no other origins', () => {
  const csp = SECURITY_HEADERS.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*|https?:/);
  assert.match(csp, /frame-ancestors 'none'/);
});
