/**
 * Read-only repository over the built question bank (data/bank.sqlite).
 * The database is opened with readOnly: true, so no statement made through
 * this handle can change it. Every query is a prepared statement with ?
 * placeholders; id lists travel as one JSON array parameter read by json_each.
 */
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { FIGURE_KEY, QUESTION_ID } from '../contracts.js';

/** @typedef {import('../contracts.js').BankQuestion} BankQuestion */
/** @typedef {import('../contracts.js').BankOption} BankOption */
/** @typedef {import('../contracts.js').QuestionMeta} QuestionMeta */
/** @typedef {import('../contracts.js').ContentArea} ContentArea */

/** Schema version of the bank this repository reads. */
export const SUPPORTED_SCHEMA_VERSION = '2';
/** Upper bound on ids per getQuestions call; a full exam needs 66. */
export const MAX_IDS_PER_LOOKUP = 500;

/**
 * @typedef {object} BankRepository
 * @property {() => number} count
 * @property {() => QuestionMeta[]} listMeta
 * @property {(ids: readonly string[]) => BankQuestion[]} getQuestions
 * @property {(key: string) => { mime: string, data: Uint8Array } | null} getFigure
 * @property {() => void} close
 */

const SQL_COUNT = 'SELECT COUNT(*) AS n FROM questions';
const SQL_SCHEMA_VERSION = "SELECT value FROM meta WHERE key = 'schema_version'";
const SQL_LIST_META = `SELECT id, content_area, section, topic, group_id, group_pos, demo
  FROM questions ORDER BY position`;
const SQL_QUESTIONS_BY_IDS = `SELECT req.key AS req_index, q.*, g.intro AS group_intro, g.first_id AS group_first_id,
    g.last_id AS group_last_id
  FROM json_each(?) AS req
  JOIN questions AS q ON q.id = req.value
  LEFT JOIN groups AS g ON g.id = q.group_id
  ORDER BY req.key`;
const SQL_OPTIONS_BY_IDS = `SELECT question_id, option_id, text, is_correct, why_wrong
  FROM options
  WHERE question_id IN (SELECT value FROM json_each(?))
  ORDER BY question_id, position`;
const SQL_FIGURE = 'SELECT mime, data FROM figures WHERE key = ?';

/**
 * Opens the bank file read-only and checks its schema version. openBank
 * uses this; it is exported so tests can prove the handle refuses writes.
 * @param {string} path
 * @returns {DatabaseSync}
 */
export function openReadOnlyDatabase(path) {
  if (typeof path !== 'string' || !existsSync(path)) {
    throw new Error(['Question bank not found at ', String(path), '. Run "npm run bank:build" first.'].join(''));
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const versionRow = db.prepare(SQL_SCHEMA_VERSION).get();
    if (!versionRow || versionRow.value !== SUPPORTED_SCHEMA_VERSION) {
      throw new Error(['Question bank at ', path, ' has schema version ', String(versionRow?.value), '; expected ', SUPPORTED_SCHEMA_VERSION, '.'].join(''));
    }
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

/**
 * Opens the bank read-only and prepares its queries.
 * @param {string} path   Path to bank.sqlite.
 * @returns {BankRepository}
 */
export function openBank(path) {
  const db = openReadOnlyDatabase(path);

  const countStatement = db.prepare(SQL_COUNT);
  const listMetaStatement = db.prepare(SQL_LIST_META);
  const questionsStatement = db.prepare(SQL_QUESTIONS_BY_IDS);
  const optionsStatement = db.prepare(SQL_OPTIONS_BY_IDS);
  const figureStatement = db.prepare(SQL_FIGURE);

  return {
    count() {
      const row = countStatement.get();
      return Number(row?.n ?? 0);
    },

    listMeta() {
      return listMetaStatement.all().map((row) => ({
        id: String(row.id),
        content_area: /** @type {ContentArea} */ (row.content_area),
        section: String(row.section),
        topic: String(row.topic),
        group_id: row.group_id === null ? null : String(row.group_id),
        group_pos: Number(row.group_pos),
        demo: row.demo === 1,
      }));
    },

    getQuestions(ids) {
      if (!Array.isArray(ids)) throw new TypeError('getQuestions expects a list of question ids');
      if (ids.length > MAX_IDS_PER_LOOKUP) throw new RangeError('getQuestions was given too many ids');
      const wanted = ids.filter((id) => typeof id === 'string' && QUESTION_ID.test(id));
      if (wanted.length === 0) return [];
      const idsJson = JSON.stringify(wanted);

      /** @type {Map<string, BankOption[]>} */
      const optionsByQuestion = new Map();
      for (const row of optionsStatement.all(idsJson)) {
        /** @type {BankOption} */
        const option = { id: String(row.option_id), text: String(row.text), correct: row.is_correct === 1 };
        if (row.why_wrong !== null) option.why_wrong = String(row.why_wrong);
        const questionId = String(row.question_id);
        const list = optionsByQuestion.get(questionId);
        if (list) list.push(option);
        else optionsByQuestion.set(questionId, [option]);
      }

      return questionsStatement.all(idsJson).map((row) => toBankQuestion(row, optionsByQuestion.get(String(row.id)) ?? []));
    },

    getFigure(key) {
      if (typeof key !== 'string' || !FIGURE_KEY.test(key)) return null;
      const row = figureStatement.get(key);
      if (!row || !(row.data instanceof Uint8Array)) return null;
      return { mime: String(row.mime), data: row.data };
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}

/**
 * Rebuilds the seed v2 question shape from a joined row.
 * @param {Record<string, import('node:sqlite').SQLOutputValue>} row
 * @param {BankOption[]} options
 * @returns {BankQuestion}
 */
function toBankQuestion(row, options) {
  const groupPos = Number(row.group_pos);
  /** @type {BankQuestion} */
  const question = {
    id: String(row.id),
    source: String(row.source),
    content_area: /** @type {ContentArea} */ (row.content_area),
    section: String(row.section),
    topic: String(row.topic),
    format: /** @type {BankQuestion['format']} */ (row.format),
    stem: String(row.stem),
    code: String(row.code),
    code_lang: /** @type {BankQuestion['code_lang']} */ (row.code_lang),
    code_line_numbers: row.code_line_numbers === 1,
    tables: JSON.parse(String(row.tables_json)),
    figures: JSON.parse(String(row.figures_json)),
    statements: JSON.parse(String(row.statements_json)),
    options: options.map((option) => ({ ...option })),
    show: /** @type {4 | 5} */ (Number(row.show_count)),
    order: /** @type {BankQuestion['order']} */ (row.option_order),
    hint: String(row.hint),
    explanation: JSON.parse(String(row.explanation_json)),
    key_idea: String(row.key_idea),
    trap: String(row.trap),
    group: row.group_id === null
      ? null
      : {
        id: String(row.group_id),
        intro: groupPos === 0 ? String(row.group_intro) : '',
        first_id: String(row.group_first_id),
        last_id: String(row.group_last_id),
      },
    demo: row.demo === 1,
  };
  if (row.basis !== null) question.basis = String(row.basis);
  return question;
}
