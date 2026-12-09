/**
 * Contracts shared by every part of the app: the bank format (schema v2),
 * the shapes the API sends and receives, and the validators that check all
 * input before it reaches the database. Change this file only through the
 * manager; builders list needed changes as requests.
 */

// ---------------------------------------------------------------------------
// Content areas, test targets and ETS assessment indicators
// ---------------------------------------------------------------------------

/** The 7 MFT content areas, exact names as stored in the bank. */
export const CONTENT_AREAS = Object.freeze([
  'Discrete Structures',
  'Programming',
  'Algorithms and Complexity',
  'Systems',
  'Software Engineering',
  'Information Management',
  'Other Topics',
]);

/** @typedef {'Discrete Structures' | 'Programming' | 'Algorithms and Complexity' | 'Systems' | 'Software Engineering' | 'Information Management' | 'Other Topics'} ContentArea */

/** Questions per area in a 66-question full practice exam (mft-test-outline.md). */
export const FULL_EXAM_TARGETS = Object.freeze(
  /** @type {Record<ContentArea, number>} */ ({
    'Discrete Structures': 12,
    Programming: 16,
    'Algorithms and Complexity': 13,
    Systems: 13,
    'Software Engineering': 4,
    'Information Management': 4,
    'Other Topics': 4,
  }),
);

export const FULL_EXAM_SIZE = 66;
export const TEST_DURATION_MS = 2 * 60 * 60 * 1000;
/** Answers that arrive this long after the deadline are still accepted (network delay). */
export const DEADLINE_GRACE_MS = 30 * 1000;
export const WARNING_MINUTES = Object.freeze([30, 10, 5]);
/** Real test pace: 2 hours / 66 questions, about 1:49. */
export const PACE_MS_PER_QUESTION = Math.round(TEST_DURATION_MS / FULL_EXAM_SIZE);
export const DEMO_SIZE = 10;
/** Number of most recent submitted attempts whose questions count as "seen recently". */
export const RECENT_ATTEMPTS = 3;
export const PRACTICE_TOPIC_SIZE = 5;
export const WEAK_AREA_DEFAULT_SIZE = 20;
export const CUSTOM_MIN = 5;
export const CUSTOM_MAX = 66;

/** The three ETS assessment indicators. Other Topics counts only toward the total. */
export const INDICATORS = Object.freeze(
  /** @type {Record<string, ReadonlyArray<ContentArea>>} */ ({
    'Programming and Software Engineering': ['Programming', 'Software Engineering'],
    'Discrete Structures and Algorithms': ['Discrete Structures', 'Algorithms and Complexity'],
    'Systems (architecture, OS, networking, database)': ['Systems', 'Information Management'],
  }),
);

export const OPTION_LETTERS = Object.freeze(['A', 'B', 'C', 'D', 'E']);

// ---------------------------------------------------------------------------
// Bank format, schema v2 (data/seed/question-bank.json after migration)
// ---------------------------------------------------------------------------

/**
 * One option in a question's pool. Exactly one option per question is correct.
 * @typedef {object} BankOption
 * @property {string} id            Stable id within the question: "o1", "o2", ...
 * @property {string} text          Option text; may contain `inline code`.
 * @property {boolean} correct
 * @property {string} [why_wrong]   For wrong options: the specific mistake that leads here.
 */

/**
 * How options are arranged in an attempt.
 * - "shuffle": sample wrong options from the pool, then random order.
 * - "ascending": sample, then sort by numeric value (numeric answers, as on the real test).
 * - "fixed": show the pool exactly as stored, no sampling (I/II/III, "all of the above").
 * @typedef {'shuffle' | 'ascending' | 'fixed'} OptionOrder
 */

/**
 * @typedef {object} BankTable
 * @property {string[][]} rows      First row is the header.
 * @property {string} [caption]
 */

/**
 * @typedef {object} BankFigure
 * @property {string} file          Key into figures.json, e.g. "figures/set2-q06-1.png".
 * @property {string} caption
 */

/**
 * A member's position inside its group is its order in the bank file
 * (first_id first); the bank builder stores it as questions.group_pos.
 * @typedef {object} BankGroup
 * @property {string} id
 * @property {string} intro         Set on the first member; "" on later members.
 * @property {string} first_id
 * @property {string} last_id
 */

/**
 * A question in the bank (schema v2). Text fields may contain option
 * references written as {{o3}}; the app renders them as "(C) <option text>"
 * using the letter that option has in the current attempt.
 * @typedef {object} BankQuestion
 * @property {string} id
 * @property {string} source
 * @property {ContentArea} content_area
 * @property {string} section
 * @property {string} topic
 * @property {'code' | 'exhibit' | 'roman' | 'except' | 'standard'} format
 * @property {string} stem
 * @property {string} code
 * @property {'pseudocode' | 'python' | 'java' | 'c' | 'cpp' | 'javascript' | 'sql' | 'none'} code_lang
 * @property {boolean} code_line_numbers
 * @property {BankTable[]} tables
 * @property {BankFigure[]} figures
 * @property {string[]} statements
 * @property {BankOption[]} options    The pool: 1 correct + 3 or more wrong.
 * @property {4 | 5} show              How many options an attempt shows.
 * @property {OptionOrder} order
 * @property {string} hint
 * @property {string[]} explanation    2 to 5 steps.
 * @property {string} key_idea
 * @property {string} trap
 * @property {string} [basis]          Concept questions: the fact and a checkable source.
 * @property {BankGroup | null} group
 * @property {boolean} demo            Eligible for the public demo test.
 */

/**
 * Option reference token inside question text, e.g. "{{o3}}". Rendered per
 * attempt as "(C) <option text>"; if the option was not shown in this attempt,
 * rendered as the quoted option text without a letter.
 */
export const OPTION_REF = /\{\{(o\d{1,2})\}\}/g;
/** A bare letter citation such as "(C)" left in explanation or trap text: the validator rejects it. */
export const BARE_LETTER_REF = /(^|[\s"'“(])\(([A-E])\)(?=[\s.,;:!?)”"']|$)/;

/**
 * The small per-question record test assembly works from (no text, no answers).
 * @typedef {object} QuestionMeta
 * @property {string} id
 * @property {ContentArea} content_area
 * @property {string} section
 * @property {string} topic
 * @property {string | null} group_id
 * @property {number} group_pos       0 for ungrouped questions; 0, 1, 2 inside a group.
 * @property {boolean} demo
 */

/**
 * What assembly knows about the owner's history (built from the history DB).
 * @typedef {object} HistorySnapshot
 * @property {Set<string>} recentIds                 Questions seen in the last RECENT_ATTEMPTS submitted attempts.
 * @property {Map<string, { seen: number, correct: number, lastCorrect: boolean | null }>} perQuestion
 * @property {Set<string>} missedIds                 Wrong or unanswered on their most recent showing.
 * @property {Set<string>} flaggedIds                Flagged on their most recent showing.
 */

// ---------------------------------------------------------------------------
// API shapes (all under /api/v1)
// ---------------------------------------------------------------------------

/**
 * A question as the browser sees it DURING a test: no correct flag, no hint
 * (unless requested in round 2), no explanation, key idea or trap.
 * @typedef {object} PublicQuestion
 * @property {number} pos              0-based position in the attempt.
 * @property {string} id
 * @property {ContentArea} content_area
 * @property {string} format
 * @property {string} stem
 * @property {string} code
 * @property {string} code_lang
 * @property {boolean} code_line_numbers
 * @property {BankTable[]} tables
 * @property {{ url: string, caption: string }[]} figures
 * @property {string[]} statements
 * @property {{ id: string, intro: string, first_pos: number, last_pos: number } | null} group
 *           Group info; the shared exhibit is repeated on every member so each screen stands alone.
 * @property {{ letter: string, text: string }[]} options   Display order for this attempt.
 */

/** @typedef {'full' | 'custom' | 'weak' | 'review' | 'topic' | 'demo'} AttemptKind */
/** @typedef {2 | 3 | 4} HintRound */

/**
 * POST /api/v1/attempts body.
 * @typedef {object} StartAttemptRequest
 * @property {AttemptKind} kind
 * @property {HintRound} [hintRound]       Default 4 for full, 2 for demo, 3 otherwise.
 * @property {number} [count]              custom, weak, review: CUSTOM_MIN..CUSTOM_MAX.
 * @property {ContentArea[]} [areas]       custom: at least one.
 * @property {'missed' | 'flagged' | 'both'} [reviewOf]   review.
 * @property {string} [topicOf]            topic: a question id whose topic/section to practice.
 */

/**
 * PUT /api/v1/attempts/:id/items/:pos body. Autosaves one answer.
 * @typedef {object} SaveItemRequest
 * @property {string | null} letter        A-E or null to clear.
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {number} timeMs               Active time on this question so far (client-measured, server-capped).
 */

/**
 * Response when an attempt starts or resumes.
 * @typedef {object} AttemptView
 * @property {string} attemptId            UUID (owner) or "demo".
 * @property {string} [demoToken]          Demo only: signed token holding the selection.
 * @property {AttemptKind} kind
 * @property {HintRound} hintRound
 * @property {string} startedAt            ISO time, server clock.
 * @property {string} deadlineAt           ISO time, server clock.
 * @property {string} serverNow            ISO time, lets the client correct for clock skew.
 * @property {string[]} notes              e.g. fallback notes when an area was short.
 * @property {PublicQuestion[]} questions
 * @property {{ pos: number, letter: string | null, flagged: boolean, guessed: boolean, hinted: boolean, timeMs: number }[]} items
 */

/**
 * Score summary returned after submit.
 * @typedef {object} ScoreSummary
 * @property {number} correct
 * @property {number} total
 * @property {number} percent             0..100, one decimal.
 * @property {number} timeUsedMs
 * @property {{ area: ContentArea, correct: number, total: number }[]} byArea       All 7, in CONTENT_AREAS order.
 * @property {{ indicator: string, correct: number, total: number }[]} byIndicator  All 3, in INDICATORS order.
 */

/**
 * One reviewed question after submit. Option references in explanation,
 * trap and why_wrong are already rendered with this attempt's letters.
 * @typedef {object} ReviewItem
 * @property {PublicQuestion} question
 * @property {string | null} yourLetter
 * @property {string} correctLetter
 * @property {boolean} isCorrect
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {boolean} hinted
 * @property {number} timeMs
 * @property {string} hint
 * @property {string[]} explanation
 * @property {string} keyIdea
 * @property {string} trap
 * @property {{ letter: string, whyWrong: string | null }[]} optionNotes
 */

// ---------------------------------------------------------------------------
// Validators: every request body and route parameter goes through these.
// They return { ok: true, value } or { ok: false, errors }. Unknown fields fail.
// ---------------------------------------------------------------------------

/** @template T @typedef {{ ok: true, value: T } | { ok: false, errors: string[] }} Result */

/** Question ids like S2-Q38, D1-Q03, and new-area ids like SYS-Q101. */
export const QUESTION_ID = /^[A-Z]{1,4}\d{0,2}-Q\d{1,4}$/;
export const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const FIGURE_KEY = /^figures\/[a-z0-9-]{1,60}\.png$/;
export const LETTER = /^[A-E]$/;
const ATTEMPT_KINDS = Object.freeze(['full', 'custom', 'weak', 'review', 'topic', 'demo']);
const MAX_TIME_MS = TEST_DURATION_MS + DEADLINE_GRACE_MS;

/**
 * @param {unknown} body
 * @param {string[]} allowed
 * @param {string[]} errors
 * @returns {body is Record<string, unknown>}
 */
function isPlainObjectWith(body, allowed, errors) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    errors.push('body must be a JSON object');
    return false;
  }
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) errors.push(`unknown field: ${key.slice(0, 40)}`);
  }
  return true;
}

/**
 * @param {unknown} body
 * @returns {Result<StartAttemptRequest>}
 */
export function validateStartAttempt(body) {
  /** @type {string[]} */
  const errors = [];
  if (!isPlainObjectWith(body, ['kind', 'hintRound', 'count', 'areas', 'reviewOf', 'topicOf'], errors)) return { ok: false, errors };
  const { kind, hintRound, count, areas, reviewOf, topicOf } = body;

  if (typeof kind !== 'string' || !ATTEMPT_KINDS.includes(kind)) errors.push('kind is not valid');
  if (hintRound !== undefined && hintRound !== 2 && hintRound !== 3 && hintRound !== 4) errors.push('hintRound must be 2, 3 or 4');
  if (count !== undefined && (!Number.isInteger(count) || /** @type {number} */ (count) < CUSTOM_MIN || /** @type {number} */ (count) > CUSTOM_MAX)) {
    errors.push(`count must be an integer from ${CUSTOM_MIN} to ${CUSTOM_MAX}`);
  }
  if (areas !== undefined) {
    if (!Array.isArray(areas) || areas.length === 0 || areas.length > CONTENT_AREAS.length) errors.push('areas must be a non-empty list');
    else if (new Set(areas).size !== areas.length || !areas.every((a) => typeof a === 'string' && CONTENT_AREAS.includes(a))) errors.push('areas contains an unknown or repeated area');
  }
  if (reviewOf !== undefined && reviewOf !== 'missed' && reviewOf !== 'flagged' && reviewOf !== 'both') errors.push('reviewOf must be missed, flagged or both');
  if (topicOf !== undefined && (typeof topicOf !== 'string' || !QUESTION_ID.test(topicOf))) errors.push('topicOf must be a question id');

  if (kind === 'custom' && areas === undefined) errors.push('custom tests need areas');
  if (kind === 'topic' && topicOf === undefined) errors.push('topic practice needs topicOf');
  if (kind !== 'custom' && areas !== undefined) errors.push('areas is only for custom tests');
  if (kind !== 'topic' && topicOf !== undefined) errors.push('topicOf is only for topic practice');
  if (kind !== 'review' && reviewOf !== undefined) errors.push('reviewOf is only for review tests');
  if ((kind === 'full' || kind === 'demo') && count !== undefined) errors.push('count is fixed for this kind');

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: /** @type {StartAttemptRequest} */ (body) };
}

/**
 * @param {unknown} body
 * @returns {Result<SaveItemRequest>}
 */
export function validateSaveItem(body) {
  /** @type {string[]} */
  const errors = [];
  if (!isPlainObjectWith(body, ['letter', 'flagged', 'guessed', 'timeMs'], errors)) return { ok: false, errors };
  const { letter, flagged, guessed, timeMs } = body;
  if (letter !== null && (typeof letter !== 'string' || !LETTER.test(letter))) errors.push('letter must be A-E or null');
  if (typeof flagged !== 'boolean') errors.push('flagged must be true or false');
  if (typeof guessed !== 'boolean') errors.push('guessed must be true or false');
  if (!Number.isInteger(timeMs) || /** @type {number} */ (timeMs) < 0 || /** @type {number} */ (timeMs) > MAX_TIME_MS) errors.push('timeMs is out of range');
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: /** @type {SaveItemRequest} */ (body) };
}

/**
 * Route parameter for an item position.
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parsePos(raw) {
  if (typeof raw !== 'string' || !/^\d{1,2}$/.test(raw)) return null;
  const pos = Number(raw);
  return pos < CUSTOM_MAX ? pos : null;
}

/**
 * @param {unknown} raw
 * @returns {raw is string}
 */
export function isAttemptId(raw) {
  return typeof raw === 'string' && ATTEMPT_ID.test(raw);
}

// ---------------------------------------------------------------------------
// Problem reports: the owner flags a question that shows or reads wrong
// ---------------------------------------------------------------------------

/** What kind of problem a report describes. */
export const REPORT_KINDS = Object.freeze(['figure', 'display', 'answer', 'wording', 'other']);
/** @typedef {'figure' | 'display' | 'answer' | 'wording' | 'other'} ReportKind */
export const REPORT_PAGES = Object.freeze(['test', 'review']);
/** How each figure of the question looked when the report was sent. */
export const FIGURE_STATES = Object.freeze(['loaded', 'blank', 'failed', 'loading']);
export const REPORT_MESSAGE_MAX = 1000;
const MAX_REPORT_FIGURES = 6;
const VIEWPORT = /^\d{2,5}x\d{2,5}$/;

/**
 * @typedef {object} NewReportRequest
 * @property {string} questionId
 * @property {string | null} attemptId
 * @property {'test' | 'review'} page
 * @property {ReportKind} kind
 * @property {string} message           May be empty; at most REPORT_MESSAGE_MAX characters.
 * @property {('loaded' | 'blank' | 'failed' | 'loading')[]} figures
 * @property {string | null} viewport    Window size such as "390x844".
 */

/**
 * @param {unknown} body
 * @returns {Result<NewReportRequest>}
 */
export function validateReport(body) {
  /** @type {string[]} */
  const errors = [];
  if (!isPlainObjectWith(body, ['questionId', 'attemptId', 'page', 'kind', 'message', 'figures', 'viewport'], errors)) return { ok: false, errors };
  const { questionId, attemptId, page, kind, message, figures, viewport } = body;
  if (typeof questionId !== 'string' || !QUESTION_ID.test(questionId)) errors.push('questionId must be a question id');
  if (attemptId !== null && (typeof attemptId !== 'string' || !ATTEMPT_ID.test(attemptId))) errors.push('attemptId must be an attempt id or null');
  if (typeof page !== 'string' || !REPORT_PAGES.includes(page)) errors.push('page must be test or review');
  if (typeof kind !== 'string' || !REPORT_KINDS.includes(kind)) errors.push('kind is not valid');
  if (typeof message !== 'string' || message.length > REPORT_MESSAGE_MAX) errors.push(`message must be text of at most ${REPORT_MESSAGE_MAX} characters`);
  if (!Array.isArray(figures) || figures.length > MAX_REPORT_FIGURES || !figures.every((f) => typeof f === 'string' && FIGURE_STATES.includes(f))) {
    errors.push('figures must be a short list of figure states');
  }
  if (viewport !== null && (typeof viewport !== 'string' || !VIEWPORT.test(viewport))) errors.push('viewport must look like 390x844 or be null');
  if (errors.length) return { ok: false, errors };
  const value = /** @type {NewReportRequest} */ (body);
  return { ok: true, value: { ...value, message: value.message.trim() } };
}

/**
 * Route parameter for a report id (a random UUID, like attempt ids).
 * @param {unknown} raw
 * @returns {raw is string}
 */
export function isReportId(raw) {
  return typeof raw === 'string' && ATTEMPT_ID.test(raw);
}
