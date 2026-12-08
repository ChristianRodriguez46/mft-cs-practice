import express from 'express';
import { securityHeaders } from './headers.js';

/**
 * Builds the Express app. Dependencies are passed in so tests can use a
 * throwaway history database and a small test bank.
 *
 * @param {{ config: import('./config.js').Config }} deps
 */
export function createApp({ config }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Vercel sits in front; needed for the client IP in rate limits.
  app.use(securityHeaders);

  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '4kb', strict: true }));

  api.get('/health', (_req, res) => {
    res.json({ ok: true, mode: config.production ? 'production' : 'development' });
  });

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
    if (status === 500) console.error('Unhandled error:', err instanceof Error ? err.message : err);
    res.status(status).json({ error: status === 500 ? 'server_error' : 'bad_request' });
  };
  app.use(onError);

  return app;
}
