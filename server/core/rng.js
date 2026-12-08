/**
 * Seeded pseudo-random numbers for test assembly and option order.
 *
 * Generator: sfc32 (Chris Doty-Humphrey's Small Fast Counting generator,
 * public domain, from PractRand), with its 128-bit state expanded from one
 * 32-bit seed by splitmix32. The same seed always gives the same sequence.
 */

/**
 * @typedef {object} Rng
 * @property {() => number} next                          Float in [0, 1).
 * @property {(n: number) => number} int                  Integer in [0, n), unbiased.
 * @property {<T>(items: readonly T[]) => T[]} shuffle    New array in random order (Fisher-Yates).
 * @property {<T>(items: readonly T[], k: number) => T[]} sample  k distinct items in random order.
 */

const UINT32_RANGE = 2 ** 32;

/**
 * Expands a 32-bit seed into a stream of well-mixed 32-bit words.
 * @param {number} seed
 * @returns {() => number}
 */
function createSplitmix32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

/**
 * Creates a deterministic generator from a seed.
 * @param {number} seed  Any finite number; only its low 32 bits are used.
 * @returns {Rng}
 */
export function createRng(seed) {
  if (!Number.isFinite(seed)) throw new TypeError('seed must be a finite number');
  const mix = createSplitmix32(seed);
  let a = mix();
  let b = mix();
  let c = mix();
  let d = mix();

  /** @returns {number} unsigned 32-bit integer */
  function nextUint32() {
    const t = (((a + b) >>> 0) + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = ((c << 21) | (c >>> 11)) >>> 0;
    c = (c + t) >>> 0;
    return t;
  }

  for (let i = 0; i < 12; i += 1) nextUint32();

  /** @returns {number} */
  function next() {
    return nextUint32() / UINT32_RANGE;
  }

  /**
   * @param {number} n
   * @returns {number}
   */
  function int(n) {
    if (!Number.isInteger(n) || n < 1 || n > UINT32_RANGE) throw new RangeError('n must be an integer from 1 to 2^32');
    const limit = UINT32_RANGE - (UINT32_RANGE % n);
    let value = nextUint32();
    while (value >= limit) value = nextUint32();
    return value % n;
  }

  /**
   * @template T
   * @param {readonly T[]} items
   * @returns {T[]}
   */
  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = int(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  /**
   * @template T
   * @param {readonly T[]} items
   * @param {number} k  Clamped to items.length.
   * @returns {T[]}
   */
  function sample(items, k) {
    if (!Number.isInteger(k) || k < 0) throw new RangeError('k must be a non-negative integer');
    const result = [...items];
    const take = Math.min(k, result.length);
    for (let i = 0; i < take; i += 1) {
      const j = i + int(result.length - i);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result.slice(0, take);
  }

  return { next, int, shuffle, sample };
}

/**
 * Builds a 32-bit seed from entropy bytes the caller supplies
 * (for example crypto.getRandomValues(new Uint8Array(4))).
 * @param {Uint8Array} entropyBytes  At least 4 bytes.
 * @returns {number} unsigned 32-bit seed
 */
export function newSeed(entropyBytes) {
  if (!(entropyBytes instanceof Uint8Array) || entropyBytes.length < 4) throw new TypeError('newSeed needs at least 4 entropy bytes');
  let seed = 0;
  for (let i = 0; i < entropyBytes.length; i += 1) {
    const shift = (i % 4) * 8;
    seed = (seed ^ (entropyBytes[i] << shift)) >>> 0;
  }
  return seed;
}
