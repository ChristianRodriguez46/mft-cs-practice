import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_AREAS, FULL_EXAM_TARGETS } from '../../server/contracts.js';
import { weakAreaWeights } from '../../server/core/weak.js';

/** @typedef {import('../../server/contracts.js').QuestionMeta} QuestionMeta */
/** @typedef {import('../../server/contracts.js').ContentArea} ContentArea */

/**
 * @param {string} id
 * @param {ContentArea} area
 * @returns {QuestionMeta}
 */
const question = (id, area) => ({ id, content_area: area, section: 's', topic: 't', group_id: null, group_pos: 0, demo: false });

/** @param {[string, { seen: number, correct: number, lastCorrect: boolean | null }][]} entries */
const history = (entries) => ({ recentIds: new Set(), perQuestion: new Map(entries), missedIds: new Set(), flaggedIds: new Set() });

test('with no history the weights follow the full-exam mix, in CONTENT_AREAS order', () => {
  const weights = weakAreaWeights([question('P-Q1', 'Programming')], history([]));
  assert.deepEqual([...weights.keys()], [...CONTENT_AREAS]);
  for (const [area, w] of weights) assert.equal(w, 0.5 * FULL_EXAM_TARGETS[area]);
});

test('weight is the Laplace-smoothed miss rate over the area times its exam share', () => {
  const meta = [question('P-Q1', 'Programming'), question('P-Q2', 'Programming'), question('S-Q1', 'Systems')];
  const weights = weakAreaWeights(meta, history([
    ['P-Q1', { seen: 3, correct: 3, lastCorrect: true }],
    ['P-Q2', { seen: 1, correct: 1, lastCorrect: true }],
    ['S-Q1', { seen: 4, correct: 0, lastCorrect: false }],
  ]));
  assert.equal(weights.get('Programming'), (1 - 5 / 6) * FULL_EXAM_TARGETS.Programming);
  assert.equal(weights.get('Systems'), (1 - 1 / 6) * FULL_EXAM_TARGETS.Systems);
  assert.ok(/** @type {number} */ (weights.get('Systems')) > /** @type {number} */ (weights.get('Programming')));
});

test('history for questions no longer in the bank is ignored', () => {
  const weights = weakAreaWeights([], history([['GONE-Q1', { seen: 9, correct: 0, lastCorrect: false }]]));
  for (const [area, w] of weights) assert.equal(w, 0.5 * FULL_EXAM_TARGETS[area]);
});
