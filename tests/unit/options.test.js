import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../server/core/rng.js';
import { arrangeOptions, parseNumericOption } from '../../server/core/options.js';

/** @typedef {import('../../server/contracts.js').BankQuestion} BankQuestion */

/**
 * @param {Partial<BankQuestion>} fields
 * @returns {BankQuestion}
 */
function makeQuestion(fields) {
  return /** @type {BankQuestion} */ ({ id: 'T-Q1', show: 5, order: 'shuffle', options: [], ...fields });
}

/** @param {string[]} texts  First text is the correct one. */
const pool = (texts) => texts.map((text, i) => ({ id: `o${i + 1}`, text, correct: i === 0 }));

test('shuffle shows the correct option plus show-1 distinct wrong ones', () => {
  const question = makeQuestion({ options: pool(['a', 'b', 'c', 'd', 'e', 'f', 'g']), show: 5 });
  const rng = createRng(1);
  for (let i = 0; i < 200; i += 1) {
    const ids = arrangeOptions(question, rng);
    assert.equal(ids.length, 5);
    assert.equal(new Set(ids).size, 5);
    assert.ok(ids.includes('o1'));
  }
});

test('shuffle samples different wrong options across attempts', () => {
  const question = makeQuestion({ options: pool(['a', 'b', 'c', 'd', 'e', 'f', 'g']), show: 4 });
  const rng = createRng(2);
  const seenWrong = new Set();
  for (let i = 0; i < 100; i += 1) for (const id of arrangeOptions(question, rng)) seenWrong.add(id);
  assert.equal(seenWrong.size, 7);
});

test('the same seed gives the same arrangement', () => {
  const question = makeQuestion({ options: pool(['a', 'b', 'c', 'd', 'e', 'f']) });
  assert.deepEqual(arrangeOptions(question, createRng(9)), arrangeOptions(question, createRng(9)));
});

test('ascending sorts numerically, including negatives, decimals and fractions', () => {
  const question = makeQuestion({
    order: 'ascending',
    show: 5,
    options: pool(['3/8', '-2', '0.5', '`12`', '1/4', '2', '1,024']),
  });
  const rng = createRng(4);
  for (let i = 0; i < 50; i += 1) {
    const ids = arrangeOptions(question, rng);
    const values = ids.map((id) => parseNumericOption(/** @type {string} */ (question.options.find((o) => o.id === id)?.text)));
    const sorted = [...values].sort((x, y) => /** @type {number} */ (x) - /** @type {number} */ (y));
    assert.deepEqual(values, sorted);
    assert.ok(ids.includes('o1'));
  }
});

test('parseNumericOption reads numbers and rejects text', () => {
  assert.equal(parseNumericOption('3/8'), 0.375);
  assert.equal(parseNumericOption('-3/4'), -0.75);
  assert.equal(parseNumericOption('−5'), -5);
  assert.equal(parseNumericOption(' .5 '), 0.5);
  assert.equal(parseNumericOption('1,024'), 1024);
  assert.equal(parseNumericOption('1/0'), null);
  assert.equal(parseNumericOption('O(n)'), null);
});

test('ascending throws on a non-numeric option', () => {
  const question = makeQuestion({ order: 'ascending', show: 4, options: pool(['1', '2', 'three', '4']) });
  assert.throws(() => arrangeOptions(question, createRng(1)), /not numeric/);
});

test('fixed keeps a 4-option roman pool exactly as stored', () => {
  const question = makeQuestion({
    order: 'fixed',
    show: 4,
    options: pool(['I only', 'II only', 'I and II', 'I, II and III']),
  });
  const rng = createRng(5);
  for (let i = 0; i < 20; i += 1) assert.deepEqual(arrangeOptions(question, rng), ['o1', 'o2', 'o3', 'o4']);
});

test('fixed with a pool size different from show is a bank error', () => {
  const question = makeQuestion({ order: 'fixed', show: 4, options: pool(['a', 'b', 'c', 'd', 'e']) });
  assert.throws(() => arrangeOptions(question, createRng(1)), /fixed-order/);
});

test('pool errors throw: no correct option, two correct, too few wrong', () => {
  const none = makeQuestion({ options: pool(['a', 'b', 'c', 'd', 'e']).map((o) => ({ ...o, correct: false })) });
  const two = makeQuestion({ options: pool(['a', 'b', 'c', 'd', 'e']).map((o) => ({ ...o, correct: o.id !== 'o5' && o.id < 'o3' })) });
  const short = makeQuestion({ show: 5, options: pool(['a', 'b', 'c', 'd']) });
  assert.throws(() => arrangeOptions(none, createRng(1)), /exactly one correct/);
  assert.throws(() => arrangeOptions(two, createRng(1)), /exactly one correct/);
  assert.throws(() => arrangeOptions(short, createRng(1)), /too few wrong/);
});
