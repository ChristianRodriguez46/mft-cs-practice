/**
 * Shapes bank questions into what the browser may see. During a test only
 * letters and option text leave the server; correctness, option ids, hints,
 * explanations, key ideas, traps and sources stay here until review.
 */
import { OPTION_LETTERS } from '../contracts.js';
import { gradeItem } from '../core/grade.js';
import { renderRefs } from '../core/refs.js';

/** @typedef {import('../contracts.js').BankQuestion} BankQuestion */
/** @typedef {import('../contracts.js').PublicQuestion} PublicQuestion */
/** @typedef {import('../contracts.js').ReviewItem} ReviewItem */
/** @typedef {import('../contracts.js').AttemptView} AttemptView */
/** @typedef {import('../db/bank.js').BankRepository} BankRepository */

const FIGURE_URL_PREFIX = '/api/v1/figures/';

/**
 * Item state as the browser sees it.
 * @typedef {AttemptView['items'][number]} ViewItem
 */

/**
 * Loads the attempt's questions in attempt order, plus the first member of
 * any group whose exhibit is needed but not itself in the list.
 * @param {BankRepository} bank
 * @param {readonly string[]} questionIds
 * @returns {{ questions: (BankQuestion | null)[], byId: Map<string, BankQuestion> }}
 */
export function loadQuestions(bank, questionIds) {
  const found = bank.getQuestions([...new Set(questionIds)]);
  const byId = new Map(found.map((question) => [question.id, question]));
  const missingFirsts = [...new Set(found
    .map((question) => question.group?.first_id)
    .filter((id) => typeof id === 'string' && !byId.has(id)))];
  if (missingFirsts.length) for (const question of bank.getQuestions(/** @type {string[]} */ (missingFirsts))) byId.set(question.id, question);
  return { questions: questionIds.map((id) => byId.get(id) ?? null), byId };
}

/**
 * @param {readonly (BankQuestion | null)[]} questions   In attempt order.
 * @param {readonly (readonly string[])[]} shown          Option ids per position.
 * @param {Map<string, BankQuestion>} byId                 Includes group first members.
 * @returns {PublicQuestion[]}
 */
export function toPublicQuestions(questions, shown, byId) {
  /** @type {Map<string, { first: number, last: number }>} */
  const groupSpan = new Map();
  questions.forEach((question, pos) => {
    const groupId = question?.group?.id;
    if (!groupId) return;
    const span = groupSpan.get(groupId);
    if (span) span.last = pos;
    else groupSpan.set(groupId, { first: pos, last: pos });
  });
  /** @type {PublicQuestion[]} */
  const result = [];
  questions.forEach((question, pos) => {
    if (question) result.push(toPublicQuestion(question, pos, shown[pos], byId, groupSpan));
  });
  return result;
}

/**
 * @param {BankQuestion} question
 * @param {number} pos
 * @param {readonly string[]} shownIds
 * @param {Map<string, BankQuestion>} byId
 * @param {Map<string, { first: number, last: number }>} groupSpan
 * @returns {PublicQuestion}
 */
function toPublicQuestion(question, pos, shownIds, byId, groupSpan) {
  const exhibit = exhibitFor(question, byId);
  const optionText = new Map(question.options.map((option) => [option.id, option.text]));
  const span = question.group ? groupSpan.get(question.group.id) : undefined;
  return {
    pos,
    id: question.id,
    content_area: question.content_area,
    format: question.format,
    stem: question.stem,
    code: exhibit.code,
    code_lang: exhibit.code_lang,
    code_line_numbers: exhibit.code_line_numbers,
    tables: exhibit.tables.map((table) => ({ ...table, rows: table.rows.map((row) => [...row]) })),
    figures: exhibit.figures.map((figure) => ({ url: figureUrl(figure.file), caption: figure.caption })),
    statements: [...question.statements],
    group: question.group && span
      ? { id: question.group.id, intro: exhibit.intro, first_pos: span.first, last_pos: span.last }
      : null,
    options: shownIds.slice(0, OPTION_LETTERS.length).map((optionId, index) => ({
      letter: OPTION_LETTERS[index],
      text: optionText.get(optionId) ?? '',
    })),
  };
}

/**
 * Later group members carry no exhibit of their own; they repeat the first
 * member's intro, code, tables and figures so each screen stands alone.
 * @param {BankQuestion} question
 * @param {Map<string, BankQuestion>} byId
 */
function exhibitFor(question, byId) {
  const first = question.group ? byId.get(question.group.first_id) : undefined;
  const own = {
    intro: question.group?.intro ?? '',
    code: question.code,
    code_lang: question.code_lang,
    code_line_numbers: question.code_line_numbers,
    tables: question.tables,
    figures: question.figures,
  };
  if (!first || first.id === question.id) return own;
  const hasOwnCode = question.code.length > 0;
  return {
    intro: first.group?.intro ?? '',
    code: hasOwnCode ? question.code : first.code,
    code_lang: hasOwnCode ? question.code_lang : first.code_lang,
    code_line_numbers: hasOwnCode ? question.code_line_numbers : first.code_line_numbers,
    tables: question.tables.length ? question.tables : first.tables,
    figures: question.figures.length ? question.figures : first.figures,
  };
}

/**
 * @param {string} file   Bank figure key, e.g. "figures/set1-q41-1.png".
 * @returns {string}
 */
export function figureUrl(file) {
  return [FIGURE_URL_PREFIX, file.replace(/^figures\//, '')].join('');
}

/**
 * Grades one answer; a question that no longer grades (bank changed under
 * an old attempt) counts as wrong instead of failing the whole attempt.
 * @param {BankQuestion | null} question
 * @param {readonly string[]} shownIds
 * @param {string | null} letter
 * @returns {{ correctLetter: string | null, isCorrect: boolean }}
 */
export function safeGrade(question, shownIds, letter) {
  if (!question) return { correctLetter: null, isCorrect: false };
  try {
    return gradeItem(question, shownIds, letter);
  } catch {
    return { correctLetter: null, isCorrect: false };
  }
}

/**
 * @typedef {object} ReviewInput
 * @property {number} pos
 * @property {string | null} letter
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {boolean} hinted
 * @property {number} timeMs
 */

/**
 * Builds the full review, with option references rendered using the
 * letters this attempt showed.
 * @param {readonly (BankQuestion | null)[]} questions
 * @param {readonly (readonly string[])[]} shown
 * @param {Map<string, BankQuestion>} byId
 * @param {readonly ReviewInput[]} answers   One per position.
 * @returns {ReviewItem[]}
 */
export function buildReviewItems(questions, shown, byId, answers) {
  const publicQuestions = new Map(toPublicQuestions(questions, shown, byId).map((question) => [question.pos, question]));
  /** @type {ReviewItem[]} */
  const items = [];
  for (const answer of answers) {
    const question = questions[answer.pos];
    const publicQuestion = publicQuestions.get(answer.pos);
    if (!question || !publicQuestion) continue;
    const shownIds = shown[answer.pos];
    const { correctLetter, isCorrect } = safeGrade(question, shownIds, answer.letter);
    const render = (/** @type {string} */ text) => safeRender(text, question, shownIds);
    items.push({
      question: publicQuestion,
      yourLetter: answer.letter,
      correctLetter: correctLetter ?? '',
      isCorrect,
      flagged: answer.flagged,
      guessed: answer.guessed,
      hinted: answer.hinted,
      timeMs: answer.timeMs,
      hint: question.hint,
      explanation: question.explanation.map(render),
      keyIdea: render(question.key_idea),
      trap: render(question.trap),
      optionNotes: shownIds.slice(0, OPTION_LETTERS.length).map((optionId, index) => {
        const option = question.options.find((candidate) => candidate.id === optionId);
        return {
          letter: OPTION_LETTERS[index],
          whyWrong: option && !option.correct && option.why_wrong ? render(option.why_wrong) : null,
        };
      }),
    });
  }
  return items;
}

/**
 * @param {string} text
 * @param {BankQuestion} question
 * @param {readonly string[]} shownIds
 * @returns {string}
 */
function safeRender(text, question, shownIds) {
  try {
    return renderRefs(text, question, shownIds);
  } catch {
    return text.replace(/\{\{o\d{1,2}\}\}/g, '');
  }
}
