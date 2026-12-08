/**
 * Practice page: shows the right start options for owners and visitors,
 * a resume banner for a test in progress, and starts new tests.
 */
import { CUSTOM_MAX, CUSTOM_MIN } from '../../../server/contracts.js';
import { describeFailure, paths, requestApi } from '../lib/api.js';
import { byId } from '../lib/dom.js';
import { formatDateTime, labelForKind } from '../lib/format.js';
import { clearDemoState, clearExamFlag, readDemoState, saveDemoState } from '../lib/storage.js';

const ui = {
  loading: byId('home-loading'),
  error: byId('home-error'),
  errorText: byId('home-error-text'),
  retry: byId('home-retry'),
  resume: byId('resume-banner'),
  resumeText: byId('resume-text'),
  resumeLink: /** @type {HTMLAnchorElement} */ (byId('resume-link')),
  abandon: /** @type {HTMLButtonElement} */ (byId('abandon-btn')),
  resumeError: byId('resume-error'),
  demo: byId('demo-banner'),
  demoStart: /** @type {HTMLButtonElement} */ (byId('demo-start')),
  demoError: byId('demo-error'),
  start: byId('start-section'),
  startFieldset: /** @type {HTMLFieldSetElement} */ (byId('start-fieldset')),
  ownerOnlyNote: byId('owner-only-note'),
};

/** @type {{ kind: 'owner' | 'demo', attemptId: string } | null} */
let resumable = null;

/**
 * @param {HTMLElement} node
 * @param {string} message
 */
function showError(node, message) {
  node.textContent = message;
  node.hidden = !message;
}

async function load() {
  ui.loading.hidden = false;
  ui.error.hidden = true;
  const session = await requestApi('GET', paths.session);
  if (session.status !== 200 || !session.data) {
    ui.loading.hidden = true;
    ui.errorText.textContent = describeFailure(session);
    ui.error.hidden = false;
    return;
  }
  const isOwner = Boolean(session.data.owner);
  ui.demo.hidden = isOwner;
  ui.start.hidden = false;
  ui.startFieldset.disabled = !isOwner;
  ui.ownerOnlyNote.hidden = isOwner;

  if (isOwner) {
    const current = await requestApi('GET', paths.currentAttempt);
    if (current.status === 200 && current.data?.attemptId) {
      showResume('owner', current.data);
    } else if (current.status === 204) {
      clearExamFlag();
    }
  }
  if (!resumable) {
    const demo = readDemoState();
    if (demo && Date.parse(demo.view.deadlineAt) > Date.now() + (demo.clockOffsetMs ?? 0)) showResume('demo', demo.view);
  }
  ui.loading.hidden = true;
}

/**
 * @param {'owner' | 'demo'} kind
 * @param {any} view
 */
function showResume(kind, view) {
  resumable = { kind, attemptId: String(view.attemptId) };
  const count = Array.isArray(view.questions) ? view.questions.length : 0;
  const started = view.startedAt ? formatDateTime(view.startedAt) : 'earlier';
  ui.resumeText.textContent = `${labelForKind(view.kind)} test, ${count} questions, started ${started}. The timer keeps running while you are away.`;
  ui.resumeLink.href = kind === 'demo' ? '/test?demo=1' : '/test';
  ui.resume.hidden = false;
}

async function abandon() {
  if (!resumable) return;
  ui.abandon.disabled = true;
  showError(ui.resumeError, '');
  if (resumable.kind === 'demo') {
    clearDemoState();
  } else {
    const result = await requestApi('POST', paths.abandon(resumable.attemptId));
    if (result.status !== 204 && result.status !== 200) {
      ui.abandon.disabled = false;
      showError(ui.resumeError, describeFailure(result));
      return;
    }
    clearExamFlag();
  }
  resumable = null;
  ui.abandon.disabled = false;
  ui.resume.hidden = true;
}

/**
 * Sends the start request and opens the test.
 * @param {Record<string, unknown>} body
 * @param {HTMLButtonElement} button
 * @param {HTMLElement} errorNode
 */
async function startAttempt(body, button, errorNode) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Starting';
  showError(errorNode, '');
  const result = await requestApi('POST', paths.attempts, body);
  if (result.status === 200 || result.status === 201) {
    const view = result.data;
    if (body.kind === 'demo') {
      const offset = Date.parse(view.serverNow) - Date.now();
      saveDemoState({ view, clockOffsetMs: Number.isFinite(offset) ? offset : 0, answers: {} });
      window.location.assign('/test?demo=1');
    } else {
      window.location.assign('/test');
    }
    return;
  }
  button.disabled = false;
  button.textContent = label;
  if (result.status === 409) {
    showError(errorNode, 'You already have a test in progress. Resume it or abandon it first.');
    const current = await requestApi('GET', paths.currentAttempt);
    if (current.status === 200 && current.data?.attemptId) showResume('owner', current.data);
    ui.resume.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (result.status === 401) {
    showError(errorNode, 'This test needs owner mode. Unlock it on the Owner mode page, or take the demo test.');
    return;
  }
  showError(errorNode, describeFailure(result));
}

/**
 * Reads and checks a count input; shows the field error when invalid.
 * @param {HTMLFormElement} form
 * @returns {number | null}
 */
function readCount(form) {
  const input = /** @type {HTMLInputElement | null} */ (form.querySelector('input[name="count"]'));
  if (!input) return null;
  const errorNode = /** @type {HTMLElement} */ (form.querySelector(`#${input.id}-error`));
  const value = Number(input.value);
  const isValid = Number.isInteger(value) && value >= CUSTOM_MIN && value <= CUSTOM_MAX;
  input.setAttribute('aria-invalid', String(!isValid));
  showError(errorNode, isValid ? '' : `Enter a whole number from ${CUSTOM_MIN} to ${CUSTOM_MAX}.`);
  return isValid ? value : null;
}

/**
 * @param {SubmitEvent} event
 */
function handleStartSubmit(event) {
  event.preventDefault();
  const form = /** @type {HTMLFormElement} */ (event.currentTarget);
  const kind = form.dataset.kind ?? '';
  const button = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
  const errorNode = /** @type {HTMLElement} */ (form.querySelector('[data-form-error]'));
  const data = new FormData(form);
  /** @type {Record<string, unknown>} */
  const body = { kind, hintRound: Number(data.get('hintRound')) };
  /** @type {HTMLElement | null} */
  let firstInvalid = null;

  if (kind === 'custom' || kind === 'weak' || kind === 'review') {
    const count = readCount(form);
    if (count === null) firstInvalid = form.querySelector('input[name="count"]');
    else body.count = count;
  }
  if (kind === 'custom') {
    const areas = data.getAll('areas').map(String);
    const areasError = byId('custom-areas-error');
    showError(areasError, areas.length ? '' : 'Choose at least one content area.');
    if (!areas.length) firstInvalid ??= form.querySelector('input[name="areas"]');
    body.areas = areas;
  }
  if (kind === 'review') body.reviewOf = String(data.get('reviewOf') ?? 'missed');

  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }
  void startAttempt(body, button, errorNode);
}

function bindEvents() {
  ui.retry.addEventListener('click', () => void load());
  ui.abandon.addEventListener('click', () => void abandon());
  ui.demoStart.addEventListener('click', () => {
    if (resumable?.kind === 'demo') {
      window.location.assign('/test?demo=1');
      return;
    }
    void startAttempt({ kind: 'demo' }, ui.demoStart, ui.demoError);
  });
  for (const form of document.querySelectorAll('form.start-card')) {
    form.addEventListener('submit', (event) => handleStartSubmit(/** @type {SubmitEvent} */ (event)));
    // Fields are checked on submit; after an error they re-check as the person types,
    // so the message clears without shifting the layout under a pending click.
    const count = form.querySelector('input[name="count"]');
    count?.addEventListener('input', () => {
      if (count.getAttribute('aria-invalid') === 'true') readCount(/** @type {HTMLFormElement} */ (form));
    });
    for (const box of form.querySelectorAll('input[name="areas"]')) {
      box.addEventListener('change', () => {
        const areasError = byId('custom-areas-error');
        if (!areasError.hidden && form.querySelector('input[name="areas"]:checked')) showError(areasError, '');
      });
    }
  }
}

bindEvents();
void load();
