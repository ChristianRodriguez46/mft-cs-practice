/**
 * Repository over the owner's history database (Turso in production, a local
 * libSQL file in development and tests). The app only inserts and updates
 * rows here; the only delete prunes passcode-failure rows older than 24 hours. Every statement uses ? placeholders.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from '@libsql/client';
import { CONTENT_AREAS, PACE_MS_PER_QUESTION, RECENT_ATTEMPTS, TEST_DURATION_MS } from '../contracts.js';
import { MIGRATIONS } from './migrations/index.js';

/** @typedef {import('../contracts.js').ContentArea} ContentArea */
/** @typedef {import('../contracts.js').AttemptKind} AttemptKind */
/** @typedef {import('../contracts.js').HintRound} HintRound */
/** @typedef {import('../contracts.js').HistorySnapshot} HistorySnapshot */
/** @typedef {import('@libsql/client').Row} Row */
/** @typedef {import('@libsql/client').InStatement} InStatement */

/** @typedef {'in_progress' | 'submitted' | 'abandoned'} AttemptStatus */

/**
 * @typedef {object} AttemptRecord
 * @property {string} id
 * @property {AttemptKind} kind
 * @property {HintRound} hintRound
 * @property {number} seed
 * @property {string[]} notes
 * @property {number} createdAt       ms since epoch
 * @property {number} deadlineAt      ms since epoch
 * @property {number | null} submittedAt
 * @property {AttemptStatus} status
 * @property {number | null} total
 * @property {number | null} correct
 */

/**
 * @typedef {object} ItemRecord
 * @property {number} pos
 * @property {string} questionId
 * @property {ContentArea} contentArea
 * @property {string[]} shownOptions   Option ids in display order.
 * @property {string | null} chosenLetter
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {boolean} hinted
 * @property {number} timeMs
 * @property {boolean | null} isCorrect  null until the attempt is submitted.
 */

/**
 * @typedef {object} NewAttempt
 * @property {string} id
 * @property {AttemptKind} kind
 * @property {HintRound} hintRound
 * @property {number} seed
 * @property {string[]} notes
 * @property {number} createdAt
 * @property {number} deadlineAt
 * @property {{ pos: number, questionId: string, contentArea: ContentArea, shownOptions: string[] }[]} items
 */

/**
 * @typedef {object} SaveItemInput
 * @property {string} attemptId
 * @property {number} pos
 * @property {string | null} letter
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {number} timeMs          Already clamped to the per-item maximum.
 * @property {number} elapsedCapMs    The whole attempt's items may not sum past this.
 * @property {number} updatedAt
 */

/**
 * @typedef {object} AttemptSummary
 * @property {string} id
 * @property {AttemptKind} kind
 * @property {HintRound} hintRound
 * @property {string} startedAt
 * @property {string} submittedAt
 * @property {number} total
 * @property {number} correct
 * @property {number} percent
 * @property {number} timeUsedMs
 */

/**
 * @typedef {object} HistoryStats
 * @property {number} paceMsPerQuestion
 * @property {{ area: ContentArea, seen: number, correct: number, avgTimeMs: number | null, timedCount: number,
 *   trend: { attemptId: string, submittedAt: string, correct: number, total: number }[] }[]} areas
 * @property {{ id: string, contentArea: ContentArea, seen: number, correct: number, lastCorrect: boolean | null }[]} questions
 */

/**
 * @typedef {import('../contracts.js').NewReportRequest & { id: string, createdAt: number }} NewReport
 */

/**
 * @typedef {object} ReportRecord
 * @property {string} id
 * @property {number} createdAt
 * @property {string} questionId
 * @property {string | null} attemptId
 * @property {'test' | 'review'} page
 * @property {import('../contracts.js').ReportKind} kind
 * @property {string} message
 * @property {string[]} figures
 * @property {string | null} viewport
 * @property {'open' | 'fixed'} status
 * @property {number | null} fixedAt
 */

/**
 * @typedef {object} HistoryRepository
 * @property {() => Promise<boolean>} ping
 * @property {() => Promise<void>} ready
 * @property {(ipHash: string, sinceMs: number, limit: number) => Promise<number[]>} recentLoginFailures
 * @property {(ipHash: string, atMs: number) => Promise<void>} recordLoginFailure   Also prunes rows older than 24 h.
 * @property {() => Promise<AttemptRecord | null>} findInProgress
 * @property {(id: string) => Promise<AttemptRecord | null>} getAttempt
 * @property {(id: string) => Promise<ItemRecord[]>} getItems
 * @property {(attempt: NewAttempt) => Promise<boolean>} createAttempt   false when another attempt is already in progress.
 * @property {(input: SaveItemInput) => Promise<boolean>} saveItem
 * @property {(attemptId: string, pos: number, atMs: number) => Promise<boolean>} markHinted
 * @property {(attemptId: string, submittedAt: number, graded: { pos: number, isCorrect: boolean }[]) => Promise<boolean>} submitAttempt
 * @property {(attemptId: string) => Promise<boolean>} abandonAttempt
 * @property {() => Promise<HistorySnapshot>} snapshot
 * @property {(limit?: number) => Promise<AttemptSummary[]>} listAttempts
 * @property {() => Promise<HistoryStats>} stats
 * @property {(report: NewReport) => Promise<void>} addReport
 * @property {(options: { includeFixed: boolean, limit?: number }) => Promise<ReportRecord[]>} listReports   Newest first.
 * @property {(id: string, atMs: number) => Promise<boolean>} markReportFixed   false when no open report has this id.
 * @property {() => Promise<{ exportedAt: string, schemaVersion: number, attempts: Record<string, unknown>[], items: Record<string, unknown>[], reports: Record<string, unknown>[] }>} exportAll
 * @property {() => void} close
 */

const SQL_CREATE_MIGRATIONS = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  description TEXT NOT NULL,
  applied_at INTEGER NOT NULL
)`;
const SQL_APPLIED_VERSIONS = 'SELECT version FROM schema_migrations';
const SQL_RECORD_MIGRATION = 'INSERT OR IGNORE INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)';

const SQL_RECENT_FAILURES = 'SELECT at FROM login_failures WHERE ip_hash = ? AND at > ? ORDER BY at DESC LIMIT ?';
const SQL_INSERT_FAILURE = 'INSERT INTO login_failures (ip_hash, at) VALUES (?, ?)';
// The one DELETE in the app: failure rows are kept no longer than needed for
// rate limiting, so no record about visitors outlives a day.
const SQL_PRUNE_FAILURES = 'DELETE FROM login_failures WHERE at < ?';
/** Passcode failure rows older than this are removed on the next failure. */
export const LOGIN_FAILURE_RETENTION_MS = 24 * 60 * 60 * 1000;

const ATTEMPT_COLUMNS = 'id, kind, hint_round, seed, notes_json, created_at, deadline_at, submitted_at, status, total, correct';
const SQL_IN_PROGRESS = ['SELECT', ATTEMPT_COLUMNS, "FROM attempts WHERE status = 'in_progress' LIMIT 1"].join(' ');
const SQL_ATTEMPT_BY_ID = ['SELECT', ATTEMPT_COLUMNS, 'FROM attempts WHERE id = ?'].join(' ');
const SQL_ITEMS_BY_ATTEMPT = `SELECT pos, question_id, content_area, shown_options, chosen_letter, flagged, guessed, hinted, time_ms, is_correct
  FROM attempt_items WHERE attempt_id = ? ORDER BY pos`;
const SQL_INSERT_ATTEMPT = `INSERT INTO attempts (id, kind, hint_round, seed, notes_json, created_at, deadline_at, status)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'in_progress')`;
const SQL_INSERT_ITEM = `INSERT INTO attempt_items (attempt_id, pos, question_id, content_area, shown_options, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)`;

// One statement, so the time budget check and the write cannot interleave
// with another save: the item's time may only grow, and all items of the
// attempt together never exceed the elapsed time cap.
const SQL_SAVE_ITEM = `UPDATE attempt_items
  SET chosen_letter = ?, flagged = ?, guessed = ?, updated_at = ?,
    time_ms = MAX(time_ms, MIN(?, MAX(0, ? - (
      SELECT COALESCE(SUM(other.time_ms), 0) FROM attempt_items AS other
      WHERE other.attempt_id = ? AND other.pos <> ?))))
  WHERE attempt_id = ? AND pos = ?
    AND EXISTS (SELECT 1 FROM attempts WHERE id = ? AND status = 'in_progress')`;
const SQL_MARK_HINTED = `UPDATE attempt_items SET hinted = 1, updated_at = ?
  WHERE attempt_id = ? AND pos = ?
    AND EXISTS (SELECT 1 FROM attempts WHERE id = ? AND status = 'in_progress')`;
const SQL_GRADE_ITEM = `UPDATE attempt_items SET is_correct = ?
  WHERE attempt_id = ? AND pos = ?
    AND EXISTS (SELECT 1 FROM attempts WHERE id = ? AND status = 'in_progress')`;
const SQL_SUBMIT_ATTEMPT = `UPDATE attempts SET status = 'submitted', submitted_at = ?, total = ?, correct = ?
  WHERE id = ? AND status = 'in_progress'`;
const SQL_ABANDON_ATTEMPT = "UPDATE attempts SET status = 'abandoned' WHERE id = ? AND status = 'in_progress'";

const SQL_SNAPSHOT_ROWS = `SELECT i.question_id, i.is_correct, i.flagged, a.id AS attempt_id
  FROM attempt_items AS i JOIN attempts AS a ON a.id = i.attempt_id
  WHERE a.status = 'submitted'
  ORDER BY a.submitted_at DESC, a.created_at DESC, i.pos`;
const SQL_LIST_SUBMITTED = `SELECT id, kind, hint_round, created_at, submitted_at, total, correct
  FROM attempts WHERE status = 'submitted' ORDER BY submitted_at DESC, created_at DESC LIMIT ?`;
const SQL_AREA_TREND = `SELECT a.id AS attempt_id, a.submitted_at, i.content_area,
    COUNT(*) AS total, COALESCE(SUM(i.is_correct), 0) AS correct
  FROM attempt_items AS i JOIN attempts AS a ON a.id = i.attempt_id
  WHERE a.status = 'submitted'
  GROUP BY a.id, i.content_area
  ORDER BY a.submitted_at, a.created_at`;
const SQL_AREA_TIME = `SELECT i.content_area, AVG(i.time_ms) AS avg_time_ms, COUNT(*) AS timed
  FROM attempt_items AS i JOIN attempts AS a ON a.id = i.attempt_id
  WHERE a.status = 'submitted' AND i.time_ms > 0
  GROUP BY i.content_area`;
const SQL_EXPORT_ATTEMPTS = ['SELECT', ATTEMPT_COLUMNS, 'FROM attempts ORDER BY created_at'].join(' ');
const SQL_EXPORT_ITEMS = `SELECT attempt_id, pos, question_id, content_area, shown_options, chosen_letter, flagged, guessed,
    hinted, time_ms, updated_at, is_correct
  FROM attempt_items ORDER BY attempt_id, pos`;
const REPORT_COLUMNS = 'id, created_at, question_id, attempt_id, page, kind, message, figures_json, viewport, status, fixed_at';
const SQL_INSERT_REPORT = `INSERT INTO problem_reports (id, created_at, question_id, attempt_id, page, kind, message, figures_json, viewport)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const SQL_LIST_OPEN_REPORTS = ['SELECT', REPORT_COLUMNS, "FROM problem_reports WHERE status = 'open' ORDER BY created_at DESC LIMIT ?"].join(' ');
const SQL_LIST_ALL_REPORTS = ['SELECT', REPORT_COLUMNS, 'FROM problem_reports ORDER BY created_at DESC LIMIT ?'].join(' ');
const SQL_FIX_REPORT = "UPDATE problem_reports SET status = 'fixed', fixed_at = ? WHERE id = ? AND status = 'open'";
const SQL_EXPORT_REPORTS = ['SELECT', REPORT_COLUMNS, 'FROM problem_reports ORDER BY created_at'].join(' ');
const SQL_PING = 'SELECT 1 AS ok';

const DEFAULT_LIST_LIMIT = 200;

/**
 * For a local `file:` URL, returns the file path so its folder can be created.
 * @param {string} url
 * @returns {string | null}
 */
export function localPathOf(url) {
  if (!url.startsWith('file:')) return null;
  const rest = url.slice('file:'.length).split('?')[0];
  if (rest.startsWith('//')) return decodeURIComponent(rest.replace(/^\/\/[^/]*/, ''));
  return decodeURIComponent(rest);
}

/**
 * Opens the history database. The connection is lazy: nothing touches the
 * database until the first query, and migrations run once, on ready().
 * @param {{ url: string, authToken?: string }} options
 * @returns {HistoryRepository}
 */
export function openHistory({ url, authToken }) {
  if (typeof url !== 'string' || url.length === 0) throw new Error('History database URL is not configured.');
  const localPath = localPathOf(url);
  if (localPath) mkdirSync(dirname(localPath), { recursive: true });
  const client = createClient(authToken ? { url, authToken } : { url });

  /** @type {Promise<void> | null} */
  let migrating = null;

  async function migrate() {
    await client.execute(SQL_CREATE_MIGRATIONS);
    const applied = new Set((await client.execute(SQL_APPLIED_VERSIONS)).rows.map((row) => Number(row.version)));
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      /** @type {InStatement[]} */
      const statements = [
        ...migration.statements,
        { sql: SQL_RECORD_MIGRATION, args: [migration.version, migration.description, Date.now()] },
      ];
      await client.batch(statements, 'write');
    }
  }

  /**
   * @param {string} sql
   * @param {import('@libsql/client').InArgs} [args]
   */
  async function query(sql, args = []) {
    return client.execute({ sql, args });
  }

  /** @returns {Promise<HistorySnapshot>} */
  async function snapshot() {
    const { rows } = await query(SQL_SNAPSHOT_ROWS);
    /** @type {HistorySnapshot} */
    const result = { recentIds: new Set(), perQuestion: new Map(), missedIds: new Set(), flaggedIds: new Set() };
    /** @type {string[]} */
    const recentAttempts = [];
    for (const row of rows) {
      const attemptId = String(row.attempt_id);
      const questionId = String(row.question_id);
      const isCorrect = Number(row.is_correct) === 1;
      if (!recentAttempts.includes(attemptId) && recentAttempts.length < RECENT_ATTEMPTS) recentAttempts.push(attemptId);
      if (recentAttempts.includes(attemptId)) result.recentIds.add(questionId);
      const stats = result.perQuestion.get(questionId);
      if (stats) {
        stats.seen += 1;
        if (isCorrect) stats.correct += 1;
        continue;
      }
      // Rows arrive newest first, so the first row per question is its most recent showing.
      result.perQuestion.set(questionId, { seen: 1, correct: isCorrect ? 1 : 0, lastCorrect: isCorrect });
      if (!isCorrect) result.missedIds.add(questionId);
      if (Number(row.flagged) === 1) result.flaggedIds.add(questionId);
    }
    return result;
  }

  return {
    async ping() {
      try {
        const { rows } = await client.execute(SQL_PING);
        return Number(rows[0]?.ok) === 1;
      } catch {
        return false;
      }
    },

    ready() {
      if (!migrating) {
        migrating = migrate().catch((error) => {
          migrating = null;
          throw error;
        });
      }
      return migrating;
    },

    async recentLoginFailures(ipHash, sinceMs, limit) {
      const { rows } = await query(SQL_RECENT_FAILURES, [ipHash, sinceMs, limit]);
      return rows.map((row) => Number(row.at));
    },

    async recordLoginFailure(ipHash, atMs) {
      await client.batch([
        { sql: SQL_PRUNE_FAILURES, args: [atMs - LOGIN_FAILURE_RETENTION_MS] },
        { sql: SQL_INSERT_FAILURE, args: [ipHash, atMs] },
      ], 'write');
    },

    async findInProgress() {
      const { rows } = await query(SQL_IN_PROGRESS);
      return rows[0] ? toAttempt(rows[0]) : null;
    },

    async getAttempt(id) {
      const { rows } = await query(SQL_ATTEMPT_BY_ID, [id]);
      return rows[0] ? toAttempt(rows[0]) : null;
    },

    async getItems(id) {
      const { rows } = await query(SQL_ITEMS_BY_ATTEMPT, [id]);
      return rows.map(toItem);
    },

    async createAttempt(attempt) {
      /** @type {InStatement[]} */
      const statements = [
        {
          sql: SQL_INSERT_ATTEMPT,
          args: [attempt.id, attempt.kind, attempt.hintRound, attempt.seed, JSON.stringify(attempt.notes), attempt.createdAt, attempt.deadlineAt],
        },
        ...attempt.items.map((item) => ({
          sql: SQL_INSERT_ITEM,
          args: [attempt.id, item.pos, item.questionId, item.contentArea, JSON.stringify(item.shownOptions), attempt.createdAt],
        })),
      ];
      try {
        await client.batch(statements, 'write');
        return true;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },

    async saveItem(input) {
      const result = await query(SQL_SAVE_ITEM, [
        input.letter, input.flagged ? 1 : 0, input.guessed ? 1 : 0, input.updatedAt,
        input.timeMs, input.elapsedCapMs, input.attemptId, input.pos,
        input.attemptId, input.pos, input.attemptId,
      ]);
      return result.rowsAffected === 1;
    },

    async markHinted(attemptId, pos, atMs) {
      const result = await query(SQL_MARK_HINTED, [atMs, attemptId, pos, attemptId]);
      return result.rowsAffected === 1;
    },

    async submitAttempt(attemptId, submittedAt, graded) {
      const correct = graded.filter((item) => item.isCorrect).length;
      /** @type {InStatement[]} */
      const statements = [
        ...graded.map((item) => ({ sql: SQL_GRADE_ITEM, args: [item.isCorrect ? 1 : 0, attemptId, item.pos, attemptId] })),
        { sql: SQL_SUBMIT_ATTEMPT, args: [submittedAt, graded.length, correct, attemptId] },
      ];
      const results = await client.batch(statements, 'write');
      return results[results.length - 1].rowsAffected === 1;
    },

    async abandonAttempt(attemptId) {
      const result = await query(SQL_ABANDON_ATTEMPT, [attemptId]);
      return result.rowsAffected === 1;
    },

    snapshot,

    async listAttempts(limit = DEFAULT_LIST_LIMIT) {
      const { rows } = await query(SQL_LIST_SUBMITTED, [limit]);
      return rows.map((row) => {
        const total = Number(row.total);
        const correct = Number(row.correct);
        const createdAt = Number(row.created_at);
        const submittedAt = Number(row.submitted_at);
        return {
          id: String(row.id),
          kind: /** @type {AttemptKind} */ (String(row.kind)),
          hintRound: /** @type {HintRound} */ (Number(row.hint_round)),
          startedAt: new Date(createdAt).toISOString(),
          submittedAt: new Date(submittedAt).toISOString(),
          total,
          correct,
          percent: total === 0 ? 0 : Math.round((correct / total) * 1000) / 10,
          timeUsedMs: Math.min(Math.max(0, submittedAt - createdAt), TEST_DURATION_MS),
        };
      });
    },

    async stats() {
      const [trendResult, timeResult, history] = await Promise.all([query(SQL_AREA_TREND), query(SQL_AREA_TIME), snapshot()]);
      /** @type {Map<string, HistoryStats['areas'][number]>} */
      const areas = new Map(CONTENT_AREAS.map((area) => [area, {
        area: /** @type {ContentArea} */ (area), seen: 0, correct: 0, avgTimeMs: null, timedCount: 0, trend: [],
      }]));
      for (const row of trendResult.rows) {
        const entry = areas.get(String(row.content_area));
        if (!entry) continue;
        const total = Number(row.total);
        const correct = Number(row.correct);
        entry.seen += total;
        entry.correct += correct;
        entry.trend.push({ attemptId: String(row.attempt_id), submittedAt: new Date(Number(row.submitted_at)).toISOString(), correct, total });
      }
      for (const row of timeResult.rows) {
        const entry = areas.get(String(row.content_area));
        if (!entry) continue;
        entry.avgTimeMs = Math.round(Number(row.avg_time_ms));
        entry.timedCount = Number(row.timed);
      }
      const areaOf = await questionAreas();
      const questions = [...history.perQuestion].map(([id, stats]) => ({
        id,
        contentArea: /** @type {ContentArea} */ (areaOf.get(id) ?? 'Other Topics'),
        seen: stats.seen,
        correct: stats.correct,
        lastCorrect: stats.lastCorrect,
      }));
      return { paceMsPerQuestion: PACE_MS_PER_QUESTION, areas: [...areas.values()], questions };
    },

    async addReport(report) {
      await query(SQL_INSERT_REPORT, [
        report.id, report.createdAt, report.questionId, report.attemptId, report.page, report.kind,
        report.message, JSON.stringify(report.figures), report.viewport,
      ]);
    },

    async listReports({ includeFixed, limit = DEFAULT_LIST_LIMIT }) {
      const { rows } = await query(includeFixed ? SQL_LIST_ALL_REPORTS : SQL_LIST_OPEN_REPORTS, [limit]);
      return rows.map(toReport);
    },

    async markReportFixed(id, atMs) {
      const result = await query(SQL_FIX_REPORT, [atMs, id]);
      return result.rowsAffected === 1;
    },

    async exportAll() {
      const [attempts, items, reports] = await Promise.all([query(SQL_EXPORT_ATTEMPTS), query(SQL_EXPORT_ITEMS), query(SQL_EXPORT_REPORTS)]);
      return {
        exportedAt: new Date().toISOString(),
        schemaVersion: MIGRATIONS[MIGRATIONS.length - 1].version,
        attempts: attempts.rows.map((row) => plainRow(row, attempts.columns)),
        items: items.rows.map((row) => plainRow(row, items.columns)),
        reports: reports.rows.map((row) => plainRow(row, reports.columns)),
      };
    },

    close() {
      client.close();
    },
  };

  /** @returns {Promise<Map<string, string>>} question id -> content area, as recorded */
  async function questionAreas() {
    const { rows } = await query('SELECT DISTINCT question_id, content_area FROM attempt_items');
    return new Map(rows.map((row) => [String(row.question_id), String(row.content_area)]));
  }
}

/**
 * @param {Row} row
 * @returns {AttemptRecord}
 */
function toAttempt(row) {
  return {
    id: String(row.id),
    kind: /** @type {AttemptKind} */ (String(row.kind)),
    hintRound: /** @type {HintRound} */ (Number(row.hint_round)),
    seed: Number(row.seed),
    notes: parseStringList(row.notes_json),
    createdAt: Number(row.created_at),
    deadlineAt: Number(row.deadline_at),
    submittedAt: row.submitted_at === null ? null : Number(row.submitted_at),
    status: /** @type {AttemptStatus} */ (String(row.status)),
    total: row.total === null ? null : Number(row.total),
    correct: row.correct === null ? null : Number(row.correct),
  };
}

/**
 * @param {Row} row
 * @returns {ItemRecord}
 */
function toItem(row) {
  return {
    pos: Number(row.pos),
    questionId: String(row.question_id),
    contentArea: /** @type {ContentArea} */ (String(row.content_area)),
    shownOptions: parseStringList(row.shown_options),
    chosenLetter: row.chosen_letter === null ? null : String(row.chosen_letter),
    flagged: Number(row.flagged) === 1,
    guessed: Number(row.guessed) === 1,
    hinted: Number(row.hinted) === 1,
    timeMs: Number(row.time_ms),
    isCorrect: row.is_correct === null ? null : Number(row.is_correct) === 1,
  };
}

/**
 * @param {Row} row
 * @returns {ReportRecord}
 */
function toReport(row) {
  return {
    id: String(row.id),
    createdAt: Number(row.created_at),
    questionId: String(row.question_id),
    attemptId: row.attempt_id === null ? null : String(row.attempt_id),
    page: /** @type {'test' | 'review'} */ (String(row.page)),
    kind: /** @type {import('../contracts.js').ReportKind} */ (String(row.kind)),
    message: String(row.message),
    figures: parseStringList(row.figures_json),
    viewport: row.viewport === null ? null : String(row.viewport),
    status: row.status === 'fixed' ? 'fixed' : 'open',
    fixedAt: row.fixed_at === null ? null : Number(row.fixed_at),
  };
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function parseStringList(value) {
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * @param {Row} row
 * @param {string[]} columns
 * @returns {Record<string, unknown>}
 */
function plainRow(row, columns) {
  /** @type {Record<string, unknown>} */
  const plain = {};
  for (const column of columns) {
    const value = row[column];
    plain[column] = typeof value === 'bigint' ? Number(value) : value;
  }
  return plain;
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
function isUniqueViolation(error) {
  const code = /** @type {{ code?: unknown, extendedCode?: unknown }} */ (error ?? {});
  const text = [code.code, code.extendedCode].map(String).join(' ');
  return text.includes('SQLITE_CONSTRAINT');
}
