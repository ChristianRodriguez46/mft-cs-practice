import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_AREAS, FULL_EXAM_TARGETS, FULL_EXAM_SIZE, INDICATORS, PACE_MS_PER_QUESTION,
  validateStartAttempt, validateSaveItem, parsePos, isAttemptId, QUESTION_ID,
} from '../../server/contracts.js';

test('full exam targets cover all 7 areas and add up to 66', () => {
  assert.deepEqual(Object.keys(FULL_EXAM_TARGETS).sort(), [...CONTENT_AREAS].sort());
  assert.equal(Object.values(FULL_EXAM_TARGETS).reduce((a, b) => a + b, 0), FULL_EXAM_SIZE);
});

test('every indicator area is a real content area', () => {
  for (const areas of Object.values(INDICATORS)) for (const a of areas) assert.ok(CONTENT_AREAS.includes(a));
});

test('pace is about 1:49 per question', () => {
  assert.equal(Math.round(PACE_MS_PER_QUESTION / 1000), 109);
});

test('start-attempt validator accepts good bodies', () => {
  assert.equal(validateStartAttempt({ kind: 'full' }).ok, true);
  assert.equal(validateStartAttempt({ kind: 'custom', count: 20, areas: ['Systems'], hintRound: 3 }).ok, true);
  assert.equal(validateStartAttempt({ kind: 'topic', topicOf: 'S2-Q38' }).ok, true);
  assert.equal(validateStartAttempt({ kind: 'review', reviewOf: 'missed', count: 10 }).ok, true);
});

test('start-attempt validator rejects bad bodies', () => {
  const bad = [
    null, [], 'full', { kind: 'nope' }, { kind: 'full', count: 10 }, { kind: 'custom', count: 20 },
    { kind: 'custom', count: 4, areas: ['Systems'] }, { kind: 'custom', count: 20, areas: ['Systems', 'Systems'] },
    { kind: 'custom', count: 20, areas: ["Systems'; DROP TABLE attempts;--"] }, { kind: 'full', extra: 1 },
    { kind: 'topic', topicOf: '../etc/passwd' }, { kind: 'full', hintRound: 1 },
  ];
  for (const body of bad) assert.equal(validateStartAttempt(body).ok, false, JSON.stringify(body));
});

test('save-item validator', () => {
  assert.equal(validateSaveItem({ letter: 'C', flagged: false, guessed: true, timeMs: 1000 }).ok, true);
  assert.equal(validateSaveItem({ letter: null, flagged: true, guessed: false, timeMs: 0 }).ok, true);
  for (const body of [{ letter: 'F', flagged: false, guessed: false, timeMs: 0 }, { letter: 'a', flagged: false, guessed: false, timeMs: 0 },
    { letter: 'A', flagged: 'yes', guessed: false, timeMs: 0 }, { letter: 'A', flagged: false, guessed: false, timeMs: -1 },
    { letter: 'A', flagged: false, guessed: false, timeMs: 1.5 }, { letter: 'A', flagged: false, guessed: false }]) {
    assert.equal(validateSaveItem(body).ok, false, JSON.stringify(body));
  }
});

test('route parameter parsers', () => {
  assert.equal(parsePos('0'), 0);
  assert.equal(parsePos('65'), 65);
  for (const raw of ['66', '-1', '1.5', '01a', '', undefined, '999']) assert.equal(parsePos(raw), null);
  assert.equal(isAttemptId('3b241101-e2bb-4255-8caf-4136c566a962'), true);
  assert.equal(isAttemptId("1' OR '1'='1"), false);
  for (const id of ['S2-Q38', 'D1-Q03', 'SYS-Q101']) assert.match(id, QUESTION_ID);
});
