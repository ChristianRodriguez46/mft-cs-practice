/**
 * Schema migrations for the history database, applied in order on first use.
 * Every statement is idempotent (IF NOT EXISTS), so two serverless instances
 * starting at the same moment can both run them safely. Times are stored as
 * integer milliseconds since the Unix epoch.
 */

/**
 * @typedef {object} Migration
 * @property {number} version
 * @property {string} description
 * @property {string[]} statements
 */

/** @type {ReadonlyArray<Migration>} */
export const MIGRATIONS = Object.freeze([
  {
    version: 1,
    description: 'attempts, attempt items and passcode failures',
    statements: [
      `CREATE TABLE IF NOT EXISTS attempts (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        hint_round INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        notes_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        deadline_at INTEGER NOT NULL,
        submitted_at INTEGER,
        status TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted', 'abandoned')),
        total INTEGER,
        correct INTEGER
      )`,
      // Only one attempt may be in progress at a time (assumption A2).
      `CREATE UNIQUE INDEX IF NOT EXISTS attempts_one_in_progress
        ON attempts (status) WHERE status = 'in_progress'`,
      'CREATE INDEX IF NOT EXISTS attempts_by_submitted ON attempts (status, submitted_at)',
      `CREATE TABLE IF NOT EXISTS attempt_items (
        attempt_id TEXT NOT NULL REFERENCES attempts (id),
        pos INTEGER NOT NULL,
        question_id TEXT NOT NULL,
        content_area TEXT NOT NULL,
        shown_options TEXT NOT NULL,
        chosen_letter TEXT CHECK (chosen_letter IS NULL OR chosen_letter IN ('A', 'B', 'C', 'D', 'E')),
        flagged INTEGER NOT NULL DEFAULT 0,
        guessed INTEGER NOT NULL DEFAULT 0,
        hinted INTEGER NOT NULL DEFAULT 0,
        time_ms INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        is_correct INTEGER,
        PRIMARY KEY (attempt_id, pos)
      )`,
      'CREATE INDEX IF NOT EXISTS attempt_items_by_question ON attempt_items (question_id)',
      `CREATE TABLE IF NOT EXISTS login_failures (
        ip_hash TEXT NOT NULL,
        at INTEGER NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS login_failures_by_ip ON login_failures (ip_hash, at)',
    ],
  },
  {
    version: 2,
    description: 'problem reports on questions',
    statements: [
      `CREATE TABLE IF NOT EXISTS problem_reports (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        question_id TEXT NOT NULL,
        attempt_id TEXT,
        page TEXT NOT NULL CHECK (page IN ('test', 'review')),
        kind TEXT NOT NULL CHECK (kind IN ('figure', 'display', 'answer', 'wording', 'other')),
        message TEXT NOT NULL,
        figures_json TEXT NOT NULL DEFAULT '[]',
        viewport TEXT,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed')),
        fixed_at INTEGER
      )`,
      'CREATE INDEX IF NOT EXISTS problem_reports_by_status ON problem_reports (status, created_at)',
    ],
  },
]);
