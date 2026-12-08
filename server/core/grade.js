/**
 * Grading of one answered item.
 */
import { letterFor } from './refs.js';

/** @typedef {import('../contracts.js').BankQuestion} BankQuestion */

/**
 * @param {Pick<BankQuestion, 'id' | 'options'>} question
 * @param {readonly string[]} shownIds   Option ids in display order for this attempt.
 * @param {string | null} chosenLetter   "A".."E", or null when unanswered.
 * @returns {{ correctLetter: string, isCorrect: boolean }}
 */
export function gradeItem(question, shownIds, chosenLetter) {
  const correct = question.options.filter((option) => option.correct);
  if (correct.length !== 1) throw new Error(`${question.id}: needs exactly one correct option`);
  const correctLetter = letterFor(shownIds, correct[0].id);
  if (correctLetter === null) throw new Error(`${question.id}: the correct option was not shown`);
  return { correctLetter, isCorrect: chosenLetter !== null && chosenLetter === correctLetter };
}
