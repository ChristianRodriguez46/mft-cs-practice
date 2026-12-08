import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeItem } from '../../server/core/grade.js';

const question = {
  id: 'T-Q1',
  options: [
    { id: 'o1', text: 'a', correct: false },
    { id: 'o2', text: 'b', correct: true },
    { id: 'o3', text: 'c', correct: false },
    { id: 'o4', text: 'd', correct: false },
    { id: 'o5', text: 'e', correct: false },
  ],
};

test('the correct letter follows this attempt\'s order', () => {
  assert.deepEqual(gradeItem(question, ['o3', 'o1', 'o2', 'o4'], 'C'), { correctLetter: 'C', isCorrect: true });
  assert.deepEqual(gradeItem(question, ['o2', 'o1', 'o3', 'o4'], 'C'), { correctLetter: 'A', isCorrect: false });
});

test('unanswered is wrong; a letter past the shown options is wrong', () => {
  assert.deepEqual(gradeItem(question, ['o2', 'o1', 'o3', 'o4'], null), { correctLetter: 'A', isCorrect: false });
  assert.equal(gradeItem(question, ['o1', 'o3', 'o4', 'o2'], 'E').isCorrect, false);
});

test('a correct option that was not shown is an error', () => {
  assert.throws(() => gradeItem(question, ['o1', 'o3', 'o4', 'o5'], 'A'), /not shown/);
});
