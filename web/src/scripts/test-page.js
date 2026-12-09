/**
 * Test screen controller: loads the attempt (owner attempt from the server,
 * demo attempt from sessionStorage), renders one question at a time, runs the
 * timer from the server deadline, autosaves answers and submits.
 */
import { PACE_MS_PER_QUESTION } from '../../../server/contracts.js';
import { clampItemTime, formatClock, paceStatus, remainingMs, warningsCrossed } from '../../../server/core/timer.js';
import { describeFailure, paths, requestApi } from '../lib/api.js';
import { createAutosaver } from '../lib/autosave.js';
import { byId, clearEl, createEl, isTypingTarget, renderInlineText } from '../lib/dom.js';
import { describeDuration, formatDuration } from '../lib/format.js';
import { renderQuestionBody } from '../lib/question-view.js';
import { createReportButton } from '../lib/report.js';
import {
  clearDemoState,
  clearExamFlag,
  clearPosition,
  readDemoState,
  readPosition,
  saveDemoResult,
  saveDemoState,
  savePosition,
  setExamFlag,
} from '../lib/storage.js';

/**
 * @typedef {import('../lib/question-view.js').PublicQuestion} PublicQuestion
 * @typedef {{ letter: string | null, flagged: boolean, guessed: boolean, hinted: boolean, timeMs: number, hint?: string }} ItemState
 */

const TICK_MS = 1000;
const PACE_TOLERANCE_MS = 30 * 1000;

const ui = {
  bar: byId('test-bar'),
  loading: byId('test-loading'),
  empty: byId('test-empty'),
  emptyText: byId('test-empty-text'),
  error: byId('test-error'),
  errorText: byId('test-error-text'),
  retry: byId('test-retry'),
  view: byId('test-view'),
  notes: byId('attempt-notes'),
  posText: byId('pos-text'),
  areaText: byId('area-text'),
  timer: byId('timer'),
  timerText: byId('timer-text'),
  timerLeft: byId('timer-left'),
  paceText: byId('pace-text'),
  saveStatus: byId('save-status'),
  timeNotice: byId('time-notice'),
  heading: byId('q-heading'),
  body: byId('q-body'),
  hintBox: byId('hint-box'),
  hintTitle: /** @type {HTMLElement} */ (byId('hint-box').querySelector('.hint-box__title')),
  hintText: byId('hint-text'),
  options: /** @type {HTMLFieldSetElement} */ (byId('options')),
  guessBtn: byId('guess-btn'),
  hintBtn: /** @type {HTMLButtonElement} */ (byId('hint-btn')),
  clearBtn: byId('clear-btn'),
  flagBtn: byId('flag-btn'),
  navOpen: byId('nav-open'),
  navDialog: /** @type {HTMLDialogElement} */ (byId('nav-dialog')),
  navClose: byId('nav-close'),
  rail: byId('rail'),
  railGrid: byId('rail-grid'),
  railCount: byId('rail-count'),
  sheetGrid: byId('sheet-grid'),
  sheetCount: byId('sheet-count'),
  bottomBar: byId('bottom-bar'),
  prevBtn: /** @type {HTMLButtonElement} */ (byId('prev-btn')),
  nextBtn: /** @type {HTMLButtonElement} */ (byId('next-btn')),
  submitDialog: /** @type {HTMLDialogElement} */ (byId('submit-dialog')),
  submitSummary: byId('submit-summary'),
  submitError: byId('submit-error'),
  submitCancel: byId('submit-cancel'),
  submitConfirm: /** @type {HTMLButtonElement} */ (byId('submit-confirm')),
};

const isDemo = new URLSearchParams(window.location.search).has('demo');

const state = {
  /** @type {any} */ view: null,
  attemptId: '',
  /** @type {PublicQuestion[]} */ questions: [],
  /** @type {Map<number, ItemState>} */ items: new Map(),
  currentIndex: 0,
  clockOffsetMs: 0,
  deadlineMs: 0,
  startedMs: 0,
  hintRound: 4,
  /** @type {number | null} */ lastRemainingMs: null,
  lastAnnouncedMinute: -1,
  /** Device time when the current question became visible, or null when not counting. */
  /** @type {number | null} */ visibleSinceMs: null,
  isSubmitting: false,
  hasSubmitted: false,
  /** @type {ReturnType<typeof setInterval> | null} */ ticker: null,
  /** @type {ReturnType<typeof createAutosaver> | null} */ saver: null,
};

/** Server-corrected current time. */
function serverNowMs() {
  return Date.now() + state.clockOffsetMs;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/**
 * @param {'loading' | 'empty' | 'error' | 'ready'} mode
 */
function showMode(mode) {
  ui.loading.hidden = mode !== 'loading';
  ui.empty.hidden = mode !== 'empty';
  ui.error.hidden = mode !== 'error';
  const ready = mode === 'ready';
  ui.view.hidden = !ready;
  ui.bar.hidden = !ready;
  ui.bottomBar.hidden = !ready;
  ui.rail.hidden = !ready;
}

async function load() {
  showMode('loading');
  if (isDemo) {
    const demo = readDemoState();
    if (!demo) {
      ui.emptyText.textContent = 'There is no demo test in progress in this tab. Start one from the practice page.';
      showMode('empty');
      return;
    }
    startView(demo.view, demo.clockOffsetMs ?? 0, demo.answers ?? {});
    return;
  }
  const result = await requestApi('GET', paths.currentAttempt);
  if (result.status === 200 && result.data && Array.isArray(result.data.questions)) {
    const offset = Date.parse(result.data.serverNow) - Date.now();
    startView(result.data, Number.isFinite(offset) ? offset : 0, null);
    return;
  }
  if (result.status === 204 || result.status === 404) {
    clearExamFlag();
    showMode('empty');
    return;
  }
  if (result.status === 401) {
    ui.emptyText.textContent = 'Owner mode is locked on this device, so there is no saved test to show. You can unlock owner mode or take the demo test from the practice page.';
    showMode('empty');
    return;
  }
  ui.errorText.textContent = describeFailure(result);
  showMode('error');
}

/**
 * @param {any} view                     AttemptView
 * @param {number} clockOffsetMs
 * @param {Record<string, any> | null} demoAnswers
 */
function startView(view, clockOffsetMs, demoAnswers) {
  state.view = view;
  state.attemptId = String(view.attemptId);
  state.questions = [...view.questions].sort((a, b) => a.pos - b.pos);
  state.clockOffsetMs = clockOffsetMs;
  state.deadlineMs = Date.parse(view.deadlineAt);
  state.startedMs = Date.parse(view.startedAt);
  state.hintRound = Number(view.hintRound) || 4;

  for (const question of state.questions) {
    state.items.set(question.pos, { letter: null, flagged: false, guessed: false, hinted: false, timeMs: 0 });
  }
  const savedItems = demoAnswers ? Object.entries(demoAnswers).map(([pos, item]) => ({ ...item, pos: Number(pos) })) : view.items ?? [];
  for (const saved of savedItems) {
    const item = state.items.get(Number(saved.pos));
    if (!item) continue;
    item.letter = typeof saved.letter === 'string' ? saved.letter : null;
    item.flagged = Boolean(saved.flagged);
    item.guessed = Boolean(saved.guessed);
    item.hinted = Boolean(saved.hinted);
    item.timeMs = clampItemTime(Number(saved.timeMs) || 0);
    if (typeof saved.hint === 'string') item.hint = saved.hint;
  }

  if (!isDemo) {
    state.saver = createAutosaver({ attemptId: state.attemptId, onStatus: showSaveStatus, onLocked: handleLocked });
    if (state.hintRound === 4) setExamFlag(state.attemptId, view.deadlineAt);
  }

  renderNotes(Array.isArray(view.notes) ? view.notes : []);
  renderLegends();
  const savedPos = readPosition(state.attemptId);
  state.currentIndex = Math.min(Math.max(0, state.questions.findIndex((q) => q.pos === savedPos)), state.questions.length - 1);
  showMode('ready');
  renderQuestion();
  renderNavigators();
  state.lastRemainingMs = remainingMs(state.deadlineMs, serverNowMs());
  if (state.lastRemainingMs <= 30 * 60 * 1000) {
    showTimeNotice(state.lastRemainingMs, false);
  }
  tick();
  state.ticker = setInterval(tick, TICK_MS);
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', () => {
    pauseQuestionClock();
    void state.saver?.flush();
  });
}

/** @param {string[]} notes */
function renderNotes(notes) {
  clearEl(ui.notes);
  if (!notes.length) return;
  const box = createEl('div', { class: 'notice' }, [createEl('p', { class: 'notice__title', text: 'About this test' })]);
  for (const note of notes) box.appendChild(createEl('p', { text: String(note) }));
  ui.notes.appendChild(box);
}

// ---------------------------------------------------------------------------
// Question rendering
// ---------------------------------------------------------------------------

function currentQuestion() {
  return state.questions[state.currentIndex];
}

/** @returns {ItemState} */
function currentItem() {
  const item = state.items.get(currentQuestion().pos);
  if (!item) throw new Error('Missing item state');
  return item;
}

function renderQuestion() {
  const question = currentQuestion();
  const item = currentItem();
  const number = state.currentIndex + 1;
  const total = state.questions.length;

  ui.posText.textContent = `Question ${number} of ${total}`;
  ui.areaText.textContent = question.content_area ?? '';
  ui.heading.textContent = `Question ${number}`;
  clearEl(ui.body);
  ui.body.appendChild(renderQuestionBody(question, { stemId: 'q-stem' }));
  ui.options.setAttribute('aria-describedby', 'q-stem');

  for (const node of [...ui.options.querySelectorAll('.option')]) node.remove();
  for (const option of question.options) {
    const input = createEl('input', { type: 'radio', name: 'answer', value: option.letter, 'aria-keyshortcuts': option.letter });
    input.checked = item.letter === option.letter;
    input.addEventListener('change', () => {
      if (input.checked) chooseLetter(option.letter);
    });
    const text = createEl('span', { class: 'option__text' });
    text.appendChild(renderInlineText(option.text));
    ui.options.appendChild(
      createEl('label', { class: 'option' }, [input, createEl('span', { class: 'option__letter', 'aria-hidden': 'true', text: option.letter }), createEl('span', { class: 'visually-hidden', text: `${option.letter}.` }), text]),
    );
  }

  renderItemTools();
  renderHint();
  const reportButton = byId('q-tools').querySelector('.report-btn');
  if (reportButton) reportButton.textContent = 'Report a problem';
  ui.prevBtn.disabled = state.currentIndex === 0;
  ui.nextBtn.disabled = state.currentIndex === total - 1;
  savePosition(state.attemptId, question.pos);
  state.visibleSinceMs = document.visibilityState === 'visible' ? Date.now() : null;
}

function renderItemTools() {
  const item = currentItem();
  ui.flagBtn.setAttribute('aria-pressed', String(item.flagged));
  ui.guessBtn.setAttribute('aria-pressed', String(item.guessed));
  ui.guessBtn.textContent = item.guessed ? 'Marked as guess' : 'Mark as guess';
  ui.clearBtn.hidden = item.letter === null;
  ui.hintBtn.hidden = state.hintRound !== 2;
}

function renderHint() {
  const item = currentItem();
  if (state.hintRound === 2 && item.hint) {
    ui.hintTitle.textContent = 'Hint';
    clearEl(ui.hintText);
    ui.hintText.appendChild(renderInlineText(item.hint));
    ui.hintBox.hidden = false;
    ui.hintBtn.textContent = 'Hint shown';
    ui.hintBtn.disabled = true;
  } else {
    ui.hintBox.hidden = true;
    ui.hintBtn.textContent = item.hinted ? 'Show hint again' : 'Show hint';
    ui.hintBtn.disabled = false;
  }
}

function renderLegends() {
  for (const host of document.querySelectorAll('[data-nav-legend]')) {
    clearEl(host);
    const sample = (/** @type {string} */ cls) => createEl('span', { class: `nav-cell ${cls}`, 'aria-hidden': 'true' });
    host.appendChild(
      createEl('ul', { class: 'nav-legend', 'aria-label': 'Legend' }, [
        createEl('li', {}, [sample('is-answered'), 'Answered']),
        createEl('li', {}, [sample(''), 'Unanswered']),
        createEl('li', {}, [sample('is-flagged'), 'Flagged']),
        createEl('li', {}, [sample('is-current'), 'Current']),
      ]),
    );
  }
}

function countStatus() {
  let answered = 0;
  let flagged = 0;
  for (const item of state.items.values()) {
    if (item.letter) answered += 1;
    if (item.flagged) flagged += 1;
  }
  return { answered, flagged, unanswered: state.items.size - answered };
}

function renderNavigators() {
  const { answered } = countStatus();
  const countText = `${answered} of ${state.questions.length} answered`;
  ui.railCount.textContent = countText;
  ui.sheetCount.textContent = countText;
  for (const [grid, inSheet] of /** @type {const} */ ([[ui.railGrid, false], [ui.sheetGrid, true]])) {
    clearEl(grid);
    state.questions.forEach((question, index) => {
      const item = state.items.get(question.pos);
      const isCurrent = index === state.currentIndex;
      const statusWords = [item?.letter ? 'answered' : 'unanswered'];
      if (item?.flagged) statusWords.push('flagged');
      if (isCurrent) statusWords.push('current');
      const classes = ['nav-cell'];
      if (item?.letter) classes.push('is-answered');
      if (item?.flagged) classes.push('is-flagged');
      if (isCurrent) classes.push('is-current');
      const button = createEl('button', {
        type: 'button',
        class: classes.join(' '),
        'aria-label': `Question ${index + 1}, ${statusWords.join(', ')}`,
        'aria-current': isCurrent ? 'step' : null,
        text: String(index + 1),
      });
      button.addEventListener('click', () => {
        goTo(index);
        if (inSheet) ui.navDialog.close();
        ui.heading.focus();
      });
      grid.appendChild(createEl('li', {}, [button]));
    });
  }
}

// ---------------------------------------------------------------------------
// Item changes and saving
// ---------------------------------------------------------------------------

/** Adds the time spent on the visible question to its item. */
function pauseQuestionClock() {
  if (state.visibleSinceMs === null || !state.questions.length) return;
  const item = currentItem();
  item.timeMs = clampItemTime(item.timeMs + (Date.now() - state.visibleSinceMs));
  state.visibleSinceMs = null;
  persistItem(currentQuestion().pos);
}

function resumeQuestionClock() {
  if (state.visibleSinceMs === null && document.visibilityState === 'visible') state.visibleSinceMs = Date.now();
}

function handleVisibility() {
  if (document.visibilityState === 'hidden') {
    pauseQuestionClock();
    void state.saver?.flush();
  } else {
    resumeQuestionClock();
  }
}

/** Time on the current question including the part still running. */
function liveTimeMs(/** @type {ItemState} */ item, /** @type {boolean} */ isCurrent) {
  const running = isCurrent && state.visibleSinceMs !== null ? Date.now() - state.visibleSinceMs : 0;
  return clampItemTime(item.timeMs + running);
}

/**
 * Saves one item: to the server for owner attempts, to sessionStorage for the demo.
 * @param {number} pos
 */
function persistItem(pos) {
  if (state.hasSubmitted) return;
  const item = state.items.get(pos);
  if (!item) return;
  const isCurrent = currentQuestion().pos === pos;
  if (isDemo) {
    saveDemo();
    return;
  }
  state.saver?.queue(pos, { letter: item.letter, flagged: item.flagged, guessed: item.guessed, timeMs: liveTimeMs(item, isCurrent) });
}

function saveDemo() {
  const demo = readDemoState();
  if (!demo) return;
  /** @type {Record<string, any>} */
  const answers = {};
  for (const [pos, item] of state.items) answers[String(pos)] = { ...item };
  demo.answers = answers;
  if (!saveDemoState(demo)) showSaveStatus('demo-unsaved');
}

/** @param {string} status */
function showSaveStatus(status) {
  const messages = /** @type {Record<string, string>} */ ({
    saving: 'Saving',
    saved: 'Saved',
    retrying: 'Offline, retrying',
    locked: 'Time is up. Answers are locked.',
    'demo-unsaved': 'This browser could not keep your demo answers.',
  });
  ui.saveStatus.textContent = messages[status] ?? '';
}

/** @param {string} letter */
function chooseLetter(letter) {
  if (state.isSubmitting) return;
  const question = currentQuestion();
  if (!question.options.some((option) => option.letter === letter)) return;
  const item = currentItem();
  item.letter = letter;
  const input = /** @type {HTMLInputElement | null} */ (ui.options.querySelector(`input[value="${letter}"]`));
  if (input) input.checked = true;
  renderItemTools();
  renderNavigators();
  persistItem(question.pos);
}

function clearAnswer() {
  const item = currentItem();
  item.letter = null;
  for (const input of ui.options.querySelectorAll('input')) /** @type {HTMLInputElement} */ (input).checked = false;
  renderItemTools();
  renderNavigators();
  persistItem(currentQuestion().pos);
}

function toggleFlag() {
  const item = currentItem();
  item.flagged = !item.flagged;
  renderItemTools();
  renderNavigators();
  persistItem(currentQuestion().pos);
}

function toggleGuess() {
  const item = currentItem();
  item.guessed = !item.guessed;
  renderItemTools();
  persistItem(currentQuestion().pos);
}

async function requestHint() {
  if (state.hintRound !== 2 || ui.hintBtn.disabled) return;
  const question = currentQuestion();
  const item = currentItem();
  if (item.hint) {
    renderHint();
    return;
  }
  ui.hintBtn.disabled = true;
  ui.hintBtn.textContent = 'Loading hint';
  const result = isDemo
    ? await requestApi('POST', paths.demoHint, { token: state.view.demoToken, pos: question.pos })
    : await requestApi('POST', paths.itemHint(state.attemptId, question.pos));
  if (currentQuestion().pos !== question.pos) return;
  if (result.status === 200 && result.data && typeof result.data.hint === 'string') {
    item.hint = result.data.hint;
    item.hinted = true;
    if (isDemo) saveDemo();
    renderHint();
    return;
  }
  ui.hintBtn.disabled = false;
  ui.hintBtn.textContent = 'Show hint';
  ui.hintTitle.textContent = 'Hint not available';
  ui.hintText.textContent = describeFailure(result);
  ui.hintBox.hidden = false;
}

/** @param {number} index */
function goTo(index) {
  if (index < 0 || index >= state.questions.length || index === state.currentIndex) return;
  pauseQuestionClock();
  state.currentIndex = index;
  renderQuestion();
  renderNavigators();
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

function tick() {
  if (state.hasSubmitted) return;
  const now = serverNowMs();
  const left = remainingMs(state.deadlineMs, now);
  ui.timerText.textContent = formatClock(left);
  const isLow = left <= 10 * 60 * 1000;
  ui.timer.classList.toggle('is-low', isLow);
  ui.timerLeft.hidden = !isLow;

  const minute = Math.ceil(left / 60000);
  if (minute !== state.lastAnnouncedMinute) {
    state.lastAnnouncedMinute = minute;
    ui.timer.setAttribute('aria-label', `Time left: ${describeDuration(left)}`);
  }

  if (state.lastRemainingMs !== null) {
    const crossed = warningsCrossed(state.lastRemainingMs, left);
    if (crossed.length) showTimeNotice(left, true);
  }
  state.lastRemainingMs = left;
  renderPace(now);

  if (left <= 0 && !state.isSubmitting) {
    ui.timeNotice.textContent = 'Time is up. Submitting your answers.';
    void submitTest(true);
  }
}

/**
 * Visible notice for the 30, 10 and 5 minute marks; the element is a polite live region.
 * @param {number} leftMs
 * @param {boolean} _isNew
 */
function showTimeNotice(leftMs, _isNew) {
  const minutes = [30, 10, 5].filter((m) => leftMs <= m * 60 * 1000).pop();
  if (!minutes || leftMs <= 0) return;
  ui.timeNotice.textContent = `${minutes} minutes left. Your answers are saved as you go.`;
}

/** @param {number} now */
function renderPace(now) {
  const elapsed = Math.max(0, now - state.startedMs);
  const { answered } = countStatus();
  const { aheadByMs } = paceStatus(answered, elapsed);
  const target = formatDuration(PACE_MS_PER_QUESTION);
  let text;
  if (Math.abs(aheadByMs) <= PACE_TOLERANCE_MS) text = `On pace (${target} per question)`;
  else if (aheadByMs > 0) text = `Ahead of pace by ${formatDuration(aheadByMs)}`;
  else text = `Behind pace by ${formatDuration(-aheadByMs)}`;
  if (ui.paceText.textContent !== text) ui.paceText.textContent = text;
}

// ---------------------------------------------------------------------------
// Submit
// ---------------------------------------------------------------------------

function openSubmitDialog() {
  const { unanswered, flagged } = countStatus();
  const parts = [];
  parts.push(unanswered === 0 ? 'Every question has an answer.' : `${unanswered} question${unanswered === 1 ? ' is' : 's are'} unanswered.`);
  if (flagged) parts.push(`${flagged} ${flagged === 1 ? 'is' : 'are'} flagged for review.`);
  parts.push('You cannot change answers after you submit.');
  ui.submitSummary.textContent = parts.join(' ');
  ui.submitError.hidden = true;
  ui.submitConfirm.disabled = false;
  ui.submitConfirm.textContent = 'Submit test';
  if (ui.navDialog.open) ui.navDialog.close();
  ui.submitDialog.showModal();
}

/**
 * Submits the attempt and opens the results.
 * @param {boolean} isAuto  true when the timer ran out
 */
async function submitTest(isAuto) {
  if (state.isSubmitting || state.hasSubmitted) return;
  state.isSubmitting = true;
  ui.submitConfirm.disabled = true;
  ui.submitConfirm.textContent = 'Submitting';
  ui.options.disabled = true;
  pauseQuestionClock();

  let result;
  if (isDemo) {
    const answers = state.questions.map((question) => {
      const item = state.items.get(question.pos);
      return {
        pos: question.pos,
        letter: item?.letter ?? null,
        flagged: Boolean(item?.flagged),
        guessed: Boolean(item?.guessed),
        hinted: Boolean(item?.hinted),
        timeMs: clampItemTime(item?.timeMs ?? 0),
      };
    });
    result = await requestApi('POST', paths.demoSubmit, { token: state.view.demoToken, answers });
  } else {
    await state.saver?.flush();
    result = await requestApi('POST', paths.submit(state.attemptId));
  }

  if (result.status === 200 && result.data && result.data.score) {
    state.hasSubmitted = true;
    if (state.ticker) clearInterval(state.ticker);
    clearExamFlag();
    clearPosition(state.attemptId);
    if (isDemo) {
      saveDemoResult({ score: result.data.score, items: result.data.items ?? [], hintRound: state.hintRound });
      clearDemoState();
      window.location.assign('/results?demo=1');
    } else {
      window.location.assign(`/results?id=${encodeURIComponent(state.attemptId)}`);
    }
    return;
  }

  state.isSubmitting = false;
  ui.options.disabled = false;
  resumeQuestionClock();
  const message = result.status === 409 ? 'This test was already submitted or ended on another device.' : describeFailure(result);
  if (isAuto || !ui.submitDialog.open) {
    ui.timeNotice.textContent = `Time is up, but the answers could not be submitted yet. ${message}`;
    if (isAuto) setTimeout(() => void submitTest(true), 5000);
  } else {
    ui.submitError.textContent = message;
    ui.submitError.hidden = false;
    ui.submitConfirm.disabled = false;
    ui.submitConfirm.textContent = 'Try again';
  }
}

function handleLocked() {
  ui.options.disabled = true;
  void submitTest(true);
}

// ---------------------------------------------------------------------------
// Keyboard and buttons
// ---------------------------------------------------------------------------

/** @param {KeyboardEvent} event */
function handleKeydown(event) {
  if (!state.questions.length || ui.view.hidden || state.isSubmitting) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (isTypingTarget(event.target)) return;
  if (document.querySelector('dialog[open]')) return;
  const key = event.key;
  const upper = key.length === 1 ? key.toUpperCase() : key;
  const onRadio = event.target instanceof HTMLInputElement && event.target.type === 'radio';

  if (['A', 'B', 'C', 'D', 'E'].includes(upper)) {
    if (currentQuestion().options.some((option) => option.letter === upper)) {
      event.preventDefault();
      chooseLetter(upper);
    }
  } else if (upper === 'F') {
    event.preventDefault();
    toggleFlag();
  } else if (upper === 'G') {
    event.preventDefault();
    toggleGuess();
  } else if (upper === 'H') {
    if (state.hintRound === 2) {
      event.preventDefault();
      void requestHint();
    }
  } else if (key === '[' || (key === 'ArrowLeft' && !onRadio)) {
    event.preventDefault();
    goTo(state.currentIndex - 1);
  } else if (key === ']' || (key === 'ArrowRight' && !onRadio)) {
    event.preventDefault();
    goTo(state.currentIndex + 1);
  }
}

/** Owner mode only: demo visitors cannot write to the database. */
function addReportButton() {
  if (isDemo) return;
  const button = createReportButton(() => ({
    questionId: currentQuestion().id,
    attemptId: state.attemptId || null,
    page: 'test',
    label: `Question ${state.currentIndex + 1}`,
    root: ui.body,
  }));
  byId('q-tools').appendChild(button);
}

function bindEvents() {
  ui.retry.addEventListener('click', () => void load());
  ui.prevBtn.addEventListener('click', () => goTo(state.currentIndex - 1));
  ui.nextBtn.addEventListener('click', () => goTo(state.currentIndex + 1));
  ui.flagBtn.addEventListener('click', toggleFlag);
  ui.guessBtn.addEventListener('click', toggleGuess);
  ui.clearBtn.addEventListener('click', clearAnswer);
  ui.hintBtn.addEventListener('click', () => void requestHint());
  ui.navOpen.addEventListener('click', () => {
    renderNavigators();
    ui.navDialog.showModal();
  });
  ui.navClose.addEventListener('click', () => ui.navDialog.close());
  ui.navDialog.addEventListener('click', (event) => {
    if (event.target === ui.navDialog) ui.navDialog.close();
  });
  for (const button of document.querySelectorAll('[data-submit-open]')) button.addEventListener('click', openSubmitDialog);
  ui.submitCancel.addEventListener('click', () => ui.submitDialog.close());
  ui.submitConfirm.addEventListener('click', () => void submitTest(false));
  document.addEventListener('keydown', handleKeydown);
}

bindEvents();
addReportButton();
void load();
