/**
 * Builds data/bank.sqlite from the schema v2 seed. The seed is validated
 * first; nothing is written when validation fails. The database is built in
 * a temporary file next to the target and renamed into place, so a reader
 * never sees a half-built bank.
 *
 * Usage: node scripts/bank-build.js [--bank path] [--figures path] [--out path]
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_BANK_PATH, DEFAULT_FIGURES_PATH, decodePngDataUri, validateBank } from './bank-validate.js';

export const DEFAULT_OUT_PATH = fileURLToPath(new URL('../data/bank.sqlite', import.meta.url));
export const BANK_SCHEMA_VERSION = 2;

const SCHEMA_SQL = `
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE groups (
  id       TEXT PRIMARY KEY,
  intro    TEXT NOT NULL,
  first_id TEXT NOT NULL,
  last_id  TEXT NOT NULL
) STRICT;

CREATE TABLE questions (
  id                TEXT PRIMARY KEY,
  position          INTEGER NOT NULL UNIQUE,
  source            TEXT NOT NULL,
  content_area      TEXT NOT NULL,
  section           TEXT NOT NULL,
  topic             TEXT NOT NULL,
  format            TEXT NOT NULL,
  stem              TEXT NOT NULL,
  code              TEXT NOT NULL,
  code_lang         TEXT NOT NULL,
  code_line_numbers INTEGER NOT NULL CHECK (code_line_numbers IN (0, 1)),
  tables_json       TEXT NOT NULL,
  figures_json      TEXT NOT NULL,
  statements_json   TEXT NOT NULL,
  option_order      TEXT NOT NULL CHECK (option_order IN ('shuffle', 'ascending', 'fixed')),
  show_count        INTEGER NOT NULL CHECK (show_count IN (4, 5)),
  hint              TEXT NOT NULL,
  explanation_json  TEXT NOT NULL,
  key_idea          TEXT NOT NULL,
  trap              TEXT NOT NULL,
  basis             TEXT,
  group_id          TEXT REFERENCES groups(id),
  group_pos         INTEGER NOT NULL,
  demo              INTEGER NOT NULL CHECK (demo IN (0, 1))
) STRICT;

CREATE TABLE options (
  question_id TEXT NOT NULL REFERENCES questions(id),
  option_id   TEXT NOT NULL,
  position    INTEGER NOT NULL,
  text        TEXT NOT NULL,
  is_correct  INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  why_wrong   TEXT,
  PRIMARY KEY (question_id, option_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE figures (
  key  TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BLOB NOT NULL
) STRICT;

CREATE INDEX questions_content_area ON questions(content_area);
CREATE INDEX questions_topic ON questions(topic);
CREATE INDEX questions_group_id ON questions(group_id);
`;

/** Raised when the seed fails validation; `errors` lists every problem. */
export class BankValidationError extends Error {
  /** @param {string[]} errors */
  constructor(errors) {
    super(`the seed failed validation with ${errors.length} problem${errors.length === 1 ? '' : 's'}`);
    this.name = 'BankValidationError';
    this.errors = errors;
  }
}

/**
 * Validates the seed and writes the SQLite bank atomically.
 * @param {{ bankPath?: string, figuresPath?: string, outPath?: string, now?: Date }} [options]
 * @returns {{ outPath: string, count: number, figureCount: number, sourceSha256: string }}
 */
export function buildBank(options = {}) {
  const bankPath = options.bankPath ?? DEFAULT_BANK_PATH;
  const figuresPath = options.figuresPath ?? DEFAULT_FIGURES_PATH;
  const outPath = options.outPath ?? DEFAULT_OUT_PATH;
  const now = options.now ?? new Date();

  const bankBytes = readFileSync(bankPath);
  const bank = JSON.parse(bankBytes.toString('utf8'));
  const figures = JSON.parse(readFileSync(figuresPath, 'utf8'));
  const errors = validateBank(bank, figures);
  if (errors.length) throw new BankValidationError(errors);
  const sourceSha256 = createHash('sha256').update(bankBytes).digest('hex');

  mkdirSync(dirname(outPath), { recursive: true });
  const tempPath = join(dirname(outPath), `.${basename(outPath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  const db = new DatabaseSync(tempPath);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(SCHEMA_SQL);
    db.exec('BEGIN');
    writeRows(db, bank, figures);
    const insertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    insertMeta.run('schema_version', String(BANK_SCHEMA_VERSION));
    insertMeta.run('built_at', now.toISOString());
    insertMeta.run('count', String(bank.questions.length));
    insertMeta.run('source_sha256', sourceSha256);
    db.exec('COMMIT');
    db.exec(`PRAGMA user_version = ${BANK_SCHEMA_VERSION};`);
    db.close();
    renameSync(tempPath, outPath);
  } catch (error) {
    if (db.isOpen) db.close();
    rmSync(tempPath, { force: true });
    throw error;
  }
  return { outPath, count: bank.questions.length, figureCount: Object.keys(figures).length, sourceSha256 };
}

/**
 * Inserts groups, questions, options and figures with prepared statements.
 * @param {DatabaseSync} db
 * @param {{ questions: Record<string, any>[] }} bank
 * @param {Record<string, string>} figures
 */
function writeRows(db, bank, figures) {
  const insertGroup = db.prepare('INSERT INTO groups (id, intro, first_id, last_id) VALUES (?, ?, ?, ?)');
  const insertQuestion = db.prepare(`INSERT INTO questions (
      id, position, source, content_area, section, topic, format, stem, code, code_lang, code_line_numbers,
      tables_json, figures_json, statements_json, option_order, show_count, hint, explanation_json, key_idea, trap,
      basis, group_id, group_pos, demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertOption = db.prepare(
    'INSERT INTO options (question_id, option_id, position, text, is_correct, why_wrong) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insertFigure = db.prepare('INSERT INTO figures (key, mime, data) VALUES (?, ?, ?)');

  /** @type {Map<string, number>} */
  const groupPositions = new Map();
  bank.questions.forEach((q, position) => {
    let groupPos = 0;
    if (q.group) {
      groupPos = groupPositions.get(q.group.id) ?? 0;
      if (groupPos === 0) insertGroup.run(q.group.id, q.group.intro, q.group.first_id, q.group.last_id);
      groupPositions.set(q.group.id, groupPos + 1);
    }
    insertQuestion.run(
      q.id, position, q.source, q.content_area, q.section, q.topic, q.format, q.stem, q.code, q.code_lang,
      q.code_line_numbers ? 1 : 0, JSON.stringify(q.tables), JSON.stringify(q.figures), JSON.stringify(q.statements),
      q.order, q.show, q.hint, JSON.stringify(q.explanation), q.key_idea, q.trap, q.basis ?? null,
      q.group ? q.group.id : null, groupPos, q.demo ? 1 : 0,
    );
    q.options.forEach((/** @type {Record<string, any>} */ o, /** @type {number} */ optionPosition) => {
      insertOption.run(q.id, o.id, optionPosition, o.text, o.correct ? 1 : 0, o.why_wrong ?? null);
    });
  });

  for (const [key, dataUri] of Object.entries(figures)) {
    const bytes = decodePngDataUri(dataUri);
    if (!bytes) throw new Error(`figure ${key} is not a PNG data URI`);
    insertFigure.run(key, 'image/png', bytes);
  }
}

/**
 * Command-line entry point.
 * @param {string[]} argv
 */
function main(argv) {
  /** @param {string} flag */
  const arg = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  try {
    const result = buildBank({ bankPath: arg('--bank'), figuresPath: arg('--figures'), outPath: arg('--out') });
    console.log(`bank:build wrote ${result.outPath}: ${result.count} questions, ${result.figureCount} figures.`);
  } catch (error) {
    if (error instanceof BankValidationError) {
      console.error(`bank:build stopped: ${error.message}. Nothing was written.`);
      for (const message of error.errors) console.error(`  - ${message}`);
    } else {
      console.error(`bank:build failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
