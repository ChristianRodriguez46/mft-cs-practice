/**
 * Question figures, served from the read-only bank by validated name only.
 */
import express from 'express';
import { FIGURE_KEY } from '../contracts.js';

const FIGURE_CACHE_CONTROL = 'public, max-age=86400';

/**
 * @param {import('./context.js').RouteContext} ctx
 */
export function createFiguresRouter(ctx) {
  const router = express.Router();

  router.get('/figures/:name', (req, res) => {
    const key = ['figures/', String(req.params.name)].join('');
    const figure = FIGURE_KEY.test(key) ? ctx.getBank().getFigure(key) : null;
    if (!figure || figure.mime !== 'image/png') {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', FIGURE_CACHE_CONTROL);
    res.end(Buffer.from(figure.data.buffer, figure.data.byteOffset, figure.data.byteLength));
  });

  return router;
}
