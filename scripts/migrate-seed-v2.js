/**
 * Migrates data/seed/question-bank.json from schema v1 (options as strings,
 * `answer` as a letter) to schema v2 (option pools with stable ids, option
 * reference tokens such as {{o3}}, `order`, `show` and `demo`).
 *
 * Usage: node scripts/migrate-seed-v2.js [--bank path] [--log path]
 *
 * Idempotent: a bank that is already v2 is only re-normalized (stable key
 * order, 2-space JSON), which leaves a migrated file byte-for-byte unchanged.
 * Every text replacement is written to the migration log for review.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPTION_LETTERS } from '../server/contracts.js';
import { PLAIN_LETTER_CITATION, PLAIN_NUMBER } from './bank-validate.js';

const DEFAULT_BANK_PATH = fileURLToPath(new URL('../data/seed/question-bank.json', import.meta.url));
const DEFAULT_LOG_PATH = fileURLToPath(new URL('../.studio/reports/S1-migration-log.md', import.meta.url));

/** A letter citation written as "(C)" at a word boundary. */
const LETTER_CITATION = /(^|[\s"'“(])\(([A-E])\)(?=[\s.,;:!?)”"']|$)/g;
const OPTION_REFERENCE_WORDS = /\b(?:all|none) of the above\b|^(?:both|neither)\b/i;
const STATEMENT_NUMERALS = /(?:^|[\s,(])(?:I|II|III|IV|V)(?=$|[\s,)])/;
const OPTION_LETTER_MENTION = /\b(?:[Oo]ptions?|[Cc]hoices?)\s+[A-E]\b|\([A-E]\)/;

/**
 * Hand-written replacements for citations the rules cannot rewrite safely
 * (letters without parentheses, citations inside a sentence, partial quotes),
 * plus clean-up of text that leaked in from the source PDF. Each entry checks
 * that the v1 text still contains `from` before replacing the whole field.
 * A `to` of null removes that explanation step.
 * @type {Record<string, Record<string, { from: string, to: string | null }>>}
 */
export const OVERRIDES = {
  'S1-Q60': {
    trap: { from: '(A) 5 0 7 5 0 0 treats the rows', to: '{{o1}} treats the rows of `grid` as independent lists, as if each assignment changed only its own row.' },
    'explanation.4': { from: 'Read the question first', to: null },
    'explanation.5': { from: 'Make a trace table', to: null },
    'explanation.6': { from: 'Check the boundaries', to: null },
    'explanation.7': { from: 'Match the language', to: null },
    'explanation.8': { from: 'Use the choices', to: null },
  },
  'S2-Q07': {
    topic: { from: 'Euler path in a graph', to: 'Euler path in a graph' },
  },
  'S2-Q09': {
    topic: { from: 'Properties of trees', to: 'Properties of trees' },
    trap: { from: 'so D is true.', to: '{{o4}} is tempting because a tree can look as if it has only one end, but the two ends of any longest path have degree 1, so it is true.' },
    'explanation.1': { from: 'All of (A) to (D) hold.', to: 'Edges: 2 = n − 1. No cycles. One path between each pair. Two vertices (a and c) have degree 1. So {{o1}}, {{o2}}, {{o3}} and {{o4}} all hold.' },
    'explanation.2': { from: 'so (E) fails. The answer is (E).', to: 'Deleting b leaves a and c with no connection, so {{o5}} fails. That is the answer.' },
  },
  'S2-Q22': {
    topic: { from: 'Static versus dynamic typing', to: 'Static versus dynamic typing' },
    'explanation.0': { from: 'Option C is true.', to: 'Python checks operand types when an operation runs, so `3 + "a"` raises TypeError at that moment. {{o3}} is true.' },
    'explanation.1': { from: 'not at run time (A).', to: 'Static type errors appear at compile time, not at run time, so {{o1}} is false.' },
    'explanation.2': { from: 'any type (B).', to: 'Python lets a name be rebound to a value of any type, so {{o2}} is false. Java converts int to double implicitly yet checks types at compile time, so {{o4}} is false.' },
    'explanation.3': { from: 'infer types (E).', to: 'Languages such as Haskell, or C++ with `auto`, are static and infer types, so {{o5}} is false.' },
  },
  'S2-Q24': {
    trap: { from: '(D) the anonymous Scalable', to: '{{o4}} looks like instantiating an interface, but the anonymous class body supplies scale, so it compiles.' },
    'explanation.0': { from: 'Options A, B and E are fine.', to: 'Look at each `new`: Circle is a concrete class, since it implements area and scale. {{o1}}, {{o2}} and {{o5}} are fine.' },
    'explanation.1': { from: 'Option D creates', to: '{{o4}} creates an anonymous class that supplies the body of scale, which is legal for an interface.' },
    'explanation.2': { from: 'Answer: C.', to: 'Shape is abstract (area has no body), so `new Shape()` cannot be compiled. The answer is {{o3}}.' },
  },
  'S2-Q26': {
    trap: { from: '(E) O(2^n) because the curve bends steeply', to: '{{o5}} is tempting because the curve bends steeply, but exponential growth would not give the same factor for every doubling of n.' },
  },
  'S2-Q31': {
    'explanation.1': { from: 'B puts S before R', to: '{{o2}} puts S before R (breaks R to S). {{o3}} puts Q before P. {{o4}} puts S before Q. {{o5}} puts U before T.' },
    'explanation.2': { from: 'A, P R Q T S U, satisfies', to: '{{o1}} satisfies all seven arrows, so it is the valid order.' },
  },
  'S2-Q32': {
    topic: { from: 'Language of a three-state DFA', to: 'Language of a three-state DFA' },
    trap: { from: "(B) exactly three a's:", to: '{{o2}} stops at the first return to q0 after three a\'s, but the DFA also returns to q0 after six, nine and so on.' },
  },
  'S2-Q33': {
    'explanation.2': { from: 'The blank in C gives 3', to: 'Test n = 8: this gives 2 (4 + 4). The blank in {{o3}} gives 3, because coin 5 adds 1 to a best value that already counted its coins. The answer is {{o5}}.' },
  },
  'S2-Q36': {
    topic: { from: 'Two Generals problem facts', to: 'Two Generals problem facts' },
    'explanation.0': { from: 'so D is true.', to: 'Take any finite protocol and lose its last message: its sender cannot tell whether it arrived, so {{o4}} is true.' },
    'explanation.1': { from: 'So no finite protocol works (B)', to: 'If that last message were needed, the protocol would fail when it is lost; if it is not needed, drop it and repeat the argument. So no finite protocol works, which makes {{o2}} true, and the generals can never reach common knowledge of the plan, which makes {{o5}} true.' },
    'explanation.2': { from: 'The false statement is C.', to: 'A fixed number of acknowledgments therefore cannot guarantee agreement. The false statement is {{o3}}.' },
  },
  'S2-Q45': {
    topic: { from: 'Deadlock prevention strategies', to: 'Deadlock prevention strategies' },
    trap: { from: '(E) allowing preemption looks risky', to: '{{o5}} looks risky but is a real prevention method: it breaks the no-preemption condition.' },
    'explanation.2': { from: 'The answer is C.', to: 'Raising the priority of holders changes scheduling order but removes none of the four conditions. The answer is {{o3}}.' },
  },
  'S2-Q49': {
    'explanation.2': { from: 'answer B.', to: 'This is the Decorator pattern: {{o2}}.' },
  },
  'S2-Q51': {
    trap: { from: '(A) t1 and t2 run every statement', to: '{{o1}} covers every statement (use1, use2, use3) but never makes `y > x` false.' },
    'explanation.2': { from: 'Answer: E.', to: 'Only t1, t3 and t4 together cover all six outcomes, so the answer is {{o5}}.' },
  },
  'S2-Q52': {
    topic: { from: 'Functional versus non-functional requirements', to: 'Functional versus non-functional requirements' },
    trap: { from: '(B) the 2-second search limit', to: '{{o2}} mentions a feature (search) but constrains its speed, so it is still non-functional.' },
    'explanation.1': { from: 'Options B to E are', to: '{{o2}}, {{o3}}, {{o4}} and {{o5}} are performance, availability, portability and usability requirements.' },
    'explanation.2': { from: 'functional: answer A.', to: 'Cancelling an order is a behavior a user performs, so it is functional: {{o1}}.' },
  },
  'S2-Q55': {
    trap: { from: "(E) 'violates second normal form'", to: '{{o5}} may look like the odd one out, but the partial dependency emp_id → emp_name does violate 2NF.' },
    'explanation.1': { from: 'update anomalies (A)', to: 'That repetition causes update anomalies, so {{o1}} is true, and deletion anomalies, so {{o4}} is true. Since project_id is part of the key, a new employee has no row until assigned, so {{o2}} is true.' },
    'explanation.2': { from: 'second normal form fails (E).', to: 'emp_name depends on part of the key, a partial dependency, so second normal form fails and {{o5}} is true.' },
    'explanation.3': { from: 'C is not a consequence.', to: 'First normal form only needs single-valued, atomic columns, and all of these are. {{o3}} is not a consequence.' },
  },
  'S2-Q56': {
    trap: { from: '(A) Dirty read: T1 does see a changed value', to: '{{o1}} is tempting because T1 does see a changed value, but T2 had committed first, so the data was not dirty.' },
  },
  'S2-Q58': {
    topic: { from: 'Digital signature keys', to: 'Digital signature keys' },
  },
  'S2-Q60': {
    trap: { from: '(E) I, II and III believes MIT bars commercial use', to: '{{o5}} believes MIT bars commercial use; it explicitly permits selling.' },
  },
  'D2-Q01': {
    trap: { from: '(C) the star has a degree-4 center', to: '{{o3}} has a degree-4 center, so it agrees with the statement instead of breaking it.' },
  },
};

/**
 * Hand-picked demo questions: ungrouped, every area, mixed formats. Shares
 * follow the real exam blueprint rather than the seed's Programming-heavy mix.
 */
export const DEMO_IDS = Object.freeze([
  // Discrete Structures (3)
  'S2-Q02', 'S2-Q09', 'S2-Q10',
  // Programming (6)
  'S1-Q01', 'S1-Q09', 'S1-Q22', 'S1-Q41', 'S1-Q46', 'S2-Q20',
  // Algorithms and Complexity (4)
  'S2-Q25', 'S2-Q26', 'S2-Q27', 'S2-Q34',
  // Systems (4)
  'S2-Q37', 'S2-Q42', 'S2-Q47', 'D1-Q01',
  // Software Engineering, Information Management, Other Topics (1 each)
  'S2-Q50', 'S2-Q56', 'S2-Q58',
]);

/**
 * @typedef {object} V1Question
 * @property {string} id
 * @property {string[]} options
 * @property {string} answer
 * @property {string} format
 * @property {string} stem
 * @property {string} hint
 * @property {string} key_idea
 * @property {string} trap
 * @property {string[]} explanation
 */

/**
 * @typedef {object} MigrationLog
 * @property {{ id: string, field: string, before: string, after: string, kind: 'rule' | 'override' }[]} replacements
 * @property {Record<string, string[]>} orderIds
 * @property {{ id: string, option: string, text: string }[]} whyWrong
 */

/**
 * Decides how a question's options are arranged in an attempt.
 * @param {string} format
 * @param {string[]} optionTexts
 * @returns {'fixed' | 'ascending' | 'shuffle'}
 */
export function chooseOrder(format, optionTexts) {
  if (format === 'roman') return 'fixed';
  const refersToOthers = optionTexts.some(
    (text) => OPTION_REFERENCE_WORDS.test(text.trim()) || STATEMENT_NUMERALS.test(text) || OPTION_LETTER_MENTION.test(text),
  );
  if (refersToOthers) return 'fixed';
  if (optionTexts.every((text) => PLAIN_NUMBER.test(text.trim()))) return 'ascending';
  return 'shuffle';
}

/**
 * Escapes a string for literal use inside a regular expression.
 * @param {string} text
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Replaces "(C)" citations with {{o3}} tokens. When the citation is followed
 * by that option's exact text (optionally in backticks or quotes), the text is
 * absorbed into the token so the rendered "(C) text" does not repeat it.
 * @param {string} text
 * @param {string[]} optionTexts
 * @param {string} questionId
 * @returns {string}
 */
export function tokenizeLetterCitations(text, optionTexts, questionId) {
  const tokenized = text.replace(LETTER_CITATION, (_whole, lead, letter) => {
    const index = OPTION_LETTERS.indexOf(letter);
    if (index >= optionTexts.length) {
      throw new Error(`${questionId}: citation (${letter}) has no matching option`);
    }
    return `${lead}{{o${index + 1}}}`;
  });
  return tokenized === text ? text : absorbOptionTexts(tokenized, optionTexts);
}

/**
 * For each token in the text, drops the option text that directly follows it.
 * @param {string} text
 * @param {string[]} optionTexts
 */
function absorbOptionTexts(text, optionTexts) {
  let result = text;
  for (let index = 0; index < optionTexts.length; index += 1) {
    const token = `{{o${index + 1}}}`;
    const optionText = escapeRegExp(optionTexts[index].trim());
    const pattern = new RegExp(`${escapeRegExp(token)} (?:\`${optionText}\`|"${optionText}"|'${optionText}'|“${optionText}”|${optionText})(?=$|[\\s.,;:!?)])`, 'g');
    result = result.replace(pattern, token);
  }
  return result;
}

/**
 * Builds why_wrong notes from the trap: every trap segment that starts with a
 * token for a wrong option explains that option.
 * @param {string} trap
 * @param {number} correctIndex
 * @returns {Map<number, string>}
 */
export function whyWrongFromTrap(trap, correctIndex) {
  /** @type {Map<number, string>} */
  const notes = new Map();
  for (const segment of trap.split(/;\s+(?=\{\{o\d+\}\})/)) {
    const match = /^\{\{o(\d+)\}\}\s+(\S[\s\S]*)$/.exec(segment.trim());
    if (!match) continue;
    const index = Number(match[1]) - 1;
    if (index === correctIndex || notes.has(index)) continue;
    let note = `This choice ${match[2].trim()}`;
    if (!/[.!?]$/.test(note)) note += '.';
    notes.set(index, note);
  }
  return notes;
}

/**
 * Applies the overrides for one question and returns the changed fields.
 * @param {Record<string, any>} question   Mutable working copy.
 * @param {MigrationLog} log
 */
function applyOverrides(question, log) {
  const overrides = OVERRIDES[question.id];
  if (!overrides) return;
  /** @type {number[]} */
  const dropSteps = [];
  for (const [field, { from, to }] of Object.entries(overrides)) {
    const [name, stepText] = field.split('.');
    const current = stepText === undefined ? question.v1[name] : question.v1[name][Number(stepText)];
    if (typeof current !== 'string' || !current.includes(from)) {
      throw new Error(`${question.id}: override for ${field} no longer matches the v1 text`);
    }
    if (stepText === undefined) {
      question[name] = to;
    } else if (to === null) {
      dropSteps.push(Number(stepText));
    } else {
      question[name][Number(stepText)] = to;
    }
    log.replacements.push({ id: question.id, field, before: current, after: to ?? '(step removed)', kind: 'override' });
  }
  if (dropSteps.length) {
    question.explanation = question.explanation.filter((/** @type {string} */ _step, /** @type {number} */ index) => !dropSteps.includes(index));
  }
}

/**
 * Converts one v1 question to v2.
 * @param {Record<string, any>} v1
 * @param {MigrationLog} log
 */
export function migrateQuestion(v1, log) {
  const optionTexts = /** @type {string[]} */ (v1.options);
  const correctIndex = OPTION_LETTERS.indexOf(v1.answer);
  if (correctIndex < 0 || correctIndex >= optionTexts.length) throw new Error(`${v1.id}: answer ${v1.answer} has no option`);

  /** @type {Record<string, any>} */
  const working = { id: v1.id, v1, topic: v1.topic, stem: v1.stem, hint: v1.hint, key_idea: v1.key_idea, trap: v1.trap, explanation: [...v1.explanation] };
  const overrides = OVERRIDES[v1.id] ?? {};

  /**
   * @param {string} field
   * @param {string} before
   */
  const tokenize = (field, before) => {
    if (field in overrides) return before;
    const after = tokenizeLetterCitations(before, optionTexts, v1.id);
    if (after !== before) log.replacements.push({ id: v1.id, field, before, after, kind: 'rule' });
    return after;
  };
  for (const field of ['stem', 'hint', 'key_idea', 'trap']) working[field] = tokenize(field, working[field]);
  working.explanation = working.explanation.map((/** @type {string} */ step, /** @type {number} */ index) => tokenize(`explanation.${index}`, step));
  applyOverrides(working, log);

  const notes = whyWrongFromTrap(working.trap, correctIndex);
  const options = optionTexts.map((text, index) => {
    /** @type {Record<string, any>} */
    const option = { id: `o${index + 1}`, text, correct: index === correctIndex };
    const note = notes.get(index);
    if (note) {
      option.why_wrong = note;
      log.whyWrong.push({ id: v1.id, option: option.id, text: note });
    }
    return option;
  });

  const order = chooseOrder(v1.format, optionTexts);
  log.orderIds[order].push(v1.id);

  return normalizeQuestion({
    ...v1,
    topic: working.topic.trim(),
    stem: working.stem,
    hint: working.hint,
    key_idea: working.key_idea,
    trap: working.trap,
    explanation: working.explanation,
    options,
    show: optionTexts.length,
    order,
    demo: DEMO_IDS.includes(v1.id),
  });
}

/**
 * Returns a copy with keys in the schema v2 order, so the file diffs cleanly.
 * @param {Record<string, any>} q
 */
export function normalizeQuestion(q) {
  /** @type {Record<string, any>} */
  const out = {
    id: q.id,
    source: q.source,
    content_area: q.content_area,
    section: q.section,
    topic: q.topic,
    format: q.format,
    stem: q.stem,
    code: q.code,
    code_lang: q.code_lang,
    code_line_numbers: q.code_line_numbers,
    tables: q.tables.map((/** @type {Record<string, any>} */ t) => (t.caption === undefined ? { rows: t.rows } : { rows: t.rows, caption: t.caption })),
    figures: q.figures.map((/** @type {Record<string, any>} */ f) => ({ file: f.file, caption: f.caption })),
    statements: q.statements,
    options: q.options.map((/** @type {Record<string, any>} */ o) => {
      /** @type {Record<string, any>} */
      const option = { id: o.id, text: o.text, correct: o.correct };
      if (o.why_wrong !== undefined) option.why_wrong = o.why_wrong;
      return option;
    }),
    show: q.show,
    order: q.order,
    hint: q.hint,
    explanation: q.explanation,
    key_idea: q.key_idea,
    trap: q.trap,
  };
  if (q.basis !== undefined) out.basis = q.basis;
  out.group = q.group ? { id: q.group.id, intro: q.group.intro, first_id: q.group.first_id, last_id: q.group.last_id } : null;
  out.demo = q.demo;
  return out;
}

/**
 * Migrates a whole bank object. Returns the v2 bank and the log.
 * @param {{ schema_version: number, count: number, questions: Record<string, any>[] }} bank
 */
export function migrateBank(bank) {
  /** @type {MigrationLog} */
  const log = { replacements: [], orderIds: { fixed: [], ascending: [], shuffle: [] }, whyWrong: [] };
  if (bank.schema_version === 2) {
    return { bank: { schema_version: 2, count: bank.questions.length, questions: bank.questions.map(normalizeQuestion) }, log, alreadyV2: true };
  }
  if (bank.schema_version !== 1) throw new Error(`unsupported schema_version ${bank.schema_version}`);
  const unknownOverride = Object.keys(OVERRIDES).find((id) => !bank.questions.some((q) => q.id === id));
  if (unknownOverride) throw new Error(`override for unknown question ${unknownOverride}`);
  const questions = bank.questions.map((q) => migrateQuestion(q, log));
  return { bank: { schema_version: 2, count: questions.length, questions }, log, alreadyV2: false };
}

/**
 * Renders the review log as Markdown.
 * @param {MigrationLog} log
 */
export function renderLog(log) {
  const lines = ['# S1 migration log: seed v1 to v2', ''];
  const overrideIds = Object.keys(OVERRIDES);
  lines.push(`Replacements: ${log.replacements.length} (${log.replacements.filter((r) => r.kind === 'rule').length} by rule, ${log.replacements.filter((r) => r.kind === 'override').length} by override).`, '');
  lines.push(`Overridden questions (${overrideIds.length}): ${overrideIds.join(', ')}`, '');
  for (const kind of /** @type {const} */ (['fixed', 'ascending', 'shuffle'])) {
    const ids = log.orderIds[kind];
    lines.push(`Order ${kind}: ${ids.length}${kind === 'shuffle' ? '' : ` (${ids.join(', ')})`}`);
  }
  lines.push('', '## Replacements', '');
  for (const r of log.replacements) {
    lines.push(`### ${r.id} · ${r.field} · ${r.kind}`, '', `- before: ${r.before}`, `- after: ${r.after}`, '');
  }
  lines.push('## why_wrong notes taken from traps', '');
  for (const w of log.whyWrong) lines.push(`- ${w.id} ${w.option}: ${w.text}`);
  lines.push('');
  return lines.join('\n');
}

/**
 * Command-line entry point.
 * @param {string[]} argv
 */
function main(argv) {
  const bankPath = argv.includes('--bank') ? argv[argv.indexOf('--bank') + 1] : DEFAULT_BANK_PATH;
  const logPath = argv.includes('--log') ? argv[argv.indexOf('--log') + 1] : DEFAULT_LOG_PATH;
  const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
  const { bank: migrated, log, alreadyV2 } = migrateBank(bank);
  for (const q of migrated.questions) {
    for (const text of [q.stem, q.hint, q.key_idea, q.trap, ...q.explanation]) {
      if (PLAIN_LETTER_CITATION.test(text)) throw new Error(`${q.id}: plain letter citation left: ${text}`);
    }
  }
  writeFileSync(bankPath, `${JSON.stringify(migrated, null, 2)}\n`);
  if (alreadyV2) {
    console.log(`Already schema v2: re-normalized ${migrated.count} questions, log left unchanged.`);
    return;
  }
  mkdirSync(dirname(logPath), { recursive: true });
  writeFileSync(logPath, renderLog(log));
  console.log(`Migrated ${migrated.count} questions to schema v2. ${log.replacements.length} replacements logged to ${logPath}.`);
  console.log(`Order: fixed ${log.orderIds.fixed.length}, ascending ${log.orderIds.ascending.length}, shuffle ${log.orderIds.shuffle.length}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
