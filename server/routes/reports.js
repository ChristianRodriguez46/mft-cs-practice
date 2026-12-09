/**
 * Problem reports: the owner flags a question whose figure, text or answer
 * looks wrong, lists open reports and marks them fixed.
 */
import { randomUUID } from 'node:crypto';
import express from 'express';
import { isReportId, validateReport } from '../contracts.js';
import { isEmptyBody, requireOwner, sendInvalid } from './context.js';

const STEM_PREVIEW_CHARS = 140;

/**
 * @param {import('./context.js').RouteContext} ctx
 */
export function createReportsRouter(ctx) {
  const router = express.Router();

  router.post('/reports', requireOwner, ctx.limits.writes, async (req, res) => {
    const input = validateReport(req.body);
    if (!input.ok) {
      sendInvalid(res, input.errors);
      return;
    }
    if (ctx.getBank().getQuestions([input.value.questionId]).length === 0) {
      sendInvalid(res, ['questionId is not in the bank']);
      return;
    }
    const history = await ctx.getHistory();
    const id = randomUUID();
    await history.addReport({ ...input.value, id, createdAt: ctx.now() });
    res.status(201).json({ id });
  });

  router.get('/reports', requireOwner, async (req, res) => {
    const includeFixed = req.query.status === 'all';
    const history = await ctx.getHistory();
    const reports = await history.listReports({ includeFixed });
    const questions = new Map(ctx.getBank().getQuestions([...new Set(reports.map((r) => r.questionId))]).map((q) => [q.id, q]));
    res.json({
      reports: reports.map((report) => {
        const question = questions.get(report.questionId);
        return {
          ...report,
          createdAt: new Date(report.createdAt).toISOString(),
          fixedAt: report.fixedAt === null ? null : new Date(report.fixedAt).toISOString(),
          question: question
            ? { source: question.source, topic: question.topic, stem: question.stem.slice(0, STEM_PREVIEW_CHARS), figureFiles: question.figures.map((f) => f.file) }
            : null,
        };
      }),
    });
  });

  router.post('/reports/:id/fixed', requireOwner, ctx.limits.writes, async (req, res) => {
    if (!isReportId(req.params.id) || !isEmptyBody(req.body)) {
      sendInvalid(res, ['report id or body is not valid']);
      return;
    }
    const history = await ctx.getHistory();
    if (!(await history.markReportFixed(req.params.id, ctx.now()))) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.status(204).end();
  });

  return router;
}
