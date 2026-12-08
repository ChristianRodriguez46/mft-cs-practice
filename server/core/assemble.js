/**
 * Test assembly: picks which questions an attempt contains and in what order.
 *
 * Every question group is one unit (all members, in group_pos order, kept
 * together); every ungrouped question is a unit of one. Units are chosen per
 * content area against a quota, then the chosen units are shuffled.
 * Pure: randomness comes only from the injected rng.
 */
import {
  CONTENT_AREAS, FULL_EXAM_TARGETS, FULL_EXAM_SIZE, CUSTOM_MAX, DEMO_SIZE,
  PRACTICE_TOPIC_SIZE, WEAK_AREA_DEFAULT_SIZE,
} from '../contracts.js';
import { weakAreaWeights } from './weak.js';

/** @typedef {import('../contracts.js').ContentArea} ContentArea */
/** @typedef {import('../contracts.js').QuestionMeta} QuestionMeta */
/** @typedef {import('../contracts.js').HistorySnapshot} HistorySnapshot */
/** @typedef {import('../contracts.js').AttemptKind} AttemptKind */
/** @typedef {import('./rng.js').Rng} Rng */

/**
 * @typedef {object} Unit
 * @property {string[]} ids                         Member ids in display order.
 * @property {Map<ContentArea, number>} areaCounts  Questions per area in this unit.
 */

/**
 * @typedef {object} AssembleInput
 * @property {AttemptKind} kind
 * @property {readonly QuestionMeta[]} meta
 * @property {HistorySnapshot} history
 * @property {Rng} rng
 * @property {number} [count]
 * @property {readonly ContentArea[]} [areas]                 custom only.
 * @property {'missed' | 'flagged' | 'both'} [reviewOf]      review only; default both.
 * @property {string} [topicOf]                               topic only.
 */

/**
 * @typedef {object} AssembleResult
 * @property {string[]} ids     Question ids in attempt order.
 * @property {string[]} notes   Human-readable notes, e.g. when an area was short.
 */

/**
 * Assembles the question list for one attempt.
 * @param {AssembleInput} input
 * @returns {AssembleResult}
 */
export function assemble(input) {
  const { kind, meta, history, rng } = input;
  const units = buildUnits(meta);
  if (input.count !== undefined && (!Number.isInteger(input.count) || input.count < 1)) {
    throw new RangeError('count must be a positive integer');
  }
  switch (kind) {
    case 'full':
      return assembleByQuota({
        units, rng, total: FULL_EXAM_SIZE, areas: CONTENT_AREAS, weights: targetWeights(CONTENT_AREAS),
        rankUnit: recencyRank(history),
      });
    case 'custom':
      return assembleCustom(units, history, rng, input);
    case 'weak': {
      const weights = weakAreaWeights(meta, history);
      return assembleByQuota({
        units, rng, total: Math.min(input.count ?? WEAK_AREA_DEFAULT_SIZE, CUSTOM_MAX), areas: CONTENT_AREAS, weights,
        rankUnit: weakRank(history),
      });
    }
    case 'review':
      return assembleReview(units, history, rng, input);
    case 'topic':
      return assembleTopic(units, meta, history, rng, input);
    case 'demo':
      return assembleDemo(meta, rng);
    default:
      throw new RangeError(`unknown attempt kind: ${String(kind)}`);
  }
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/**
 * Groups questions into units, in first-appearance order.
 * @param {readonly QuestionMeta[]} meta
 * @returns {Unit[]}
 */
export function buildUnits(meta) {
  /** @type {Set<string>} */
  const seenIds = new Set();
  /** @type {Map<string, QuestionMeta[]>} */
  const groups = new Map();
  /** @type {(QuestionMeta[])[]} */
  const ordered = [];
  for (const question of meta) {
    if (seenIds.has(question.id)) throw new Error(`duplicate question id: ${question.id}`);
    seenIds.add(question.id);
    if (question.group_id === null) {
      ordered.push([question]);
      continue;
    }
    let members = groups.get(question.group_id);
    if (!members) {
      members = [];
      groups.set(question.group_id, members);
      ordered.push(members);
    }
    members.push(question);
  }
  return ordered.map((members) => {
    const sorted = [...members].sort((x, y) => x.group_pos - y.group_pos);
    /** @type {Map<ContentArea, number>} */
    const areaCounts = new Map();
    for (const question of sorted) areaCounts.set(question.content_area, (areaCounts.get(question.content_area) ?? 0) + 1);
    return { ids: sorted.map((question) => question.id), areaCounts };
  });
}

/**
 * @param {Unit} unit
 * @returns {number}
 */
function unitSize(unit) {
  return unit.ids.length;
}

/**
 * Puts units in random order and flattens them into ids.
 * @param {Unit[]} units
 * @param {Rng} rng
 * @returns {string[]}
 */
function orderUnits(units, rng) {
  return rng.shuffle(units).flatMap((unit) => unit.ids);
}

/**
 * Shuffles units, then stably sorts them by rank (lower rank first),
 * so ties are broken at random.
 * @param {Unit[]} units
 * @param {(unit: Unit) => number} rankUnit
 * @param {Rng} rng
 * @returns {Unit[]}
 */
function preferenceOrder(units, rankUnit, rng) {
  const ranked = rng.shuffle(units).map((unit) => ({ unit, rank: rankUnit(unit) }));
  ranked.sort((x, y) => x.rank - y.rank);
  return ranked.map((entry) => entry.unit);
}

/**
 * Takes units in the given order while they fit in `limit` questions.
 * @param {Unit[]} orderedUnits
 * @param {number} limit
 * @returns {Unit[]}
 */
function takeFitting(orderedUnits, limit) {
  /** @type {Unit[]} */
  const taken = [];
  let room = limit;
  for (const unit of orderedUnits) {
    if (room === 0) break;
    if (unitSize(unit) <= room) {
      taken.push(unit);
      room -= unitSize(unit);
    }
  }
  return taken;
}

// ---------------------------------------------------------------------------
// Ranking (lower is preferred)
// ---------------------------------------------------------------------------

/**
 * Unseen units first: a unit counts as seen when any member was in a recent attempt.
 * @param {HistorySnapshot} history
 * @returns {(unit: Unit) => number}
 */
function recencyRank(history) {
  return (unit) => (unit.ids.some((id) => history.recentIds.has(id)) ? 1 : 0);
}

/**
 * Missed first, then never seen, then the rest.
 * @param {HistorySnapshot} history
 * @returns {(unit: Unit) => number}
 */
function weakRank(history) {
  return (unit) => {
    if (unit.ids.some((id) => history.missedIds.has(id))) return 0;
    if (unit.ids.every((id) => (history.perQuestion.get(id)?.seen ?? 0) === 0)) return 1;
    return 2;
  };
}

// ---------------------------------------------------------------------------
// Quota planning
// ---------------------------------------------------------------------------

/**
 * @param {readonly string[]} areas
 * @returns {Map<ContentArea, number>}
 */
function targetWeights(areas) {
  return new Map(areas.map((area) => [/** @type {ContentArea} */ (area), FULL_EXAM_TARGETS[/** @type {ContentArea} */ (area)]]));
}

/**
 * Splits `amount` across areas in proportion to their weights by the
 * largest-remainder method, never giving an area more than its spare room.
 * Whatever a full area cannot take is split again among the others. Ties
 * go to the area listed first.
 * @param {number} amount
 * @param {readonly ContentArea[]} areas
 * @param {Map<ContentArea, number>} weights
 * @param {Map<ContentArea, number>} spare     Room per area (Infinity for no cap).
 * @returns {Map<ContentArea, number>} additions per area
 */
export function distributeByWeight(amount, areas, weights, spare) {
  /** @type {Map<ContentArea, number>} */
  const added = new Map(areas.map((area) => [area, 0]));
  let left = amount;
  while (left > 0) {
    const open = areas.filter((area) => (spare.get(area) ?? 0) - (added.get(area) ?? 0) > 0);
    if (open.length === 0) break;
    const positive = open.filter((area) => (weights.get(area) ?? 0) > 0);
    const receivers = positive.length > 0 ? positive : open;
    const weightOf = (/** @type {ContentArea} */ area) => (positive.length > 0 ? weights.get(area) ?? 0 : 1);
    const weightSum = receivers.reduce((sum, area) => sum + weightOf(area), 0);
    const shares = receivers.map((area) => {
      const exact = (left * weightOf(area)) / weightSum;
      const room = (spare.get(area) ?? 0) - (added.get(area) ?? 0);
      const whole = Math.min(Math.floor(exact), room);
      return { area, whole, fraction: exact - Math.floor(exact), room };
    });
    let given = 0;
    for (const share of shares) {
      added.set(share.area, (added.get(share.area) ?? 0) + share.whole);
      given += share.whole;
    }
    let leftover = left - given;
    const byRemainder = shares
      .map((share, index) => ({ ...share, index }))
      .filter((share) => share.room - share.whole > 0)
      .sort((x, y) => y.fraction - x.fraction || x.index - y.index);
    for (const share of byRemainder) {
      if (leftover === 0) break;
      added.set(share.area, (added.get(share.area) ?? 0) + 1);
      given += 1;
      leftover -= 1;
    }
    left -= given;
  }
  return added;
}

/**
 * @typedef {object} QuotaPlan
 * @property {Map<ContentArea, number>} quotas
 * @property {string[]} notes
 */

/**
 * Plans questions per area. First splits `total` by weight as if every area
 * had enough questions; an area that is short gives all it has, and the
 * shortfall goes to the other areas in proportion to their weights.
 * @param {number} total
 * @param {readonly ContentArea[]} areas
 * @param {Map<ContentArea, number>} weights
 * @param {Map<ContentArea, number>} available   Questions available per area.
 * @returns {QuotaPlan}
 */
export function planQuotas(total, areas, weights, available) {
  const unlimited = new Map(areas.map((area) => [area, Infinity]));
  const ideal = distributeByWeight(total, areas, weights, unlimited);
  /** @type {Map<ContentArea, number>} */
  const quotas = new Map();
  let shortfall = 0;
  for (const area of areas) {
    const base = Math.min(ideal.get(area) ?? 0, available.get(area) ?? 0);
    quotas.set(area, base);
    shortfall += (ideal.get(area) ?? 0) - base;
  }
  const spare = new Map(areas.map((area) => [area, (available.get(area) ?? 0) - (quotas.get(area) ?? 0)]));
  const extra = distributeByWeight(shortfall, areas, weights, spare);
  let extraGiven = 0;
  for (const area of areas) {
    quotas.set(area, (quotas.get(area) ?? 0) + (extra.get(area) ?? 0));
    extraGiven += extra.get(area) ?? 0;
  }

  /** @type {string[]} */
  const notes = [];
  for (const area of areas) {
    const wanted = ideal.get(area) ?? 0;
    const have = available.get(area) ?? 0;
    if (have >= wanted) continue;
    const missing = wanted - have;
    notes.push(extraGiven >= shortfall
      ? `${area}: ${have} of ${wanted} available; ${missing} filled from other areas.`
      : `${area}: ${have} of ${wanted} available.`);
  }
  if (extraGiven < shortfall) {
    const planned = total - shortfall + extraGiven;
    notes.push(`Only ${planned} questions are available for this test (${total} requested).`);
  }
  return { quotas, notes };
}

// ---------------------------------------------------------------------------
// Drawing against quotas
// ---------------------------------------------------------------------------

/**
 * @param {Unit[]} units
 * @param {readonly ContentArea[]} areas
 * @returns {Map<ContentArea, number>}
 */
function countAvailable(units, areas) {
  const available = new Map(areas.map((area) => [area, 0]));
  for (const unit of units) {
    for (const [area, n] of unit.areaCounts) {
      if (available.has(area)) available.set(area, (available.get(area) ?? 0) + n);
    }
  }
  return available;
}

/**
 * @param {Unit} unit
 * @param {Map<ContentArea, number>} remaining
 * @returns {boolean}
 */
function fitsQuota(unit, remaining) {
  for (const [area, n] of unit.areaCounts) if (n > (remaining.get(area) ?? 0)) return false;
  return true;
}

/**
 * @param {Unit} unit
 * @param {Map<ContentArea, number>} remaining
 * @returns {number} questions this unit would add beyond the quotas
 */
function overshootOf(unit, remaining) {
  let over = 0;
  for (const [area, n] of unit.areaCounts) over += Math.max(0, n - (remaining.get(area) ?? 0));
  return over;
}

/**
 * Chooses units so each area gets exactly its quota where possible.
 * Areas with the least slack are filled first; inside an area units are
 * taken in preference order, skipping any unit that would overshoot a
 * quota. If an area can only be completed by overshooting, the unit with
 * the smallest overshoot is taken and the excess is taken back from
 * another area so the total stays exact.
 * @param {Unit[]} preferred        Units in preference order.
 * @param {readonly ContentArea[]} areas
 * @param {Map<ContentArea, number>} quotas
 * @param {Map<ContentArea, number>} available
 * @returns {Unit[]} chosen units
 */
function drawByQuota(preferred, areas, quotas, available) {
  const remaining = new Map(quotas);
  /** @type {Set<Unit>} */
  const chosen = new Set();
  /** @type {Unit[]} */
  const chosenOrder = [];
  const take = (/** @type {Unit} */ unit) => {
    chosen.add(unit);
    chosenOrder.push(unit);
    for (const [area, n] of unit.areaCounts) remaining.set(area, (remaining.get(area) ?? 0) - n);
  };
  const fillOrder = [...areas].sort((x, y) => ((available.get(x) ?? 0) - (quotas.get(x) ?? 0)) - ((available.get(y) ?? 0) - (quotas.get(y) ?? 0)));

  for (const area of fillOrder) {
    const queue = preferred.filter((unit) => unit.areaCounts.has(area));
    for (const unit of queue) {
      const left = remaining.get(area) ?? 0;
      if (left <= 0) break;
      if (chosen.has(unit) || !fitsQuota(unit, remaining)) continue;
      const after = left - (unit.areaCounts.get(area) ?? 0);
      const others = queue.filter((other) => other !== unit && !chosen.has(other) && fitsQuota(other, remaining));
      if (after > 0 && !canReachExactly(after, others.map((other) => other.areaCounts.get(area) ?? 0))) continue;
      take(unit);
    }
  }

  for (const area of fillOrder) {
    while ((remaining.get(area) ?? 0) > 0) {
      let best = /** @type {Unit | null} */ (null);
      let bestOver = Infinity;
      for (const unit of preferred) {
        if (chosen.has(unit) || !unit.areaCounts.has(area)) continue;
        const over = overshootOf(unit, remaining);
        if (over < bestOver) {
          best = unit;
          bestOver = over;
        }
      }
      if (!best) break;
      take(best);
      let excess = 0;
      for (const [unitArea, value] of remaining) {
        if (value < 0) {
          excess -= value;
          remaining.set(unitArea, 0);
        }
      }
      excess = absorbExcess(excess, remaining, chosenOrder, chosen, best);
      if (excess > 0) break;
    }
  }
  return chosenOrder.filter((unit) => chosen.has(unit));
}

/**
 * True when some subset of `sizes` adds up to exactly `target`.
 * @param {number} target
 * @param {number[]} sizes
 * @returns {boolean}
 */
function canReachExactly(target, sizes) {
  const singles = sizes.filter((size) => size === 1).length;
  if (singles >= target) return true;
  const reachable = new Uint8Array(target + 1);
  reachable[0] = 1;
  for (const size of sizes) {
    for (let sum = target; sum >= size; sum -= 1) if (reachable[sum - size]) reachable[sum] = 1;
  }
  return reachable[target] === 1;
}

/**
 * Takes `excess` questions back after an overshoot: first by lowering the
 * open quotas of other areas, then by dropping the latest chosen single
 * questions. Returns what could not be absorbed.
 * @param {number} excess
 * @param {Map<ContentArea, number>} remaining
 * @param {Unit[]} chosenOrder
 * @param {Set<Unit>} chosen
 * @param {Unit} keep
 * @returns {number}
 */
function absorbExcess(excess, remaining, chosenOrder, chosen, keep) {
  let left = excess;
  while (left > 0) {
    let target = /** @type {ContentArea | null} */ (null);
    for (const [area, value] of remaining) if (value > 0 && (target === null || value > (remaining.get(target) ?? 0))) target = area;
    if (target === null) break;
    remaining.set(target, (remaining.get(target) ?? 0) - 1);
    left -= 1;
  }
  const isDroppable = (/** @type {Unit} */ unit) => unit !== keep && chosen.has(unit) && unitSize(unit) === 1;
  const sharesArea = (/** @type {Unit} */ unit) => [...unit.areaCounts.keys()].some((area) => keep.areaCounts.has(area));
  for (const allowSameArea of [false, true]) {
    for (let i = chosenOrder.length - 1; i >= 0 && left > 0; i -= 1) {
      const unit = chosenOrder[i];
      if (!isDroppable(unit) || (!allowSameArea && sharesArea(unit))) continue;
      chosen.delete(unit);
      left -= 1;
    }
  }
  return left;
}

/**
 * @param {Unit[]} chosen
 * @param {readonly ContentArea[]} areas
 * @param {Map<ContentArea, number>} quotas
 * @returns {string[]}
 */
function quotaDriftNotes(chosen, areas, quotas) {
  const got = countAvailable(chosen, areas);
  /** @type {string[]} */
  const notes = [];
  for (const area of areas) {
    const want = quotas.get(area) ?? 0;
    const have = got.get(area) ?? 0;
    if (have !== want) notes.push(`${area}: ${have} instead of ${want}, so question sets stay whole.`);
  }
  return notes;
}

/**
 * @param {{ units: Unit[], rng: Rng, total: number, areas: readonly string[], weights: Map<ContentArea, number>, rankUnit: (unit: Unit) => number }} params
 * @returns {AssembleResult}
 */
function assembleByQuota({ units, rng, total, areas, weights, rankUnit }) {
  const areaList = /** @type {ContentArea[]} */ ([...areas]);
  const available = countAvailable(units, areaList);
  const plan = planQuotas(total, areaList, weights, available);
  const preferred = preferenceOrder(units, rankUnit, rng);
  const chosen = drawByQuota(preferred, areaList, plan.quotas, available);
  return { ids: orderUnits(chosen, rng), notes: [...plan.notes, ...quotaDriftNotes(chosen, areaList, plan.quotas)] };
}

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

/**
 * @param {Unit[]} units
 * @param {HistorySnapshot} history
 * @param {Rng} rng
 * @param {AssembleInput} input
 * @returns {AssembleResult}
 */
function assembleCustom(units, history, rng, input) {
  const requested = input.areas ?? [];
  if (requested.length === 0) throw new RangeError('custom tests need at least one area');
  for (const area of requested) if (!CONTENT_AREAS.includes(area)) throw new RangeError(`unknown area: ${String(area).slice(0, 40)}`);
  const areas = CONTENT_AREAS.filter((area) => requested.includes(/** @type {ContentArea} */ (area)));
  const inAreas = units.filter((unit) => [...unit.areaCounts.keys()].every((area) => areas.includes(area)));
  return assembleByQuota({
    units: inAreas, rng, total: Math.min(input.count ?? FULL_EXAM_SIZE, CUSTOM_MAX), areas,
    weights: targetWeights(areas), rankUnit: recencyRank(history),
  });
}

/**
 * @param {Unit[]} units
 * @param {HistorySnapshot} history
 * @param {Rng} rng
 * @param {AssembleInput} input
 * @returns {AssembleResult}
 */
function assembleReview(units, history, rng, input) {
  const reviewOf = input.reviewOf ?? 'both';
  const qualifies = (/** @type {string} */ id) => (
    (reviewOf !== 'flagged' && history.missedIds.has(id)) || (reviewOf !== 'missed' && history.flaggedIds.has(id))
  );
  const eligible = units.filter((unit) => unit.ids.some(qualifies));
  if (eligible.length === 0) {
    const label = { missed: 'missed', flagged: 'flagged', both: 'missed or flagged' }[reviewOf];
    return { ids: [], notes: [`No ${label} questions to review yet.`] };
  }
  const limit = Math.min(input.count ?? CUSTOM_MAX, CUSTOM_MAX);
  const chosen = takeFitting(rng.shuffle(eligible), limit);
  return { ids: orderUnits(chosen, rng), notes: [] };
}

/**
 * @param {Unit[]} units
 * @param {readonly QuestionMeta[]} meta
 * @param {HistorySnapshot} history
 * @param {Rng} rng
 * @param {AssembleInput} input
 * @returns {AssembleResult}
 */
function assembleTopic(units, meta, history, rng, input) {
  const base = meta.find((question) => question.id === input.topicOf);
  if (!base) return { ids: [], notes: [`Question ${String(input.topicOf).slice(0, 20)} is not in the bank.`] };
  const byId = new Map(meta.map((question) => [question.id, question]));
  const ownUnitRank = 3;
  /** @param {Unit} unit */
  const tierOf = (unit) => {
    if (unit.ids.includes(base.id)) return ownUnitRank;
    let tier = Infinity;
    for (const id of unit.ids) {
      const question = /** @type {QuestionMeta} */ (byId.get(id));
      if (question.topic === base.topic) tier = Math.min(tier, 0);
      else if (question.section === base.section && question.content_area === base.content_area) tier = Math.min(tier, 1);
      else if (question.content_area === base.content_area) tier = Math.min(tier, 2);
    }
    return tier;
  };
  const isRecent = recencyRank(history);
  const candidates = units.filter((unit) => Number.isFinite(tierOf(unit)));
  const ordered = preferenceOrder(candidates, (unit) => tierOf(unit) * 2 + isRecent(unit), rng);
  const chosen = takeFitting(ordered, Math.min(input.count ?? PRACTICE_TOPIC_SIZE, CUSTOM_MAX));

  /** @type {string[]} */
  const notes = [];
  const widest = chosen.reduce((max, unit) => Math.max(max, tierOf(unit)), 0);
  if (widest === 1) notes.push(`Not enough questions on ${base.topic}; added questions from ${base.section}.`);
  if (widest >= 2) notes.push(`Not enough questions on ${base.topic} or ${base.section}; added questions from ${base.content_area}.`);
  return { ids: orderUnits(chosen, rng), notes };
}

/**
 * @param {readonly QuestionMeta[]} meta
 * @param {Rng} rng
 * @returns {AssembleResult}
 */
function assembleDemo(meta, rng) {
  const eligible = meta.filter((question) => question.demo === true && question.group_id === null);
  const ids = rng.sample(eligible, DEMO_SIZE).map((question) => question.id);
  const notes = ids.length < DEMO_SIZE ? [`Only ${ids.length} demo questions are available.`] : [];
  return { ids, notes };
}
