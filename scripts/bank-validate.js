/**
 * Validates the schema v2 question bank (data/seed/question-bank.json) and its
 * figures (data/seed/figures.json). Exits 1 with a readable list of problems.
 *
 * Usage: node scripts/bank-validate.js [--bank path] [--figures path]
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BARE_LETTER_REF, CONTENT_AREAS, FIGURE_KEY, OPTION_REF, QUESTION_ID } from '../server/contracts.js';

export const DEFAULT_BANK_PATH = fileURLToPath(new URL('../data/seed/question-bank.json', import.meta.url));
export const DEFAULT_FIGURES_PATH = fileURLToPath(new URL('../data/seed/figures.json', import.meta.url));

export const FORMATS = Object.freeze(['code', 'exhibit', 'roman', 'except', 'standard']);
export const CODE_LANGS = Object.freeze(['pseudocode', 'python', 'java', 'c', 'cpp', 'javascript', 'sql', 'none']);
export const OPTION_ORDERS = Object.freeze(['shuffle', 'ascending', 'fixed']);
/** Numbers an "ascending" question may use: integers, decimals, negatives and simple fractions. */
export const PLAIN_NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+|\d+\/\d+)$/;
/** Letter citations written without parentheses ("Option C", "answer is E", "Answer: C"). */
export const PLAIN_LETTER_CITATION = /\b(?:[Oo]ptions?|[Cc]hoices?|[Aa]nswer(?: is|:)?|statement is)\s+[A-E](?![-\w])/;
const OPTION_ID = /^o\d{1,2}$/;
const GROUP_ID = /^[A-Z0-9-]{1,20}$/;
const PNG_DATA_URI_PREFIX = 'data:image/png;base64,';
const PNG_SIGNATURE = Object.freeze([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/**
 * A drawn figure compresses to well over this many bytes per pixel (real
 * ones measure about 0.08); a blank or near-blank image falls far below it.
 */
const MIN_FIGURE_BYTES_PER_PIXEL = 0.01;
const MIN_POOL_SIZE = 4;
const MAX_POOL_SIZE = 7;
const MIN_EXPLANATION_STEPS = 2;
const MAX_EXPLANATION_STEPS = 5;

const QUESTION_KEYS = Object.freeze([
  'id', 'source', 'content_area', 'section', 'topic', 'format', 'stem', 'code', 'code_lang', 'code_line_numbers',
  'tables', 'figures', 'statements', 'options', 'show', 'order', 'hint', 'explanation', 'key_idea', 'trap', 'basis',
  'group', 'demo',
]);
const OPTIONAL_QUESTION_KEYS = Object.freeze(['basis']);
const OPTION_KEYS = Object.freeze(['id', 'text', 'correct', 'why_wrong']);
const GROUP_KEYS = Object.freeze(['id', 'intro', 'first_id', 'last_id']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * @param {unknown} value
 * @returns {value is string[]}
 */
function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Decodes the bytes of a PNG data URI, or returns null when it is not one.
 * @param {unknown} value
 * @returns {Uint8Array | null}
 */
export function decodePngDataUri(value) {
  if (typeof value !== 'string' || !value.startsWith(PNG_DATA_URI_PREFIX)) return null;
  const base64 = value.slice(PNG_DATA_URI_PREFIX.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
  if (bytes.length < PNG_SIGNATURE.length || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return null;
  return bytes;
}

/**
 * True when a PNG is so small for its size in pixels that it is almost
 * certainly blank (one flat color), which would show the student nothing.
 * @param {Uint8Array} bytes  a PNG with a valid signature
 * @returns {boolean}
 */
export function looksBlankPng(bytes) {
  if (bytes.length < 24) return true;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixels = view.getUint32(16) * view.getUint32(20);
  return pixels > 0 && bytes.length / pixels < MIN_FIGURE_BYTES_PER_PIXEL;
}

/**
 * Collects every text field of a question that may hold option references,
 * as [label, text] pairs.
 * @param {Record<string, any>} q
 * @returns {[string, string][]}
 */
function referenceTexts(q) {
  /** @type {[string, string][]} */
  const texts = [];
  for (const field of ['stem', 'hint', 'key_idea', 'trap', 'basis']) {
    if (typeof q[field] === 'string') texts.push([field, q[field]]);
  }
  if (isStringArray(q.explanation)) q.explanation.forEach((step, index) => texts.push([`explanation[${index}]`, step]));
  if (isStringArray(q.statements)) q.statements.forEach((s, index) => texts.push([`statements[${index}]`, s]));
  if (Array.isArray(q.options)) {
    q.options.forEach((/** @type {any} */ o) => {
      if (isPlainObject(o) && typeof o.why_wrong === 'string') texts.push([`${o.id}.why_wrong`, o.why_wrong]);
    });
  }
  if (isPlainObject(q.group) && typeof q.group.intro === 'string') texts.push(['group.intro', q.group.intro]);
  return texts;
}

/**
 * Checks one question in isolation. Pushes messages prefixed with its id.
 * @param {Record<string, any>} q
 * @param {Record<string, unknown>} figures
 * @param {string[]} errors
 */
function validateQuestion(q, figures, errors) {
  const label = typeof q.id === 'string' ? q.id : '(missing id)';
  /** @param {string} message */
  const fail = (message) => errors.push(`${label}: ${message}`);

  for (const key of Object.keys(q)) if (!QUESTION_KEYS.includes(key)) fail(`unknown field "${key}"`);
  for (const key of QUESTION_KEYS) if (!(key in q) && !OPTIONAL_QUESTION_KEYS.includes(key)) fail(`missing field "${key}"`);

  if (typeof q.id !== 'string' || !QUESTION_ID.test(q.id)) fail('id does not match the question id pattern');
  for (const field of ['source', 'section', 'topic', 'stem', 'key_idea', 'trap']) {
    if (field in q && !isNonEmptyString(q[field])) fail(`${field} must be a non-empty string`);
  }
  if ('basis' in q && !isNonEmptyString(q.basis)) fail('basis, when present, must be a non-empty string');
  if (!CONTENT_AREAS.includes(q.content_area)) fail(`content_area "${String(q.content_area)}" is not one of the 7 areas`);
  if (!FORMATS.includes(q.format)) fail(`format "${String(q.format)}" is not valid`);
  if (typeof q.code !== 'string') fail('code must be a string');
  if (!CODE_LANGS.includes(q.code_lang)) fail(`code_lang "${String(q.code_lang)}" is not valid`);
  if (typeof q.code_line_numbers !== 'boolean') fail('code_line_numbers must be true or false');
  if (typeof q.demo !== 'boolean') fail('demo must be true or false');
  if (!isStringArray(q.statements)) fail('statements must be a list of strings');

  if (!Array.isArray(q.tables)) fail('tables must be a list');
  else {
    q.tables.forEach((/** @type {any} */ table, /** @type {number} */ index) => {
      const ok = isPlainObject(table)
        && Object.keys(table).every((key) => key === 'rows' || key === 'caption')
        && Array.isArray(table.rows) && table.rows.length > 0 && table.rows.every(isStringArray)
        && (table.caption === undefined || typeof table.caption === 'string');
      if (!ok) fail(`tables[${index}] must be { rows: string[][], caption?: string }`);
    });
  }

  if (!Array.isArray(q.figures)) fail('figures must be a list');
  else {
    q.figures.forEach((/** @type {any} */ figure, /** @type {number} */ index) => {
      if (!isPlainObject(figure) || typeof figure.file !== 'string' || typeof figure.caption !== 'string' || Object.keys(figure).length !== 2) {
        fail(`figures[${index}] must be { file, caption }`);
        return;
      }
      if (!FIGURE_KEY.test(figure.file)) fail(`figures[${index}].file "${figure.file}" does not match the figure key pattern`);
      else if (!Object.hasOwn(figures, figure.file)) fail(`figures[${index}].file "${figure.file}" is not in figures.json`);
      else if (!decodePngDataUri(figures[figure.file])) fail(`figures[${index}].file "${figure.file}" is not a PNG data URI`);
    });
  }

  if (typeof q.hint !== 'string' || !q.hint.trim().endsWith('?')) fail('hint must be a question ending with "?"');
  if (!isStringArray(q.explanation) || q.explanation.some((step) => !step.trim())) fail('explanation must be a list of non-empty strings');
  else if (q.explanation.length < MIN_EXPLANATION_STEPS || q.explanation.length > MAX_EXPLANATION_STEPS) {
    fail(`explanation has ${q.explanation.length} steps; it needs ${MIN_EXPLANATION_STEPS} to ${MAX_EXPLANATION_STEPS}`);
  }

  validateOptions(q, fail);
  validateReferences(q, fail);

  if (q.group !== null) {
    const g = q.group;
    const ok = isPlainObject(g)
      && Object.keys(g).length === GROUP_KEYS.length && GROUP_KEYS.every((key) => key in g)
      && typeof g.id === 'string' && GROUP_ID.test(g.id)
      && typeof g.intro === 'string' && typeof g.first_id === 'string' && typeof g.last_id === 'string';
    if (!ok) fail('group must be null or { id, intro, first_id, last_id } with a valid id');
  }
}

/**
 * @param {Record<string, any>} q
 * @param {(message: string) => void} fail
 */
function validateOptions(q, fail) {
  if (!Array.isArray(q.options)) {
    fail('options must be a list');
    return;
  }
  const options = q.options;
  /** @type {Set<string>} */
  const ids = new Set();
  /** @type {Set<string>} */
  const texts = new Set();
  let correctCount = 0;
  options.forEach((/** @type {any} */ o, /** @type {number} */ index) => {
    if (!isPlainObject(o)) {
      fail(`options[${index}] must be an object`);
      return;
    }
    for (const key of Object.keys(o)) if (!OPTION_KEYS.includes(key)) fail(`options[${index}] has unknown field "${key}"`);
    if (typeof o.id !== 'string' || !OPTION_ID.test(o.id) || o.id === 'o0') fail(`options[${index}].id must look like o1, o2, ...`);
    else if (ids.has(o.id)) fail(`option id ${o.id} is repeated`);
    else ids.add(o.id);
    if (!isNonEmptyString(o.text)) fail(`options[${index}].text must be a non-empty string`);
    else {
      const key = o.text.trim().toLowerCase();
      if (texts.has(key)) fail(`option text "${o.text}" is repeated`);
      texts.add(key);
      if (o.text.search(OPTION_REF) >= 0) fail(`options[${index}].text must not contain option references`);
    }
    if (typeof o.correct !== 'boolean') fail(`options[${index}].correct must be true or false`);
    else if (o.correct) correctCount += 1;
    if ('why_wrong' in o) {
      if (!isNonEmptyString(o.why_wrong)) fail(`options[${index}].why_wrong must be a non-empty string`);
      if (o.correct === true) fail(`options[${index}] is correct but has why_wrong`);
    }
  });
  if (correctCount !== 1) fail(`needs exactly one correct option, found ${correctCount}`);

  if (q.show !== 4 && q.show !== 5) fail('show must be 4 or 5');
  if (!OPTION_ORDERS.includes(q.order)) fail(`order "${String(q.order)}" is not valid`);
  if (options.length < MIN_POOL_SIZE || options.length > MAX_POOL_SIZE) {
    fail(`option pool has ${options.length} options; it needs ${MIN_POOL_SIZE} to ${MAX_POOL_SIZE}`);
  }
  if (typeof q.show === 'number' && options.length < q.show) fail(`option pool (${options.length}) is smaller than show (${q.show})`);
  if (q.order === 'fixed' && options.length !== q.show) fail(`fixed order needs a pool exactly the size of show (${q.show}), found ${options.length}`);
  if (q.order === 'ascending' && !options.every((/** @type {any} */ o) => typeof o?.text === 'string' && PLAIN_NUMBER.test(o.text.trim()))) {
    fail('ascending order needs every option to be a plain number');
  }
}

/**
 * Every {{oN}} must resolve to an option of this question; no letter citations may remain.
 * @param {Record<string, any>} q
 * @param {(message: string) => void} fail
 */
function validateReferences(q, fail) {
  const optionIds = new Set(Array.isArray(q.options) ? q.options.map((/** @type {any} */ o) => o?.id) : []);
  for (const [field, text] of referenceTexts(q)) {
    for (const match of text.matchAll(OPTION_REF)) {
      if (!optionIds.has(match[1])) fail(`${field} refers to {{${match[1]}}}, which is not an option of this question`);
    }
    if (/\{\{(?!o\d{1,2}\}\})/.test(text)) fail(`${field} has a malformed option reference`);
    if (field.startsWith('statements[') || field === 'group.intro') continue;
    if (BARE_LETTER_REF.test(text)) fail(`${field} cites an option by letter; use {{oN}}: "${text.slice(0, 80)}"`);
    else if (PLAIN_LETTER_CITATION.test(text)) fail(`${field} names an option by letter; use {{oN}}: "${text.slice(0, 80)}"`);
  }
}

/**
 * Checks group layout across the file: members contiguous, ids consistent,
 * intro and exhibit on the first member only.
 * @param {Record<string, any>[]} questions
 * @param {string[]} errors
 */
function validateGroups(questions, errors) {
  /** @type {Map<string, Record<string, any>[]>} */
  const members = new Map();
  /** @type {string | null} */
  let previousGroupId = null;
  for (const q of questions) {
    const groupId = isPlainObject(q.group) && typeof q.group.id === 'string' ? q.group.id : null;
    if (groupId !== null) {
      if (members.has(groupId) && previousGroupId !== groupId) errors.push(`group ${groupId}: members are not contiguous (${q.id})`);
      if (!members.has(groupId)) members.set(groupId, []);
      members.get(groupId)?.push(q);
    }
    previousGroupId = groupId;
  }
  for (const [groupId, list] of members) {
    if (list.length < 2) errors.push(`group ${groupId}: needs at least 2 members`);
    const firstId = list[0].id;
    const lastId = list[list.length - 1].id;
    list.forEach((q, index) => {
      if (q.group.first_id !== firstId || q.group.last_id !== lastId) {
        errors.push(`${q.id}: group ${groupId} first_id/last_id should be ${firstId}/${lastId}`);
      }
      if (index === 0) {
        if (!isNonEmptyString(q.group.intro)) errors.push(`${q.id}: first member of group ${groupId} needs an intro`);
        return;
      }
      if (q.group.intro !== '') errors.push(`${q.id}: later members of group ${groupId} must have intro ""`);
      const hasExhibit = (typeof q.code === 'string' && q.code !== '')
        || (Array.isArray(q.tables) && q.tables.length > 0)
        || (Array.isArray(q.figures) && q.figures.length > 0);
      if (hasExhibit) errors.push(`${q.id}: the shared exhibit (code, tables, figures) belongs on the first member of group ${groupId} only`);
    });
  }
}

/**
 * Validates a schema v2 bank against its figures. Pure: no I/O.
 * @param {unknown} bank      Parsed question-bank.json.
 * @param {unknown} figures   Parsed figures.json (key -> PNG data URI).
 * @returns {string[]}        Problems found; empty when the bank is valid.
 */
export function validateBank(bank, figures) {
  /** @type {string[]} */
  const errors = [];
  if (!isPlainObject(bank)) return ['bank must be a JSON object'];
  if (!isPlainObject(figures)) return ['figures must be a JSON object of key -> PNG data URI'];
  for (const key of Object.keys(bank)) {
    if (!['schema_version', 'count', 'questions'].includes(key)) errors.push(`bank has unknown field "${key}"`);
  }
  if (bank.schema_version !== 2) errors.push(`schema_version must be 2, found ${String(bank.schema_version)}`);
  if (!Array.isArray(bank.questions)) return [...errors, 'questions must be a list'];
  const questions = bank.questions;
  if (bank.count !== questions.length) errors.push(`count is ${String(bank.count)} but there are ${questions.length} questions`);

  /** @type {Set<string>} */
  const seen = new Set();
  for (const [index, q] of questions.entries()) {
    if (!isPlainObject(q)) {
      errors.push(`questions[${index}] must be an object`);
      continue;
    }
    if (typeof q.id === 'string') {
      if (seen.has(q.id)) errors.push(`${q.id}: id is repeated`);
      seen.add(q.id);
    }
    validateQuestion(q, figures, errors);
  }
  for (const [key, value] of Object.entries(figures)) {
    if (!FIGURE_KEY.test(key)) errors.push(`figures.json key "${key.slice(0, 80)}" does not match the figure key pattern`);
    else {
      const bytes = decodePngDataUri(value);
      if (!bytes) errors.push(`figures.json entry "${key}" is not a PNG data URI`);
      else if (looksBlankPng(bytes)) errors.push(`figures.json entry "${key}" looks blank (nothing drawn)`);
    }
  }
  const objects = questions.filter(isPlainObject);
  validateGroups(objects, errors);

  for (const q of objects) {
    if (q.demo === true && q.group !== null) errors.push(`${q.id}: demo questions must be ungrouped`);
  }
  for (const area of CONTENT_AREAS) {
    if (!objects.some((q) => q.demo === true && q.content_area === area)) errors.push(`no demo question in area "${area}"`);
  }
  return errors;
}

/**
 * Reads and validates the bank files. Returns the parsed bank and figures with the errors.
 * @param {string} [bankPath]
 * @param {string} [figuresPath]
 */
export function validateBankFiles(bankPath = DEFAULT_BANK_PATH, figuresPath = DEFAULT_FIGURES_PATH) {
  const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
  const figures = JSON.parse(readFileSync(figuresPath, 'utf8'));
  return { bank, figures, errors: validateBank(bank, figures) };
}

/**
 * Command-line entry point.
 * @param {string[]} argv
 */
function main(argv) {
  const bankPath = argv.includes('--bank') ? argv[argv.indexOf('--bank') + 1] : DEFAULT_BANK_PATH;
  const figuresPath = argv.includes('--figures') ? argv[argv.indexOf('--figures') + 1] : DEFAULT_FIGURES_PATH;
  let result;
  try {
    result = validateBankFiles(bankPath, figuresPath);
  } catch (error) {
    console.error(`bank:validate could not read the bank: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const { bank, figures, errors } = result;
  if (errors.length) {
    console.error(`bank:validate found ${errors.length} problem${errors.length === 1 ? '' : 's'}:`);
    for (const message of errors) console.error(`  - ${message}`);
    process.exit(1);
  }
  const demoCount = bank.questions.filter((/** @type {any} */ q) => q.demo).length;
  console.log(`bank:validate passed: ${bank.count} questions, ${Object.keys(figures).length} figures, ${demoCount} demo questions.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
