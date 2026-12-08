/**
 * Reads and checks environment variables once, at startup.
 * In production a missing or weak secret stops the app instead of running insecurely.
 */

/**
 * @typedef {object} Config
 * @property {boolean} production
 * @property {string} bankPath          Path to the read-only question bank (SQLite).
 * @property {string} historyUrl        libSQL URL: libsql://... (Turso) or file:... (local).
 * @property {string | undefined} historyAuthToken
 * @property {string | undefined} passcode      Owner passcode; undefined disables owner mode locally.
 * @property {string} sessionSecret     HMAC key for the session cookie and demo tokens.
 */

const DEV_SECRET = 'development-only-secret-do-not-use-in-production';

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Config}
 */
export function loadConfig(env) {
  const production = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
  const passcode = env.APP_PASSCODE || undefined;
  const sessionSecret = env.SESSION_SECRET || (production ? '' : DEV_SECRET);
  const historyUrl = env.TURSO_DATABASE_URL || (production ? '' : 'file:.data/history.db');

  if (production) {
    /** @type {string[]} */
    const problems = [];
    if (!passcode || passcode.length < 12) problems.push('APP_PASSCODE must be set and at least 12 characters');
    if (sessionSecret.length < 32) problems.push('SESSION_SECRET must be set and at least 32 characters');
    if (!historyUrl) problems.push('TURSO_DATABASE_URL must be set');
    if (historyUrl.startsWith('libsql:') && !env.TURSO_AUTH_TOKEN) problems.push('TURSO_AUTH_TOKEN must be set');
    if (problems.length) throw new Error(`Configuration error: ${problems.join('; ')}`);
  }

  return {
    production,
    bankPath: env.BANK_PATH || 'data/bank.sqlite',
    historyUrl,
    historyAuthToken: env.TURSO_AUTH_TOKEN || undefined,
    passcode,
    sessionSecret,
  };
}
