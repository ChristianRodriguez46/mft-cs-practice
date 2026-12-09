/**
 * Shared setup for API integration tests: a temporary bank built from the
 * seed, a throwaway libSQL history file, a fake clock and a running server.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { buildBank } from '../../scripts/bank-build.js';
import { createApp } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';
import { openBank } from '../../server/db/bank.js';
import { openHistory } from '../../server/db/history.js';

export const TEST_PASSCODE = 'test-passcode-not-real-0001';
export const TEST_SECRET = 'test-session-secret-0123456789abcdef-not-real';
export const START_MS = Date.UTC(2026, 11, 8, 15, 0, 0);

/**
 * Creates a temporary folder holding a freshly built bank.
 */
export function createWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'mft-api-'));
  const { outPath } = buildBank({ outPath: join(dir, 'bank.sqlite') });
  const bank = openBank(outPath);
  return {
    dir,
    bankPath: outPath,
    bank,
    /** @param {string} name */
    historyUrl: (name) => ['file:', join(dir, name)].join(''),
    cleanup() {
      bank.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * @typedef {object} ApiOptions
 * @property {ReturnType<typeof createWorkspace>} workspace
 * @property {string} historyUrl
 * @property {boolean} [production]
 * @property {boolean} [withPasscode]   default true
 * @property {{ ms: number }} [clock]
 * @property {{ writesPerMinute?: number, startsPerMinute?: number }} [limits]
 */

/**
 * Starts the API on a random local port.
 * @param {ApiOptions} options
 */
export async function startApi({ workspace, historyUrl, production = false, withPasscode = true, clock = { ms: START_MS }, limits }) {
  /** @type {Record<string, string>} */
  const env = { SESSION_SECRET: TEST_SECRET, TURSO_DATABASE_URL: historyUrl, BANK_PATH: workspace.bankPath };
  if (withPasscode) env.APP_PASSCODE = TEST_PASSCODE;
  if (production) env.NODE_ENV = 'production';
  const config = loadConfig(env);
  const history = openHistory({ url: historyUrl });
  const app = createApp({
    config, bank: workspace.bank, history, now: () => clock.ms,
    limits: limits ?? { writesPerMinute: 10_000, startsPerMinute: 10_000 },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  const base = ['http://127.0.0.1:', String(address.port)].join('');
  /** @type {string[]} */
  const bodies = [];

  /**
   * @param {string} method
   * @param {string} path
   * @param {{ body?: unknown, cookie?: string, headers?: Record<string, string> }} [init]
   */
  async function call(method, path, init = {}) {
    /** @type {Record<string, string>} */
    const headers = { ...(init.headers ?? {}) };
    if (method !== 'GET' && !('content-type' in headers)) headers['content-type'] = 'application/json';
    if (init.cookie) headers.cookie = init.cookie;
    const res = await fetch([base, path].join(''), {
      method,
      headers,
      body: method === 'GET' ? undefined : JSON.stringify(init.body ?? {}),
    });
    const text = await res.text();
    bodies.push(text);
    /** @type {any} */
    const json = parseJson(text);
    return { status: res.status, headers: res.headers, text, json };
  }

  async function login() {
    const res = await call('POST', '/api/v1/session', { body: { passcode: TEST_PASSCODE } });
    if (res.status !== 200) throw new Error(['login failed with status ', String(res.status)].join(''));
    const setCookie = res.headers.get('set-cookie') ?? '';
    return setCookie.split(';')[0];
  }

  return {
    base, clock, history, call, login, bodies,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      history.close();
    },
  };
}

/**
 * Counts rows in every history table, read through a separate connection.
 * @param {string} historyUrl
 * @returns {Promise<Record<string, number>>}
 */
export async function countRows(historyUrl) {
  const client = createClient({ url: historyUrl });
  try {
    /** @type {Record<string, number>} */
    const counts = {};
    for (const table of ['attempts', 'attempt_items', 'login_failures', 'problem_reports', 'schema_migrations']) {
      const sql = ['SELECT COUNT(*) AS n FROM ', table].join('');
      const result = await client.execute(sql);
      counts[table] = Number(result.rows[0].n);
    }
    return counts;
  } finally {
    client.close();
  }
}

/**
 * Runs one read query against the history file through a separate connection.
 * @param {string} historyUrl
 * @param {string} sql
 * @param {import('@libsql/client').InArgs} [args]
 */
export async function queryRows(historyUrl, sql, args = []) {
  const client = createClient({ url: historyUrl });
  try {
    return (await client.execute({ sql, args })).rows;
  } finally {
    client.close();
  }
}

/**
 * Finds the letter of the correct option for a public question by matching
 * option text against the bank (tests only; the API never reveals it).
 * @param {import('../../server/db/bank.js').BankRepository} bank
 * @param {{ id: string, options: { letter: string, text: string }[] }} question
 * @returns {string}
 */
export function correctLetterOf(bank, question) {
  const full = bank.getQuestions([question.id])[0];
  const correct = full.options.find((option) => option.correct);
  const shown = question.options.find((option) => option.text === correct?.text);
  if (!shown) throw new Error(['correct option not shown for ', question.id].join(''));
  return shown.letter;
}

/**
 * @param {string} letter
 * @param {{ letter: string }[]} options
 * @returns {string} a different letter among those shown
 */
export function wrongLetter(letter, options) {
  return /** @type {{ letter: string }} */ (options.find((option) => option.letter !== letter)).letter;
}

/**
 * @param {string} text
 * @returns {any} parsed JSON, or null for an empty or non-JSON body
 */
function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}
