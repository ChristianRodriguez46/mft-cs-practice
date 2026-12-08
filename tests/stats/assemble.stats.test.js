import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTENT_AREAS, FULL_EXAM_SIZE, FULL_EXAM_TARGETS } from '../../server/contracts.js';
import { createRng } from '../../server/core/rng.js';
import { assemble, planQuotas } from '../../server/core/assemble.js';
import { arrangeOptions } from '../../server/core/options.js';

/** @typedef {import('../../server/contracts.js').QuestionMeta} QuestionMeta */
/** @typedef {import('../../server/contracts.js').ContentArea} ContentArea */
/** @typedef {import('../../server/contracts.js').HistorySnapshot} HistorySnapshot */

const DRAWS = 1000;

/**
 * Builds QuestionMeta from the seed bank, reading only the fields assembly
 * uses so it works with bank schema v1 and v2. group_pos follows file order.
 * @returns {QuestionMeta[]}
 */
function loadSeedMeta() {
  const bank = JSON.parse(readFileSync(new URL('../../data/seed/question-bank.json', import.meta.url), 'utf8'));
  /** @type {Map<string, number>} */
  const nextPos = new Map();
  return bank.questions.map((/** @type {any} */ question) => {
    const groupId = question.group?.id ?? null;
    let groupPos = 0;
    if (groupId !== null) {
      groupPos = nextPos.get(groupId) ?? 0;
      nextPos.set(groupId, groupPos + 1);
    }
    return {
      id: String(question.id),
      content_area: question.content_area,
      section: String(question.section ?? ''),
      topic: String(question.topic ?? ''),
      group_id: groupId,
      group_pos: groupPos,
      demo: question.demo === true,
    };
  });
}

/**
 * @param {Set<string>} [recentIds]
 * @returns {HistorySnapshot}
 */
const history = (recentIds = new Set()) => ({ recentIds, perQuestion: new Map(), missedIds: new Set(), flaggedIds: new Set() });

const meta = loadSeedMeta();
const byId = new Map(meta.map((m) => [m.id, m]));
const areaList = /** @type {ContentArea[]} */ ([...CONTENT_AREAS]);
const available = new Map(areaList.map((area) => [area, meta.filter((m) => m.content_area === area).length]));
const expected = planQuotas(FULL_EXAM_SIZE, areaList, new Map(areaList.map((area) => [area, FULL_EXAM_TARGETS[area]])), available).quotas;

/** @type {Map<string, string[]>} */
const groups = new Map();
for (const m of meta) if (m.group_id) groups.set(m.group_id, [...(groups.get(m.group_id) ?? []), m.id]);

/**
 * @param {string[]} a
 * @param {string[]} b
 */
const overlap = (a, b) => {
  const set = new Set(a);
  return b.filter((id) => set.has(id)).length;
};

test(`${DRAWS} seeded full exams from the real seed: size, area counts, groups`, () => {
  assert.ok(meta.length >= FULL_EXAM_SIZE, 'seed bank should hold at least 66 questions');
  /** @type {string[] | null} */
  let previous = null;
  let identicalPairs = 0;
  for (let seed = 1; seed <= DRAWS; seed += 1) {
    const { ids } = assemble({ kind: 'full', meta, history: history(), rng: createRng(seed) });
    assert.equal(ids.length, FULL_EXAM_SIZE);
    assert.equal(new Set(ids).size, FULL_EXAM_SIZE);

    /** @type {Map<ContentArea, number>} */
    const counts = new Map(areaList.map((area) => [area, 0]));
    for (const id of ids) {
      const area = /** @type {QuestionMeta} */ (byId.get(id)).content_area;
      counts.set(area, (counts.get(area) ?? 0) + 1);
    }
    assert.deepEqual(counts, expected);

    for (const members of groups.values()) {
      const start = ids.indexOf(members[0]);
      if (start === -1) {
        assert.ok(members.every((id) => !ids.includes(id)));
      } else {
        assert.deepEqual(ids.slice(start, start + members.length), members);
      }
    }

    if (previous && previous.join() === ids.join()) identicalPairs += 1;
    previous = ids;
  }
  assert.equal(identicalPairs, 0, 'consecutive draws should differ');
});

test('recent questions are avoided: overlap with the previous draw drops', () => {
  const programming = new Set(meta.filter((m) => m.content_area === 'Programming').map((m) => m.id));
  let overlapFresh = 0;
  let overlapRecent = 0;
  let programmingFresh = 0;
  let programmingRecent = 0;
  for (let seed = 1; seed <= DRAWS; seed += 1) {
    const first = assemble({ kind: 'full', meta, history: history(), rng: createRng(seed) }).ids;
    const fresh = assemble({ kind: 'full', meta, history: history(), rng: createRng(seed + 100_000) }).ids;
    const avoiding = assemble({ kind: 'full', meta, history: history(new Set(first)), rng: createRng(seed + 100_000) }).ids;
    overlapFresh += overlap(first, fresh);
    overlapRecent += overlap(first, avoiding);
    programmingFresh += overlap(first.filter((id) => programming.has(id)), fresh);
    programmingRecent += overlap(first.filter((id) => programming.has(id)), avoiding);
  }
  const mean = (/** @type {number} */ total) => Math.round((total / DRAWS) * 100) / 100;
  console.log(`overlap with previous draw, mean of ${DRAWS}: all areas ${mean(overlapFresh)} (empty history) vs ${mean(overlapRecent)} (recentIds = previous); Programming ${mean(programmingFresh)} vs ${mean(programmingRecent)}`);
  assert.ok(overlapRecent < overlapFresh);
  assert.equal(programmingRecent, 0, 'Programming has 74 questions, so a second draw can avoid every recent one');
  assert.ok(mean(programmingFresh) > 2);
});

test('options: the correct option lands in each of 5 positions 20% ± 2% over 5,000 shuffles', () => {
  const question = /** @type {import('../../server/contracts.js').BankQuestion} */ (/** @type {unknown} */ ({
    id: 'T-Q1',
    show: 5,
    order: 'shuffle',
    options: Array.from({ length: 7 }, (_, i) => ({ id: `o${i + 1}`, text: String(i), correct: i === 0 })),
  }));
  const rng = createRng(2026);
  const positions = [0, 0, 0, 0, 0];
  const runs = 5000;
  for (let i = 0; i < runs; i += 1) positions[arrangeOptions(question, rng).indexOf('o1')] += 1;
  console.log(`correct option position shares: ${positions.map((n) => (n / runs * 100).toFixed(1) + '%').join(', ')}`);
  for (const n of positions) assert.ok(Math.abs(n / runs - 0.2) <= 0.02, `share ${n / runs}`);
});
