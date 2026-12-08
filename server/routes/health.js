/**
 * Health check: reports whether the bank and the history database answer,
 * without revealing configuration or error details.
 */
import express from 'express';

/**
 * @param {import('./context.js').RouteContext} ctx
 */
export function createHealthRouter(ctx) {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    const bankCount = countBank(ctx);
    const historyOk = await pingHistory(ctx);
    const ok = bankCount > 0 && historyOk;
    res.status(ok ? 200 : 503).json({
      ok,
      mode: ctx.config.production ? 'production' : 'development',
      bank: bankCount,
      history: historyOk ? 'ok' : 'unavailable',
    });
  });

  return router;
}

/**
 * @param {import('./context.js').RouteContext} ctx
 * @returns {number} questions in the bank, 0 when it cannot be opened
 */
function countBank(ctx) {
  try {
    return ctx.getBank().count();
  } catch {
    return 0;
  }
}

/**
 * @param {import('./context.js').RouteContext} ctx
 * @returns {Promise<boolean>}
 */
async function pingHistory(ctx) {
  try {
    return await ctx.peekHistory().ping();
  } catch {
    return false;
  }
}
