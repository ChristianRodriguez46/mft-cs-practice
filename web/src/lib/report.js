/**
 * "Report a problem" button and dialog, shared by the test and review pages.
 * Sends the question id, the page, what the student wrote, and how each
 * figure looks right now (loaded, blank, failed, loading), so a broken
 * question can be found and fixed later. Owner mode only.
 */
import { REPORT_MESSAGE_MAX } from '../../../server/contracts.js';
import { describeFailure, paths, requestApi } from './api.js';
import { createEl, makeId } from './dom.js';
import { figureStates } from './question-view.js';
import { REPORT_KIND_LABELS } from './report-text.js';

/**
 * @typedef {object} ReportTarget
 * @property {string} questionId
 * @property {string | null} attemptId
 * @property {'test' | 'review'} page
 * @property {string} label          e.g. "Question 3", for the dialog title.
 * @property {ParentNode} root       Where the question's figures are rendered.
 */

/** @type {ReturnType<typeof buildDialog> | null} */
let dialogParts = null;
/** @type {ReportTarget | null} */
let currentTarget = null;
/** @type {HTMLElement | null} */
let returnFocus = null;

function buildDialog() {
  const titleId = makeId('report-title');
  const helpId = makeId('report-help');
  const messageId = makeId('report-message');
  const countId = makeId('report-count');
  const title = createEl('h2', { id: titleId, text: 'Report a problem' });
  const kinds = createEl('fieldset', { class: 'report-kinds' }, [createEl('legend', { text: 'What is wrong?' })]);
  for (const [value, label] of Object.entries(REPORT_KIND_LABELS)) {
    kinds.appendChild(createEl('label', { class: 'check' }, [createEl('input', { type: 'radio', name: 'report-kind', value }), label]));
  }
  const message = /** @type {HTMLTextAreaElement} */ (createEl('textarea', {
    id: messageId, class: 'input report-message', rows: 4, maxlength: REPORT_MESSAGE_MAX, 'aria-describedby': `${helpId} ${countId}`,
  }));
  const count = createEl('p', { id: countId, class: 'field-help', 'aria-live': 'polite' });
  const help = createEl('p', { id: helpId, class: 'field-help' });
  const error = createEl('p', { class: 'field-error', role: 'alert', hidden: true });
  const cancel = createEl('button', { type: 'button', class: 'btn', text: 'Cancel' });
  const send = /** @type {HTMLButtonElement} */ (createEl('button', { type: 'submit', class: 'btn btn--primary', text: 'Send report' }));
  const form = createEl('form', { method: 'dialog' }, [
    kinds,
    createEl('div', { class: 'field' }, [createEl('label', { for: messageId, text: 'What happened? (optional)' }), message, count]),
    help,
    error,
    createEl('div', { class: 'actions' }, [cancel, send]),
  ]);
  const dialog = /** @type {HTMLDialogElement} */ (createEl('dialog', { class: 'report-dialog', 'aria-labelledby': titleId }, [title, form]));
  document.body.appendChild(dialog);

  const updateCount = () => {
    count.textContent = `${message.value.length} of ${REPORT_MESSAGE_MAX} characters`;
  };
  message.addEventListener('input', updateCount);
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    returnFocus?.focus();
    returnFocus = null;
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void sendReport();
  });

  return { dialog, title, kinds, message, help, error, send, updateCount };
}

/** Sends the open report; the button that opened it reads "Report sent" afterwards. */
async function sendReport() {
  if (!dialogParts || !currentTarget) return;
  const { dialog, kinds, message, error, send } = dialogParts;
  const chosen = /** @type {HTMLInputElement | null} */ (kinds.querySelector('input:checked'));
  if (!chosen) {
    error.textContent = 'Choose what is wrong.';
    error.hidden = false;
    return;
  }
  error.hidden = true;
  send.disabled = true;
  send.textContent = 'Sending';
  const target = currentTarget;
  const result = await requestApi('POST', paths.reports, {
    questionId: target.questionId,
    attemptId: target.attemptId,
    page: target.page,
    kind: chosen.value,
    message: message.value,
    figures: figureStates(target.root),
    viewport: `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`,
  });
  send.disabled = false;
  send.textContent = 'Send report';
  if (result.status === 201) {
    const source = returnFocus;
    dialog.close();
    if (source) {
      source.textContent = 'Report sent';
      source.setAttribute('aria-live', 'polite');
    }
    return;
  }
  error.textContent = describeFailure(result);
  error.hidden = false;
}

/**
 * Opens the dialog for one question. A figure that failed or looks blank
 * preselects the figure kind.
 * @param {ReportTarget} target
 * @param {HTMLElement} opener   Focus returns here when the dialog closes.
 */
export function openReportDialog(target, opener) {
  dialogParts ??= buildDialog();
  currentTarget = target;
  returnFocus = opener;
  const { dialog, title, kinds, message, help, error, updateCount } = dialogParts;
  const figures = figureStates(target.root);
  const broken = figures.filter((state) => state === 'failed' || state === 'blank').length;
  title.textContent = `Report a problem with ${target.label.toLowerCase()}`;
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (kinds.querySelectorAll('input'))) {
    input.checked = broken > 0 && input.value === 'figure';
  }
  message.value = '';
  updateCount();
  error.hidden = true;
  const figureNote = figures.length === 0 ? '' : broken > 0
    ? ` ${figures.length === 1 ? 'The figure' : `${broken} of ${figures.length} figures`} did not show properly; that is included too.`
    : ' Whether each figure loaded is included too.';
  help.textContent = `The report includes the question id (${target.questionId}) and this page.${figureNote}`;
  dialog.showModal();
}

/**
 * The button that opens the dialog.
 * @param {() => ReportTarget} getTarget   Read when clicked, so it follows the current question.
 * @returns {HTMLButtonElement}
 */
export function createReportButton(getTarget) {
  const button = /** @type {HTMLButtonElement} */ (createEl('button', { type: 'button', class: 'btn btn--ghost report-btn', 'aria-haspopup': 'dialog', text: 'Report a problem' }));
  button.addEventListener('click', () => openReportDialog(getTarget(), button));
  return button;
}
