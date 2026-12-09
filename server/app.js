import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { securityHeaders } from './headers.js';
import { SESSION_COOKIE, createSecurity, readCookie, requireSameOriginJson } from './security.js';
import { openBank } from './db/bank.js';
import { openHistory } from './db/history.js';
import { createAttemptsRouter } from './routes/attempts.js';
import { createDemoRouter } from './routes/demo.js';
import { createFiguresRouter } from './routes/figures.js';
import { createHealthRouter } from './routes/health.js';
import { createHistoryRouter } from './routes/history.js';
import { createReportsRouter } from './routes/reports.js';
import { createSessionRouter } from './routes/session.js';

/** Default request limits per client IP per minute (memory store, per instance). */
export const DEFAULT_LIMITS = Object.freeze({ writesPerMinute: 120, startsPerMinute: 20 });
const MINUTE_MS = 60 * 1000;

/**
 * @typedef {object} AppDeps
 * @property {import('./config.js').Config} config
 * @property {import('./db/bank.js').BankRepository} [bank]           Injected in tests; otherwise opened on first use.
 * @property {import('./db/history.js').HistoryRepository} [history]  Injected in tests; otherwise opened on first use.
 * @property {() => number} [now]                                      Server clock in ms; injected in tests.
 * @property {{ writesPerMinute?: number, startsPerMinute?: number }} [limits]
 */

/**
 * @param {number} limit
 * @returns {import('express').RequestHandler}
 */
function perMinuteLimit(limit) {
  return rateLimit({
    windowMs: MINUTE_MS,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: 'rate_limited' });
    },
  });
}

/**
 * Builds the Express app. Dependencies are passed in so tests can use a
 * throwaway history database, a small test bank and a fake clock. Nothing
 * that matters is kept in memory between requests: the bank and history
 * handles are opened lazily, once per instance.
 *
 * @param {AppDeps} deps
 */
export function createApp({ config, bank, history, now, limits }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Vercel sits in front; needed for the client IP in rate limits.
  app.use(securityHeaders);

  /** @type {import('./db/bank.js').BankRepository | undefined} */
  let bankHandle = bank;
  /** @type {import('./db/history.js').HistoryRepository | undefined} */
  let historyHandle = history;

  const security = createSecurity({ sessionSecret: config.sessionSecret, passcode: config.passcode });
  const writesPerMinute = limits?.writesPerMinute ?? DEFAULT_LIMITS.writesPerMinute;
  const startsPerMinute = limits?.startsPerMinute ?? DEFAULT_LIMITS.startsPerMinute;

  /** @type {import('./routes/context.js').RouteContext} */
  const ctx = {
    config,
    security,
    now: now ?? Date.now,
    getBank() {
      bankHandle ??= openBank(config.bankPath);
      return bankHandle;
    },
    peekHistory() {
      historyHandle ??= openHistory({ url: config.historyUrl, authToken: config.historyAuthToken });
      return historyHandle;
    },
    async getHistory() {
      const handle = ctx.peekHistory();
      await handle.ready();
      return handle;
    },
    limits: { writes: perMinuteLimit(writesPerMinute), starts: perMinuteLimit(startsPerMinute) },
  };

  const api = express.Router();
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.locals.owner = security.verifySession(readCookie(req, SESSION_COOKIE), ctx.now());
    next();
  });
  api.use(requireSameOriginJson);
  api.use(express.json({ limit: '4kb', strict: true }));

  api.use(createHealthRouter(ctx));
  api.use(createSessionRouter(ctx));
  api.use(createAttemptsRouter(ctx));
  api.use(createDemoRouter(ctx));
  api.use(createHistoryRouter(ctx));
  api.use(createReportsRouter(ctx));
  api.use(createFiguresRouter(ctx));

  api.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.use('/api/v1', api);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  /** @type {import('express').ErrorRequestHandler} */
  const onError = (err, _req, res, _next) => {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) {
      // Name and message only: never the request, its body, cookies or the stack.
      const name = err instanceof Error ? err.name : 'Error';
      const message = err instanceof Error ? err.message.slice(0, 200) : 'non-error thrown';
      console.error('Unhandled error:', name, message);
    }
    if (res.headersSent) return;
    res.status(status).json({ error: status === 500 ? 'server_error' : status === 413 ? 'payload_too_large' : 'bad_request' });
  };
  app.use(onError);

  return app;
}
