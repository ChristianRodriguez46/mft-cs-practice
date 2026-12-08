/**
 * Owner session: unlock with the passcode, check, and lock again.
 */
import express from 'express';
import { readCookie, LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS, SESSION_COOKIE, SESSION_MAX_AGE_MS } from '../security.js';
import { sendInvalid } from './context.js';

const MAX_PASSCODE_CHARS = 200;

/**
 * @param {unknown} body
 * @returns {{ ok: true, passcode: string } | { ok: false, errors: string[] }}
 */
function validateUnlock(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, errors: ['body must be a JSON object'] };
  const keys = Object.keys(body);
  const errors = keys.filter((key) => key !== 'passcode').map((key) => ['unknown field: ', key.slice(0, 40)].join(''));
  const { passcode } = /** @type {Record<string, unknown>} */ (body);
  if (typeof passcode !== 'string' || passcode.length < 1 || passcode.length > MAX_PASSCODE_CHARS) errors.push('passcode must be 1 to 200 characters');
  if (errors.length) return { ok: false, errors };
  return { ok: true, passcode: /** @type {string} */ (passcode) };
}

/**
 * @param {import('./context.js').RouteContext} ctx
 */
export function createSessionRouter(ctx) {
  const router = express.Router();

  /**
   * @param {import('express').Request} req
   * @returns {import('express').CookieOptions}
   */
  const cookieOptions = (req) => ({
    httpOnly: true,
    secure: ctx.config.production || req.secure,
    sameSite: 'lax',
    path: '/',
  });

  router.get('/session', (_req, res) => {
    res.json({ owner: res.locals.owner === true, ownerModeAvailable: ctx.security.ownerModeAvailable });
  });

  router.post('/session', ctx.limits.writes, async (req, res) => {
    if (!ctx.security.ownerModeAvailable) {
      res.status(403).json({ error: 'owner_mode_unavailable' });
      return;
    }
    const input = validateUnlock(req.body);
    if (!input.ok) {
      sendInvalid(res, input.errors);
      return;
    }
    const history = await ctx.getHistory();
    const nowMs = ctx.now();
    const ipHash = ctx.security.hashIp(req.ip ?? 'unknown');
    const failures = await history.recentLoginFailures(ipHash, nowMs - LOGIN_FAILURE_WINDOW_MS, LOGIN_FAILURE_LIMIT);
    if (failures.length >= LOGIN_FAILURE_LIMIT) {
      // Blocked until the oldest of the counted failures leaves the window.
      const oldestCounted = failures[LOGIN_FAILURE_LIMIT - 1];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestCounted + LOGIN_FAILURE_WINDOW_MS - nowMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'too_many_attempts', retryAfterSeconds });
      return;
    }
    if (!ctx.security.passcodeMatches(input.passcode)) {
      await history.recordLoginFailure(ipHash, nowMs);
      res.status(401).json({ error: 'wrong_passcode' });
      return;
    }
    res.cookie(SESSION_COOKIE, ctx.security.signSession(nowMs), { ...cookieOptions(req), maxAge: SESSION_MAX_AGE_MS });
    res.json({ owner: true, ownerModeAvailable: true });
  });

  router.delete('/session', ctx.limits.writes, (req, res) => {
    // Only clear a cookie that exists, so visitors never receive a Set-Cookie header.
    if (readCookie(req, SESSION_COOKIE) !== undefined) res.clearCookie(SESSION_COOKIE, cookieOptions(req));
    res.status(204).end();
  });

  return router;
}
