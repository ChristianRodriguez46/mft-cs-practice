import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_AREAS, FULL_EXAM_TARGETS, DEMO_SIZE, PRACTICE_TOPIC_SIZE, WEAK_AREA_DEFAULT_SIZE } from '../../server/contracts.js';
import { createRng } from '../../server/core/rng.js';
import { assemble, buildUnits, distributeByWeight, planQuotas } from '../../server/core/assemble.js';

/** @typedef {import('../../server/contracts.js').QuestionMeta} QuestionMeta */
/** @typedef {import('../../server/contracts.js').ContentArea} ContentArea */
/** @typedef {import('../../server/contracts.js').HistorySnapshot} HistorySnapshot */

/**
 * @param {string} id
 * @param {ContentArea} area
 * @param {Partial<QuestionMeta>} [extra]
 * @returns {QuestionMeta}
 */
const q = (id, area, extra = {}) => ({ id, content_area: area, section: 'sec', topic: 'top', group_id: null, group_pos: 0, demo: false, ...extra });

/**
 * @param {Partial<HistorySnapshot>} [parts]
 * @returns {HistorySnapshot}
 */
const history = (parts = {}) => ({ recentIds: new Set(), perQuestion: new Map(), missedIds: new Set(), flaggedIds: new Set(), ...parts });

/**
 * A bank with `perArea[area]` singles per area, ids like "P-Q1".
 * @param {Partial<Record<ContentArea, number>>} perArea
 * @returns {QuestionMeta[]}
 */
function bank(perArea) {
  /** @type {QuestionMeta[]} */
  const meta = [];
  for (const [index, area] of CONTENT_AREAS.entries()) {
    const n = perArea[/** @type {ContentArea} */ (area)] ?? 0;
    for (let i = 1; i <= n; i += 1) meta.push(q(`A${index}-Q${i}`, /** @type {ContentArea} */ (area)));
  }
  return meta;
}

/** @type {Record<ContentArea, number>} */
const REAL_COUNTS = {
  'Discrete Structures': 11, Programming: 74, 'Algorithms and Complexity': 12, Systems: 18,
  'Software Engineering': 4, 'Information Management': 4, 'Other Topics': 4,
};

/**
 * @param {QuestionMeta[]} meta
 * @param {string[]} ids
 */
function countByArea(meta, ids) {
  const byId = new Map(meta.map((m) => [m.id, m]));
  /** @type {Record<string, number>} */
  const counts = {};
  for (const id of ids) {
    const area = /** @type {QuestionMeta} */ (byId.get(id)).content_area;
    counts[area] = (counts[area] ?? 0) + 1;
  }
  return counts;
}

/**
 * Asserts every group in `meta` appears either not at all or whole, in order, contiguous.
 * @param {QuestionMeta[]} meta
 * @param {string[]} ids
 */
function assertGroupsWhole(meta, ids) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const m of [...meta].sort((x, y) => x.group_pos - y.group_pos)) {
    if (m.group_id) groups.set(m.group_id, [...(groups.get(m.group_id) ?? []), m.id]);
  }
  for (const members of groups.values()) {
    const start = ids.indexOf(members[0]);
    if (start === -1) {
      assert.ok(members.every((id) => !ids.includes(id)), `group split: ${members.join(',')}`);
      continue;
    }
    assert.deepEqual(ids.slice(start, start + members.length), members);
  }
}

test('distributeByWeight uses largest remainders and respects caps', () => {
  /** @type {ContentArea[]} */
  const areas = ['Programming', 'Systems'];
  const weights = new Map([['Programming', 16], ['Systems', 13]]);
  const uncapped = distributeByWeight(2, areas, /** @type {Map<ContentArea, number>} */ (weights), new Map([['Programming', Infinity], ['Systems', Infinity]]));
  assert.deepEqual([...uncapped], [['Programming', 1], ['Systems', 1]]);
  const capped = distributeByWeight(5, areas, /** @type {Map<ContentArea, number>} */ (weights), new Map([['Programming', 10], ['Systems', 1]]));
  assert.deepEqual([...capped], [['Programming', 4], ['Systems', 1]]);
});

test('planQuotas on the real seed counts: short areas give all, the rest fill the gap', () => {
  const plan = planQuotas(66, /** @type {ContentArea[]} */ ([...CONTENT_AREAS]), new Map(Object.entries(FULL_EXAM_TARGETS).map(([a, n]) => [/** @type {ContentArea} */ (a), n])), new Map(Object.entries(REAL_COUNTS).map(([a, n]) => [/** @type {ContentArea} */ (a), n])));
  assert.deepEqual(Object.fromEntries(plan.quotas), {
    'Discrete Structures': 11, Programming: 17, 'Algorithms and Complexity': 12, Systems: 14,
    'Software Engineering': 4, 'Information Management': 4, 'Other Topics': 4,
  });
  assert.deepEqual(plan.notes, [
    'Discrete Structures: 11 of 12 available; 1 filled from other areas.',
    'Algorithms and Complexity: 12 of 13 available; 1 filled from other areas.',
  ]);
});

test('full exam: exact targets when every area has enough', () => {
  const meta = bank({ 'Discrete Structures': 20, Programming: 20, 'Algorithms and Complexity': 20, Systems: 20, 'Software Engineering': 10, 'Information Management': 10, 'Other Topics': 10 });
  const { ids, notes } = assemble({ kind: 'full', meta, history: history(), rng: createRng(1) });
  assert.equal(ids.length, 66);
  assert.equal(new Set(ids).size, 66);
  assert.deepEqual(countByArea(meta, ids), { ...FULL_EXAM_TARGETS });
  assert.deepEqual(notes, []);
});

test('full exam: an area with 0 questions is filled from the others with a note', () => {
  const meta = bank({ 'Discrete Structures': 20, Programming: 30, 'Algorithms and Complexity': 20, Systems: 20, 'Software Engineering': 10, 'Information Management': 10 });
  const { ids, notes } = assemble({ kind: 'full', meta, history: history(), rng: createRng(2) });
  assert.equal(ids.length, 66);
  assert.equal(countByArea(meta, ids)['Other Topics'], undefined);
  assert.deepEqual(notes, ['Other Topics: 0 of 4 available; 4 filled from other areas.']);
});

test('full exam: a bank under 66 gives everything with a note', () => {
  const meta = bank({ Programming: 10, Systems: 5 });
  const { ids, notes } = assemble({ kind: 'full', meta, history: history(), rng: createRng(3) });
  assert.equal(ids.length, 15);
  assert.ok(notes.some((n) => n.startsWith('Only 15 questions')));
});

test('full exam: groups stay whole, ordered by group_pos and contiguous', () => {
  const meta = bank({ 'Discrete Structures': 12, Programming: 30, 'Algorithms and Complexity': 13, Systems: 13, 'Software Engineering': 4, 'Information Management': 4, 'Other Topics': 4 });
  meta.push(
    q('G-Q3', 'Programming', { group_id: 'G1', group_pos: 2 }),
    q('G-Q1', 'Programming', { group_id: 'G1', group_pos: 0 }),
    q('G-Q2', 'Programming', { group_id: 'G1', group_pos: 1 }),
  );
  let included = 0;
  for (let seed = 0; seed < 200; seed += 1) {
    const { ids } = assemble({ kind: 'full', meta, history: history(), rng: createRng(seed) });
    assert.equal(ids.length, 66);
    assertGroupsWhole(meta, ids);
    if (ids.includes('G-Q1')) included += 1;
  }
  assert.ok(included > 0, 'the group should be drawn sometimes');
});

test('full exam: a group larger than the remaining quota is skipped when singles fit', () => {
  const meta = bank({ 'Discrete Structures': 12, Programming: 20, 'Algorithms and Complexity': 13, Systems: 13, 'Software Engineering': 3, 'Information Management': 4, 'Other Topics': 4 });
  meta.push(
    q('SE-G1', 'Software Engineering', { group_id: 'SEG', group_pos: 0 }),
    q('SE-G2', 'Software Engineering', { group_id: 'SEG', group_pos: 1 }),
    q('SE-G3', 'Software Engineering', { group_id: 'SEG', group_pos: 2 }),
  );
  for (let seed = 0; seed < 50; seed += 1) {
    const { ids, notes } = assemble({ kind: 'full', meta, history: history(), rng: createRng(seed) });
    assert.equal(ids.length, 66);
    assert.equal(countByArea(meta, ids)['Software Engineering'], 4);
    assertGroupsWhole(meta, ids);
    assert.deepEqual(notes, []);
  }
});

test('full exam: when only an oversized group can complete an area, the total stays 66', () => {
  const meta = bank({ 'Discrete Structures': 12, Programming: 20, 'Algorithms and Complexity': 13, Systems: 13, 'Software Engineering': 1, 'Information Management': 4, 'Other Topics': 4 });
  meta.push(
    q('SE-G1', 'Software Engineering', { group_id: 'SEG', group_pos: 0 }),
    q('SE-G2', 'Software Engineering', { group_id: 'SEG', group_pos: 1 }),
    q('SE-G3', 'Software Engineering', { group_id: 'SEG', group_pos: 2 }),
    q('SE-H1', 'Software Engineering', { group_id: 'SEH', group_pos: 0 }),
    q('SE-H2', 'Software Engineering', { group_id: 'SEH', group_pos: 1 }),
  );
  for (let seed = 0; seed < 50; seed += 1) {
    const { ids, notes } = assemble({ kind: 'full', meta, history: history(), rng: createRng(seed) });
    assert.equal(ids.length, 66);
    assert.equal(new Set(ids).size, 66);
    assertGroupsWhole(meta, ids);
    const se = countByArea(meta, ids)['Software Engineering'];
    if (se !== 4) assert.ok(notes.some((n) => n.startsWith('Software Engineering:')), `note expected for ${se}`);
  }
});

test('a group spanning two areas counts toward both', () => {
  const meta = bank({ 'Discrete Structures': 11, Programming: 20, 'Algorithms and Complexity': 12, Systems: 13, 'Software Engineering': 4, 'Information Management': 4, 'Other Topics': 4 });
  meta.push(
    q('X-Q1', 'Discrete Structures', { group_id: 'X', group_pos: 0 }),
    q('X-Q2', 'Algorithms and Complexity', { group_id: 'X', group_pos: 1 }),
  );
  const { ids } = assemble({ kind: 'full', meta, history: history(), rng: createRng(4) });
  assert.equal(ids.length, 66);
  assert.deepEqual(countByArea(meta, ids), { ...FULL_EXAM_TARGETS });
  assertGroupsWhole(meta, ids);
});

test('recent questions are drawn only after unseen ones', () => {
  const meta = bank({ 'Discrete Structures': 24, Programming: 32, 'Algorithms and Complexity': 26, Systems: 26, 'Software Engineering': 8, 'Information Management': 8, 'Other Topics': 8 });
  const first = assemble({ kind: 'full', meta, history: history(), rng: createRng(5) });
  const second = assemble({ kind: 'full', meta, history: history({ recentIds: new Set(first.ids) }), rng: createRng(6) });
  assert.equal(second.ids.filter((id) => first.ids.includes(id)).length, 0);
});

test('the same seed gives the same test; empty history works', () => {
  const meta = bank(REAL_COUNTS);
  const a = assemble({ kind: 'full', meta, history: history(), rng: createRng(77) });
  const b = assemble({ kind: 'full', meta, history: history(), rng: createRng(77) });
  assert.deepEqual(a, b);
});

test('custom: count split over chosen areas by target, with fallback inside them', () => {
  const meta = bank({ Programming: 40, Systems: 3, 'Discrete Structures': 40 });
  const { ids, notes } = assemble({ kind: 'custom', meta, history: history(), rng: createRng(8), count: 29, areas: ['Programming', 'Systems'] });
  assert.equal(ids.length, 29);
  assert.deepEqual(countByArea(meta, ids), { Programming: 26, Systems: 3 });
  assert.deepEqual(notes, ['Systems: 3 of 13 available; 10 filled from other areas.']);
});

test('custom: rejects missing or unknown areas and bad counts', () => {
  const meta = bank({ Programming: 5 });
  assert.throws(() => assemble({ kind: 'custom', meta, history: history(), rng: createRng(1), count: 5 }), RangeError);
  assert.throws(() => assemble({ kind: 'custom', meta, history: history(), rng: createRng(1), count: 5, areas: [/** @type {ContentArea} */ ('Art')] }), RangeError);
  assert.throws(() => assemble({ kind: 'custom', meta, history: history(), rng: createRng(1), count: 0, areas: ['Programming'] }), RangeError);
});

test('weak: default size, more questions from the weaker area, missed first', () => {
  const meta = bank({ Programming: 30, Systems: 30 });
  const perQuestion = new Map();
  for (const m of meta) {
    perQuestion.set(m.id, m.content_area === 'Systems' ? { seen: 2, correct: 0, lastCorrect: false } : { seen: 2, correct: 2, lastCorrect: true });
  }
  const missedIds = new Set(meta.filter((m) => m.content_area === 'Systems').slice(0, 3).map((m) => m.id));
  const { ids } = assemble({ kind: 'weak', meta, history: history({ perQuestion, missedIds }), rng: createRng(9) });
  assert.equal(ids.length, WEAK_AREA_DEFAULT_SIZE);
  const counts = countByArea(meta, ids);
  assert.ok(counts.Systems > (counts.Programming ?? 0), JSON.stringify(counts));
  for (const id of missedIds) assert.ok(ids.includes(id));
});

test('weak: never-seen questions come before seen ones inside an area', () => {
  const meta = bank({ Programming: 40 });
  const perQuestion = new Map(meta.slice(0, 30).map((m) => [m.id, { seen: 1, correct: 1, lastCorrect: true }]));
  const { ids } = assemble({ kind: 'weak', meta, history: history({ perQuestion }), rng: createRng(10), count: 10 });
  assert.deepEqual([...ids].sort(), meta.slice(30).map((m) => m.id).sort());
});

test('review: pulls whole groups, honors reviewOf and count, notes when empty', () => {
  const meta = [
    q('R-Q1', 'Programming'), q('R-Q2', 'Programming'), q('R-Q3', 'Systems'),
    q('R-G1', 'Systems', { group_id: 'RG', group_pos: 0 }), q('R-G2', 'Systems', { group_id: 'RG', group_pos: 1 }),
  ];
  const h = history({ missedIds: new Set(['R-Q1', 'R-G2']), flaggedIds: new Set(['R-Q3']) });
  const both = assemble({ kind: 'review', meta, history: h, rng: createRng(11) });
  assert.deepEqual([...both.ids].sort(), ['R-G1', 'R-G2', 'R-Q1', 'R-Q3']);
  assertGroupsWhole(meta, both.ids);
  const flagged = assemble({ kind: 'review', meta, history: h, rng: createRng(11), reviewOf: 'flagged' });
  assert.deepEqual(flagged.ids, ['R-Q3']);
  const limited = assemble({ kind: 'review', meta, history: h, rng: createRng(12), count: 1 });
  assert.equal(limited.ids.length, 1);
  const none = assemble({ kind: 'review', meta, history: history(), rng: createRng(13), reviewOf: 'missed' });
  assert.deepEqual(none, { ids: [], notes: ['No missed questions to review yet.'] });
});

test('topic: same topic first, then section, then area; topicOf itself excluded', () => {
  const meta = [
    q('T-Q1', 'Programming', { section: 'S1', topic: 'recursion' }),
    q('T-Q2', 'Programming', { section: 'S1', topic: 'recursion' }),
    q('T-Q3', 'Programming', { section: 'S1', topic: 'recursion' }),
    q('T-Q4', 'Programming', { section: 'S1', topic: 'loops' }),
    q('T-Q5', 'Programming', { section: 'S2', topic: 'types' }),
    q('T-Q6', 'Programming', { section: 'S2', topic: 'types' }),
    q('T-Q7', 'Systems', { section: 'S1', topic: 'recursion' }),
    q('T-Q8', 'Systems', { section: 'S9', topic: 'caches' }),
  ];
  const { ids, notes } = assemble({ kind: 'topic', meta, history: history(), rng: createRng(14), topicOf: 'T-Q1' });
  assert.equal(ids.length, PRACTICE_TOPIC_SIZE);
  assert.ok(!ids.includes('T-Q1'));
  for (const id of ['T-Q2', 'T-Q3', 'T-Q7', 'T-Q4']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('T-Q8'));
  assert.equal(notes.length, 1);
  const unknown = assemble({ kind: 'topic', meta, history: history(), rng: createRng(1), topicOf: 'NO-Q1' });
  assert.deepEqual(unknown.ids, []);
});

test('topic: topicOf is used only when nothing else is left', () => {
  const meta = [q('T-Q1', 'Programming', { topic: 'x' }), q('T-Q2', 'Programming', { topic: 'x' })];
  const { ids } = assemble({ kind: 'topic', meta, history: history(), rng: createRng(15), topicOf: 'T-Q1' });
  assert.deepEqual([...ids].sort(), ['T-Q1', 'T-Q2']);
});

test('demo: only ungrouped demo questions, DEMO_SIZE of them', () => {
  const meta = bank({ Programming: 30 }).map((m, i) => ({ ...m, demo: i < 15 }));
  meta.push(q('D-G1', 'Systems', { group_id: 'DG', demo: true }));
  const { ids, notes } = assemble({ kind: 'demo', meta, history: history(), rng: createRng(16) });
  assert.equal(ids.length, DEMO_SIZE);
  const demoIds = new Set(meta.filter((m) => m.demo && !m.group_id).map((m) => m.id));
  assert.ok(ids.every((id) => demoIds.has(id)));
  assert.deepEqual(notes, []);
  const few = assemble({ kind: 'demo', meta: bank({ Programming: 3 }).map((m) => ({ ...m, demo: true })), history: history(), rng: createRng(1) });
  assert.equal(few.ids.length, 3);
  assert.equal(few.notes.length, 1);
});

test('buildUnits rejects duplicate ids; unknown kinds throw', () => {
  assert.throws(() => buildUnits([q('A-Q1', 'Programming'), q('A-Q1', 'Systems')]), /duplicate/);
  assert.throws(() => assemble({ kind: /** @type {'full'} */ ('exam'), meta: [], history: history(), rng: createRng(1) }), RangeError);
});
