/**
 * Option arrangement per attempt: which options from a question's pool are
 * shown, and in what order.
 */

/** @typedef {import('../contracts.js').BankQuestion} BankQuestion */
/** @typedef {import('../contracts.js').BankOption} BankOption */
/** @typedef {import('./rng.js').Rng} Rng */

const DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)$/;
const FRACTION = /^(-?\d+)\/(\d+)$/;

/**
 * Reads the numeric value of an option text such as "12", "-3", "0.25",
 * "3/8" or "1,024" (backticks and spaces are ignored).
 * @param {string} text
 * @returns {number | null} null when the text is not a number
 */
export function parseNumericOption(text) {
  const plain = text.replace(/[`\s]/g, '').replace(/−/g, '-').replace(/,(?=\d{3}(\D|$))/g, '');
  if (DECIMAL.test(plain)) return Number(plain);
  const fraction = FRACTION.exec(plain);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator === 0 ? null : Number(fraction[1]) / denominator;
  }
  return null;
}

/**
 * Picks the options for one attempt and their display order.
 * - shuffle: the correct option plus (show - 1) wrong options sampled from the pool, shuffled.
 * - ascending: sampled the same way, then sorted by numeric value.
 * - fixed: the pool exactly as stored.
 * @param {BankQuestion} question
 * @param {Rng} rng
 * @returns {string[]} option ids in display order, length question.show
 */
export function arrangeOptions(question, rng) {
  const { options, show, order } = question;
  const correct = options.filter((option) => option.correct);
  if (correct.length !== 1) throw new Error(`${question.id}: needs exactly one correct option`);

  if (order === 'fixed') {
    if (options.length !== show) throw new Error(`${question.id}: a fixed-order pool must hold exactly ${show} options`);
    return options.map((option) => option.id);
  }

  const wrong = options.filter((option) => !option.correct);
  if (wrong.length < show - 1) throw new Error(`${question.id}: pool has too few wrong options for show=${show}`);
  const picked = [correct[0], ...rng.sample(wrong, show - 1)];

  if (order === 'shuffle') return rng.shuffle(picked).map((option) => option.id);
  if (order === 'ascending') return sortByValue(question.id, picked).map((option) => option.id);
  throw new Error(`${question.id}: unknown option order ${String(order)}`);
}

/**
 * @param {string} questionId
 * @param {BankOption[]} picked
 * @returns {BankOption[]}
 */
function sortByValue(questionId, picked) {
  const valued = picked.map((option, index) => {
    const value = parseNumericOption(option.text);
    if (value === null) throw new Error(`${questionId}: option ${option.id} is not numeric, so it cannot be sorted`);
    return { option, value, index };
  });
  valued.sort((x, y) => x.value - y.value || x.index - y.index);
  return valued.map((entry) => entry.option);
}
