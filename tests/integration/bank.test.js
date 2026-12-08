import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildBank, BankValidationError } from '../../scripts/bank-build.js';
import { openBank, openReadOnlyDatabase } from '../../server/db/bank.js';
import { CONTENT_AREAS } from '../../server/contracts.js';

const seedPath = new URL('../../data/seed/question-bank.json', import.meta.url);
const figuresPath = new URL('../../data/seed/figures.json', import.meta.url);
const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
const figures = JSON.parse(readFileSync(figuresPath, 'utf8'));

let workDir = '';
let bankPath = '';
/** @type {import('../../server/db/bank.js').BankRepository} */
let bank;

before(() => {
  workDir = mkdtempSync(join(tmpdir(), 'mft-bank-'));
  bankPath = join(workDir, 'bank.sqlite');
  const result = buildBank({ outPath: bankPath, now: new Date('2026-01-02T03:04:05Z') });
  assert.equal(result.count, 127);
  bank = openBank(bankPath);
});

after(() => {
  bank?.close();
  rmSync(workDir, { recursive: true, force: true });
});

test('the build leaves only the finished database, with its meta rows', () => {
  assert.deepEqual(readdirSync(workDir), ['bank.sqlite']);
  const db = new DatabaseSync(bankPath, { readOnly: true });
  const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((row) => [row.key, row.value]));
  db.close();
  assert.equal(meta.schema_version, '2');
  assert.equal(meta.count, '127');
  assert.equal(meta.built_at, '2026-01-02T03:04:05.000Z');
  assert.match(String(meta.source_sha256), /^[0-9a-f]{64}$/);
});

test('count and listMeta describe every question in file order', () => {
  assert.equal(bank.count(), 127);
  const meta = bank.listMeta();
  assert.deepEqual(meta.map((m) => m.id), seed.questions.map((/** @type {any} */ q) => q.id));
  const s2q16 = meta.find((m) => m.id === 'S2-Q16');
  assert.deepEqual(s2q16, { id: 'S2-Q16', content_area: 'Programming', section: s2q16?.section, topic: s2q16?.topic, group_id: 'S2-G15', group_pos: 1, demo: false });
  assert.equal(meta.find((m) => m.id === 'S1-Q01')?.group_pos, 0);
  for (const area of CONTENT_AREAS) assert.ok(meta.some((m) => m.demo && m.content_area === area), area);
});

test('all 127 questions round-trip equal to the seed', () => {
  const ids = seed.questions.map((/** @type {any} */ q) => q.id);
  assert.deepEqual(bank.getQuestions(ids), seed.questions);
});

test('getQuestions returns the requested order and skips unknown ids', () => {
  const got = bank.getQuestions(['S2-Q60', 'S1-Q01', 'ZZ-Q999', 'S2-Q16']);
  assert.deepEqual(got.map((q) => q.id), ['S2-Q60', 'S1-Q01', 'S2-Q16']);
  assert.equal(got[2].group?.intro, '');
  assert.deepEqual(bank.getQuestions([]), []);
});

test('getQuestions with injection-looking ids returns nothing and changes nothing', () => {
  const attacks = [
    "S1-Q01' OR '1'='1",
    "S1-Q01'); DROP TABLE questions; --",
    '") OR 1=1 --',
    '%',
    'S1-Q01" , "S1-Q02',
  ];
  assert.deepEqual(bank.getQuestions(attacks), []);
  assert.equal(bank.count(), 127);
  assert.throws(() => bank.getQuestions(/** @type {any} */ ("S1-Q01' OR 1=1")), TypeError);
});

test('figures come back as PNG bytes', () => {
  for (const [key, dataUri] of Object.entries(figures)) {
    const figure = bank.getFigure(key);
    assert.ok(figure, key);
    assert.equal(figure.mime, 'image/png');
    assert.ok(figure.data instanceof Uint8Array);
    assert.deepEqual([...figure.data.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.deepEqual(Buffer.from(figure.data), Buffer.from(dataUri.split(',')[1], 'base64'));
  }
  assert.equal(bank.getFigure('figures/none-1.png'), null);
  assert.equal(bank.getFigure("figures/set1-q41-1.png' OR '1'='1"), null);
  assert.equal(bank.getFigure('../data/seed/figures.json'), null);
});

test('the read-only handle refuses INSERT, UPDATE and DELETE', () => {
  const db = openReadOnlyDatabase(bankPath);
  try {
    assert.throws(() => db.prepare("INSERT INTO meta (key, value) VALUES ('x', 'y')").run(), /readonly/i);
    assert.throws(() => db.prepare("UPDATE questions SET stem = 'changed'").run(), /readonly/i);
    assert.throws(() => db.prepare('DELETE FROM options').run(), /readonly/i);
    assert.throws(() => db.exec('DROP TABLE questions'), /readonly/i);
  } finally {
    db.close();
  }
  assert.equal(bank.count(), 127);
});

test('openBank refuses a database with another schema version', () => {
  const oldPath = join(workDir, 'old.sqlite');
  const db = new DatabaseSync(oldPath);
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('schema_version', '1');");
  db.close();
  assert.throws(() => openBank(oldPath), /schema version 1; expected 2/);
  rmSync(oldPath);
});

test('openBank fails clearly when the file is missing', () => {
  assert.throws(() => openBank(join(workDir, 'missing.sqlite')), /Question bank not found .*bank:build/);
});

test('a seed that fails validation builds nothing', () => {
  const badSeed = structuredClone(seed);
  badSeed.questions[0].trap = 'The answer is (C).';
  const badSeedPath = join(workDir, 'bad-seed.json');
  writeFileSync(badSeedPath, JSON.stringify(badSeed));
  const outPath = join(workDir, 'bad.sqlite');
  assert.throws(() => buildBank({ bankPath: badSeedPath, outPath }), (error) => {
    assert.ok(error instanceof BankValidationError);
    assert.ok(error.errors.some((message) => /cites an option by letter/.test(message)));
    return true;
  });
  assert.equal(existsSync(outPath), false);
  rmSync(badSeedPath);
  assert.deepEqual(readdirSync(workDir), ['bank.sqlite']);
});
