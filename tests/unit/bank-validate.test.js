import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateBank, decodePngDataUri, looksBlankPng } from '../../scripts/bank-validate.js';
import { chooseOrder, tokenizeLetterCitations, whyWrongFromTrap, migrateBank } from '../../scripts/migrate-seed-v2.js';

const seed = JSON.parse(readFileSync(new URL('../../data/seed/question-bank.json', import.meta.url), 'utf8'));
const figures = JSON.parse(readFileSync(new URL('../../data/seed/figures.json', import.meta.url), 'utf8'));

/**
 * Returns the errors for a deep copy of the seed changed by `change`.
 * @param {(bank: any, figures: Record<string, string>) => void} change
 */
function errorsAfter(change) {
  const bank = structuredClone(seed);
  const figureCopy = structuredClone(figures);
  change(bank, figureCopy);
  return validateBank(bank, figureCopy);
}

/**
 * @param {any} bank
 * @param {string} id
 */
function question(bank, id) {
  const found = bank.questions.find((/** @type {any} */ q) => q.id === id);
  assert.ok(found, id);
  return found;
}

/**
 * Asserts that one of the errors matches the pattern.
 * @param {string[]} errors
 * @param {RegExp} pattern
 */
function assertHasError(errors, pattern) {
  assert.ok(errors.some((message) => pattern.test(message)), `expected an error matching ${pattern}, got:\n${errors.join('\n')}`);
}

describe('validateBank', () => {
  test('the migrated seed passes', () => {
    assert.deepEqual(validateBank(seed, figures), []);
  });

  test('schema_version must be 2', () => {
    assertHasError(errorsAfter((b) => { b.schema_version = 1; }), /schema_version must be 2/);
  });

  test('count must match the questions list', () => {
    assertHasError(errorsAfter((b) => { b.count += 1; }), /count is 128 but there are 127/);
  });

  test('ids are unique and follow the pattern', () => {
    assertHasError(errorsAfter((b) => { b.questions[1].id = b.questions[0].id; }), /id is repeated/);
    assertHasError(errorsAfter((b) => { b.questions[0].id = 's1-q01'; }), /question id pattern/);
  });

  test('content_area must be one of the 7 areas', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].content_area = 'Robotics'; }), /content_area "Robotics"/);
  });

  test('required fields must be present with the right types', () => {
    assertHasError(errorsAfter((b) => { delete b.questions[0].stem; }), /missing field "stem"/);
    assertHasError(errorsAfter((b) => { b.questions[0].code_line_numbers = 'yes'; }), /code_line_numbers must be true or false/);
    assertHasError(errorsAfter((b) => { b.questions[0].topic = ''; }), /topic must be a non-empty string/);
    assertHasError(errorsAfter((b) => { b.questions[0].extra = 1; }), /unknown field "extra"/);
    assertHasError(errorsAfter((b) => { b.questions[0].demo = 'no'; }), /demo must be true or false/);
  });

  test('format and code_lang come from their lists', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].format = 'essay'; }), /format "essay"/);
    assertHasError(errorsAfter((b) => { b.questions[0].code_lang = 'rust'; }), /code_lang "rust"/);
  });

  test('exactly one option is correct', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].options.forEach((/** @type {any} */ o) => { o.correct = false; }); }), /exactly one correct option, found 0/);
    assertHasError(errorsAfter((b) => { b.questions[0].options.forEach((/** @type {any} */ o) => { o.correct = true; delete o.why_wrong; }); }), /found 5/);
  });

  test('option ids are unique and look like o1, o2, ...', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].options[1].id = 'o1'; }), /option id o1 is repeated/);
    assertHasError(errorsAfter((b) => { b.questions[0].options[1].id = 'B'; }), /must look like o1/);
  });

  test('option texts are distinct, ignoring case and spaces', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].options[1].text = ` ${b.questions[0].options[0].text.toUpperCase()} `; }), /is repeated/);
  });

  test('why_wrong is only for wrong options', () => {
    assertHasError(errorsAfter((b) => {
      const correct = b.questions[0].options.find((/** @type {any} */ o) => o.correct);
      correct.why_wrong = 'It is right.';
    }), /is correct but has why_wrong/);
  });

  test('the pool must be at least show, and 4 to 7 options', () => {
    assertHasError(errorsAfter((b) => { question(b, 'D1-Q01').show = 5; }), /smaller than show/);
    assertHasError(errorsAfter((b) => {
      const q = question(b, 'S1-Q03');
      for (let i = 6; i <= 8; i += 1) q.options.push({ id: `o${i}`, text: `extra ${i}`, correct: false });
    }), /it needs 4 to 7/);
  });

  test('show must be 4 or 5', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].show = 3; }), /show must be 4 or 5/);
  });

  test('fixed order needs a pool exactly the size of show', () => {
    assertHasError(errorsAfter((b) => {
      const q = question(b, 'S2-Q10');
      q.options.push({ id: 'o6', text: 'III only', correct: false });
    }), /fixed order needs a pool exactly/);
  });

  test('ascending order needs plain numbers', () => {
    assertHasError(errorsAfter((b) => { question(b, 'S1-Q01').options[0].text = '11 ms'; }), /ascending order needs every option to be a plain number/);
    assertHasError(errorsAfter((b) => { question(b, 'S1-Q03').order = 'ascending'; }), /ascending order/);
    assert.deepEqual(errorsAfter((b) => { Object.assign(question(b, 'S1-Q01').options[0], { text: '-3/8' }); }), []);
  });

  test('order must be shuffle, ascending or fixed', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].order = 'random'; }), /order "random"/);
  });

  test('every {{oN}} resolves to an option of the question', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].trap = '{{o9}} is wrong.'; }), /refers to \{\{o9\}\}/);
    assertHasError(errorsAfter((b) => { b.questions[0].explanation[0] = 'See {{o1} here.'; }), /malformed option reference/);
    assertHasError(errorsAfter((b) => { b.questions[0].options[0].text = 'same as {{o2}}'; }), /must not contain option references/);
  });

  test('no bare letter citations remain in text fields', () => {
    for (const field of ['stem', 'hint', 'key_idea', 'trap']) {
      assertHasError(errorsAfter((b) => { b.questions[0][field] = 'The answer is (C)?'; }), new RegExp(`${field} cites an option by letter`));
    }
    assertHasError(errorsAfter((b) => { b.questions[0].explanation[1] = 'So (B) fails.'; }), /explanation\[1\] cites an option by letter/);
    assertHasError(errorsAfter((b) => { b.questions[0].explanation[1] = 'The answer is E.'; }), /names an option by letter/);
    assertHasError(errorsAfter((b) => { b.questions[0].explanation[1] = 'Option C is true.'; }), /names an option by letter/);
  });

  test('explanation has 2 to 5 steps', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].explanation = ['Only one step.']; }), /explanation has 1 steps/);
    assertHasError(errorsAfter((b) => { b.questions[0].explanation = ['a', 'b', 'c', 'd', 'e', 'f']; }), /explanation has 6 steps/);
  });

  test('hint ends with a question mark', () => {
    assertHasError(errorsAfter((b) => { b.questions[0].hint = 'Trace the loop.'; }), /hint must be a question/);
  });

  test('group members are contiguous and agree on first_id and last_id', () => {
    assertHasError(errorsAfter((b) => {
      const index = b.questions.findIndex((/** @type {any} */ q) => q.id === 'S2-Q16');
      const [moved] = b.questions.splice(index, 1);
      b.questions.push(moved);
    }), /group S2-G15: members are not contiguous/);
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q16').group.last_id = 'S2-Q16'; }), /first_id\/last_id should be S2-Q15\/S2-Q17/);
  });

  test('the intro and the exhibit sit on the first member only', () => {
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q15').group.intro = ''; }), /first member of group S2-G15 needs an intro/);
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q16').group.intro = 'Again.'; }), /must have intro ""/);
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q16').code = 'int x;'; }), /shared exhibit/);
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q39').tables = [{ rows: [['a']] }]; }), /shared exhibit/);
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q07').figures = [{ file: 'figures/set2-q06-1.png', caption: 'x' }]; }), /shared exhibit/);
  });

  test('figures match the key pattern, exist and are PNG data URIs', () => {
    assertHasError(errorsAfter((b) => { question(b, 'S1-Q41').figures[0].file = '../secret.png'; }), /does not match the figure key pattern/);
    assertHasError(errorsAfter((b) => { question(b, 'S1-Q41').figures[0].file = 'figures/missing-1.png'; }), /is not in figures.json/);
    assertHasError(errorsAfter((_b, f) => { f['figures/set1-q41-1.png'] = 'data:image/gif;base64,R0lGOD=='; }), /is not a PNG data URI/);
    assertHasError(errorsAfter((_b, f) => { f['figures/set1-q41-1.png'] = 'data:image/png;base64,AAAAAAAAAAAA'; }), /is not a PNG data URI/);
  });

  test('a blank figure is refused', () => {
    // 567x378 header followed by a few hundred bytes: the size the blank DFA figure had
    const header = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const blank = Buffer.concat([header.subarray(0, 16), Buffer.from([0, 0, 2, 55, 0, 0, 1, 122]), Buffer.alloc(700)]);
    assert.equal(looksBlankPng(new Uint8Array(blank)), true);
    assertHasError(errorsAfter((_b, f) => { f['figures/set1-q41-1.png'] = `data:image/png;base64,${blank.toString('base64')}`; }), /looks blank/);
    for (const value of Object.values(figures)) assert.equal(looksBlankPng(/** @type {Uint8Array} */ (decodePngDataUri(value))), false);
  });

  test('demo questions are ungrouped and cover every area', () => {
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q16').demo = true; }), /demo questions must be ungrouped/);
    assertHasError(errorsAfter((b) => { question(b, 'S2-Q58').demo = false; }), /no demo question in area "Other Topics"/);
  });

  test('a non-object bank fails cleanly', () => {
    assert.deepEqual(validateBank(null, figures), ['bank must be a JSON object']);
    assertHasError(validateBank({ schema_version: 2, count: 0 }, figures), /questions must be a list/);
  });
});

describe('decodePngDataUri', () => {
  test('accepts the seed figures and rejects other data', () => {
    for (const value of Object.values(figures)) assert.ok(decodePngDataUri(value));
    assert.equal(decodePngDataUri('data:image/png;base64,not base64!'), null);
    assert.equal(decodePngDataUri(42), null);
  });
});

describe('migration helpers', () => {
  test('chooseOrder: roman and options that refer to others stay fixed', () => {
    assert.equal(chooseOrder('roman', ['I only', 'II only', 'III only', 'I and II only']), 'fixed');
    assert.equal(chooseOrder('standard', ['1', '2', 'All of the above', '4']), 'fixed');
    assert.equal(chooseOrder('standard', ['a', 'b', 'c', 'Neither a nor b']), 'fixed');
    assert.equal(chooseOrder('standard', ['-1', '3/8', '0.5', '12']), 'ascending');
    assert.equal(chooseOrder('standard', ['7.5 ms', '8 ms', '9 ms', '10 ms']), 'shuffle');
    assert.equal(chooseOrder('standard', ['1,000', '2', '3', '4']), 'shuffle');
  });

  test('tokenizeLetterCitations absorbs the option text that follows a citation', () => {
    const options = ['11', '24', '26', 'continue;'];
    assert.equal(tokenizeLetterCitations('(C) 26 comes from counting up.', options, 'T'), '{{o3}} comes from counting up.');
    assert.equal(tokenizeLetterCitations('(D) `continue;` looks right.', options, 'T'), '{{o4}} looks right.');
    assert.equal(tokenizeLetterCitations('The answer is (B).', options, 'T'), 'The answer is {{o2}}.');
    assert.equal(tokenizeLetterCitations('(A) 110 is not 11.', options, 'T'), '{{o1}} 110 is not 11.');
    assert.throws(() => tokenizeLetterCitations('(E) 5', options, 'T'), /no matching option/);
  });

  test('whyWrongFromTrap explains each wrong option the trap names', () => {
    const notes = whyWrongFromTrap('{{o2}} forgets the padding; {{o1}} adds the raw sizes.', 2);
    assert.equal(notes.get(1), 'This choice forgets the padding.');
    assert.equal(notes.get(0), 'This choice adds the raw sizes.');
    assert.equal(whyWrongFromTrap('{{o3}} is right.', 2).size, 0);
  });

  test('migrating a v2 bank again changes nothing', () => {
    const { bank, alreadyV2 } = migrateBank(structuredClone(seed));
    assert.equal(alreadyV2, true);
    assert.equal(JSON.stringify(bank, null, 2), JSON.stringify(seed, null, 2));
  });
});
