import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeFigures, formatReportsForCopy } from '../../web/src/lib/report-text.js';

test('describeFigures counts each state', () => {
  assert.equal(describeFigures([]), 'no figures');
  assert.equal(describeFigures(['blank']), '1 figure: 1 blank');
  assert.equal(describeFigures(['loaded', 'failed', 'loaded']), '3 figures: 2 loaded, 1 failed');
  assert.equal(describeFigures(null), 'no figures');
});

test('copied reports carry everything needed to find the problem', () => {
  const text = formatReportsForCopy([
    {
      id: 'r1', questionId: 'S2-Q32', kind: 'figure', page: 'test', viewport: '390x844',
      createdAt: '2026-12-08T20:31:00.000Z', attemptId: 'a1', figures: ['blank'], message: 'The graph did not show.',
      question: { topic: 'Language of a three-state DFA', source: 'Practice Set 2', stem: 'Which of the following\n best describes', figureFiles: ['figures/set2-q32-2.png'] },
    },
    { id: 'r2', questionId: 'S1-Q01', kind: 'other', page: 'review', viewport: null, createdAt: 'x', attemptId: null, figures: [], message: '', question: null },
  ], new Date('2026-12-08T21:00:00.000Z'));
  assert.match(text, /^MFT CS practice: 2 open problem reports \(copied 2026-12-08T21:00:00.000Z\)/);
  assert.match(text, /1\. S2-Q32 — A figure or graph is missing or broken/);
  assert.match(text, /on the test page, window 390x844/);
  assert.match(text, /Stem: Which of the following best describes/);
  assert.match(text, /Figure files: figures\/set2-q32-2\.png/);
  assert.match(text, /Figures when reported: 1 figure: 1 blank/);
  assert.match(text, /Note: The graph did not show\./);
  assert.match(text, /2\. S1-Q01 — Something else/);
  assert.match(text, /Question: not found in the current bank/);
  assert.match(text, /Note: \(none\)/);
});
