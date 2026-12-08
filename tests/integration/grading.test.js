// AC4: grading is correct for every question in the bank, after option
// sampling and shuffling, for several random seeds.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBank } from '../../scripts/bank-build.js';
import { openBank } from '../../server/db/bank.js';
import { createRng } from '../../server/core/rng.js';
import { arrangeOptions } from '../../server/core/options.js';
import { gradeItem } from '../../server/core/grade.js';
import { renderRefs } from '../../server/core/refs.js';
import { scoreAttempt } from '../../server/core/score.js';
import { OPTION_LETTERS, OPTION_REF } from '../../server/contracts.js';

const dir = mkdtempSync(join(tmpdir(), 'mft-grading-'));
/** @type {ReturnType<typeof openBank>} */
let bank;
before(() => {
  const { outPath } = buildBank({ outPath: join(dir, 'bank.sqlite') });
  bank = openBank(outPath);
});
after(() => {
  bank.close();
  rmSync(dir, { recursive: true, force: true });
});

/** @param {number} seed */
function arrangedBank(seed) {
  const rng = createRng(seed);
  const questions = bank.getQuestions(bank.listMeta().map((m) => m.id));
  return questions.map((question) => ({ question, shown: arrangeOptions(question, rng) }));
}

for (const seed of [1, 42, 20261208, 987654321]) {
  test(`all right scores 100% and all wrong scores 0% (seed ${seed})`, () => {
    const arranged = arrangedBank(seed);
    assert.equal(arranged.length, bank.count());

    const right = [];
    const wrong = [];
    for (const { question, shown } of arranged) {
      assert.equal(shown.length, question.show, `${question.id} shows ${question.show} options`);
      const correctId = /** @type {{id: string}} */ (question.options.find((o) => o.correct)).id;
      const correctLetter = OPTION_LETTERS[shown.indexOf(correctId)];
      const wrongLetter = OPTION_LETTERS[shown.findIndex((id) => id !== correctId)];

      const good = gradeItem(question, shown, correctLetter);
      const bad = gradeItem(question, shown, wrongLetter);
      const blank = gradeItem(question, shown, null);
      assert.equal(good.isCorrect, true, question.id);
      assert.equal(bad.isCorrect, false, question.id);
      assert.equal(blank.isCorrect, false, question.id);
      right.push({ content_area: question.content_area, isCorrect: good.isCorrect, timeMs: 1000 });
      wrong.push({ content_area: question.content_area, isCorrect: bad.isCorrect, timeMs: 1000 });

      // Every option reference renders, and no raw token is left for the review screen.
      for (const text of [...question.explanation, question.trap]) {
        const rendered = renderRefs(text, question, shown);
        assert.doesNotMatch(rendered, OPTION_REF, question.id);
      }
    }
    assert.equal(scoreAttempt(right, 0, 60_000).percent, 100);
    assert.equal(scoreAttempt(wrong, 0, 60_000).percent, 0);
  });
}
