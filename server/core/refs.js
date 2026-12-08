/**
 * Option references: renders {{oN}} tokens in question text with the letter
 * the option has in this attempt. Safe to import in the browser.
 */
import { OPTION_LETTERS, OPTION_REF } from '../contracts.js';

/** @typedef {import('../contracts.js').BankQuestion} BankQuestion */

/**
 * Letter an option has in this attempt.
 * @param {readonly string[]} shownIds  Option ids in display order.
 * @param {string} optionId
 * @returns {string | null} "A".."E", or null when the option was not shown
 */
export function letterFor(shownIds, optionId) {
  const index = shownIds.indexOf(optionId);
  return index >= 0 && index < OPTION_LETTERS.length ? OPTION_LETTERS[index] : null;
}

/**
 * Replaces each {{oN}} token with "(L) <option text>" when that option was
 * shown, or with the quoted option text when it was not. The result is
 * plain text; escape it for the place it is rendered.
 * @param {string} text
 * @param {Pick<BankQuestion, 'id' | 'options'>} question
 * @param {readonly string[]} shownIds
 * @returns {string}
 * @throws {Error} when a token names an option the question does not have
 */
export function renderRefs(text, question, shownIds) {
  return text.replace(new RegExp(OPTION_REF.source, 'g'), (_token, /** @type {string} */ optionId) => {
    const option = question.options.find((candidate) => candidate.id === optionId);
    if (!option) throw new Error(`${question.id}: unknown option reference {{${optionId}}}`);
    const letter = letterFor(shownIds, optionId);
    return letter ? `(${letter}) ${option.text}` : `“${option.text}”`;
  });
}
