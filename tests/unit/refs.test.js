import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letterFor, renderRefs } from '../../server/core/refs.js';

const question = {
  id: 'T-Q1',
  options: [
    { id: 'o1', text: '1 2 3 6 5 4', correct: true },
    { id: 'o2', text: '`O(n)`', correct: false },
    { id: 'o3', text: 'never', correct: false },
    { id: 'o12', text: 'twelve', correct: false },
  ],
};

test('letterFor gives the letter by display position, or null', () => {
  assert.equal(letterFor(['o3', 'o1', 'o2'], 'o1'), 'B');
  assert.equal(letterFor(['o3', 'o1', 'o2'], 'o3'), 'A');
  assert.equal(letterFor(['o3', 'o1'], 'o2'), null);
});

test('shown options render with their letter and text', () => {
  const out = renderRefs('So {{o1}} is right, not {{o2}}.', question, ['o2', 'o3', 'o1']);
  assert.equal(out, 'So (C) 1 2 3 6 5 4 is right, not (A) `O(n)`.');
});

test('an option not shown in this attempt renders as quoted text', () => {
  const out = renderRefs('A common slip gives {{o3}}.', question, ['o1', 'o2']);
  assert.equal(out, 'A common slip gives “never”.');
});

test('two-digit ids and repeated tokens work; text without tokens is unchanged', () => {
  assert.equal(renderRefs('{{o12}} and {{o12}}', question, ['o12']), '(A) twelve and (A) twelve');
  assert.equal(renderRefs('no tokens (here)', question, ['o1']), 'no tokens (here)');
});

test('an unknown token throws', () => {
  assert.throws(() => renderRefs('see {{o9}}', question, ['o1']), /unknown option reference/);
});
