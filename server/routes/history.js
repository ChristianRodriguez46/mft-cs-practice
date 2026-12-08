/**
 * Owner history: submitted attempts and the statistics built from them.
 */
import express from 'express';
import { requireOwner } from './context.js';

/**
 * @param {import('./context.js').RouteContext} ctx
 */
export function createHistoryRouter(ctx) {
  const router = express.Router();

  router.get('/history', requireOwner, async (_req, res) => {
    const history = await ctx.getHistory();
    res.json({ attempts: await history.listAttempts() });
  });

  router.get('/stats', requireOwner, async (_req, res) => {
    const history = await ctx.getHistory();
    res.json(await history.stats());
  });

  return router;
}
