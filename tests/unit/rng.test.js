import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, newSeed } from '../../server/core/rng.js';

test('the same seed gives the same sequence; different seeds differ', () => {
  const a = createRng(42);
  const b = createRng(42);
  const c = createRng(43);
  const seqA = Array.from({ length: 20 }, () => a.next());
  const seqB = Array.from({ length: 20 }, () => b.next());
  const seqC = Array.from({ length: 20 }, () => c.next());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test('next stays in [0, 1) and int stays in [0, n)', () => {
  const rng = createRng(7);
  for (let i = 0; i < 10_000; i += 1) {
    const x = rng.next();
    assert.ok(x >= 0 && x < 1);
    const k = rng.int(6);
    assert.ok(Number.isInteger(k) && k >= 0 && k < 6);
  }
  assert.equal(rng.int(1), 0);
});

test('int rejects bad bounds and createRng rejects a non-finite seed', () => {
  const rng = createRng(1);
  assert.throws(() => rng.int(0), RangeError);
  assert.throws(() => rng.int(2.5), RangeError);
  assert.throws(() => createRng(Number.NaN), TypeError);
});

test('int is roughly uniform', () => {
  const rng = createRng(99);
  const counts = [0, 0, 0, 0, 0];
  const draws = 50_000;
  for (let i = 0; i < draws; i += 1) counts[rng.int(5)] += 1;
  for (const n of counts) assert.ok(Math.abs(n / draws - 0.2) < 0.01, `bucket share ${n / draws}`);
});

test('shuffle returns a new permutation and leaves the input alone', () => {
  const rng = createRng(3);
  const input = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
  const out = rng.shuffle(input);
  assert.notEqual(out, input);
  assert.deepEqual([...out].sort((x, y) => x - y), [...input]);
  assert.deepEqual(rng.shuffle([]), []);
});

test('sample returns k distinct items and clamps k to the length', () => {
  const rng = createRng(5);
  const items = ['a', 'b', 'c', 'd', 'e'];
  const picked = rng.sample(items, 3);
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked).size, 3);
  assert.ok(picked.every((x) => items.includes(x)));
  assert.equal(rng.sample(items, 9).length, 5);
  assert.deepEqual(rng.sample(items, 0), []);
  assert.throws(() => rng.sample(items, -1), RangeError);
});

test('newSeed folds entropy bytes into an unsigned 32-bit seed', () => {
  const seed = newSeed(new Uint8Array([1, 2, 3, 4]));
  assert.equal(seed, 0x04030201);
  assert.ok(Number.isInteger(newSeed(new Uint8Array([255, 255, 255, 255, 9, 9]))));
  assert.ok(newSeed(new Uint8Array([255, 255, 255, 255])) >= 0);
  assert.throws(() => newSeed(new Uint8Array([1, 2])), TypeError);
});
