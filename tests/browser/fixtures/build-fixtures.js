/**
 * Builds the browser-test fixtures from real bank questions: the public view
 * of each question (letters only, as the API sends during a test), the answer
 * data the review endpoint sends after submit, and the figure images.
 * Run: node tests/browser/fixtures/build-fixtures.js
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPTION_LETTERS } from '../../../server/contracts.js';
import { renderRefs } from '../../../server/core/refs.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const here = fileURLToPath(new URL('./', import.meta.url));

/** One question of each rendering kind, in attempt order. */
const FIXTURE_IDS = [
  'S1-Q13', // code with line numbers, inline code, 5 options
  'S2-Q53', // group intro + shared table exhibit + code without line numbers
  'S2-Q54', // second member of the same group
  'S2-Q06', // group with a figure
  'S2-Q07',
  'S2-Q10', // I, II, III statements
  'S2-Q42', // table
  'D1-Q01', // 4 options
  'S1-Q41', // figure + code
];

/** @type {{ questions: any[] }} */
const bank = JSON.parse(readFileSync(`${root}data/seed/question-bank.json`, 'utf8'));
/** @type {Record<string, string>} */
const figures = JSON.parse(readFileSync(`${root}data/seed/figures.json`, 'utf8'));
const byId = new Map(bank.questions.map((q) => [q.id, q]));

/**
 * @param {string} id
 * @returns {any}
 */
function bankQuestion(id) {
  const q = byId.get(id);
  if (!q) throw new Error(`Unknown question ${id}`);
  return q;
}

/**
 * Correct option plus the first wrong options, in stored order.
 * @param {any} q
 * @returns {any[]}
 */
function shownOptions(q) {
  const correct = q.options.find((/** @type {any} */ o) => o.correct);
  const wrong = q.options.filter((/** @type {any} */ o) => !o.correct).slice(0, q.show - 1);
  const chosen = new Set([correct, ...wrong]);
  return q.options.filter((/** @type {any} */ o) => chosen.has(o));
}

/**
 * @param {string} file
 * @returns {string}
 */
function figureUrl(file) {
  return `/api/v1/${file}`;
}

mkdirSync(`${here}figures`, { recursive: true });
const positions = new Map(FIXTURE_IDS.map((id, pos) => [id, pos]));
const questions = [];
const answers = [];

for (const [pos, id] of FIXTURE_IDS.entries()) {
  const q = bankQuestion(id);
  const options = shownOptions(q);
  const shownIds = options.map((o) => o.id);
  let exhibitSource = q;
  let group = null;
  if (q.group) {
    const first = bankQuestion(q.group.first_id);
    exhibitSource = first;
    const firstPos = positions.get(q.group.first_id) ?? pos;
    const lastPos = positions.get(q.group.last_id) ?? pos;
    group = { id: q.group.id, intro: first.group.intro, first_pos: firstPos, last_pos: lastPos };
  }
  const tables = q.tables.length ? q.tables : exhibitSource.tables;
  const figureList = q.figures.length ? q.figures : exhibitSource.figures;
  for (const figure of figureList) {
    const dataUrl = figures[figure.file];
    writeFileSync(`${here}${figure.file}`, Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  questions.push({
    pos,
    id: q.id,
    content_area: q.content_area,
    format: q.format,
    stem: q.stem,
    code: q.code,
    code_lang: q.code_lang,
    code_line_numbers: q.code_line_numbers,
    tables,
    figures: figureList.map((/** @type {any} */ f) => ({ url: figureUrl(f.file), caption: f.caption })),
    statements: q.statements,
    group,
    options: options.map((o, index) => ({ letter: OPTION_LETTERS[index], text: o.text })),
  });
  const render = (/** @type {string} */ text) => renderRefs(text, q, shownIds);
  answers.push({
    pos,
    correctLetter: OPTION_LETTERS[options.findIndex((o) => o.correct)],
    hint: q.hint,
    explanation: q.explanation.map(render),
    keyIdea: render(q.key_idea),
    trap: render(q.trap),
    optionNotes: options.map((o, index) => ({ letter: OPTION_LETTERS[index], whyWrong: o.why_wrong ? render(o.why_wrong) : null })),
  });
}

writeFileSync(`${here}questions.json`, `${JSON.stringify({ source: 'data/seed/question-bank.json', questions, answers }, null, 2)}\n`);
console.log(`Wrote ${questions.length} fixture questions.`);
