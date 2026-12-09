/**
 * History page, "Problem reports" section: lists open reports, copies them
 * as plain text, and marks a report fixed. Owner mode only.
 */
import { describeFailure, paths, requestApi } from '../lib/api.js';
import { byId, clearEl, createEl } from '../lib/dom.js';
import { formatDateTime } from '../lib/format.js';
import { REPORT_KIND_LABELS, describeFigures, formatReportsForCopy } from '../lib/report-text.js';

const ui = {
  section: byId('reports-section'),
  copy: /** @type {HTMLButtonElement} */ (byId('reports-copy')),
  status: byId('reports-status'),
  list: byId('reports-list'),
  empty: byId('reports-empty'),
};

/** @type {any[]} */
let reports = [];

/**
 * Copies text, falling back to a selected textarea where the clipboard API is missing.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = createEl('textarea', { class: 'visually-hidden', 'aria-hidden': 'true' });
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/**
 * @param {any} report
 * @returns {HTMLElement}
 */
function renderReport(report) {
  const kind = /** @type {Record<string, string>} */ (REPORT_KIND_LABELS)[report.kind] ?? String(report.kind);
  const status = createEl('span', { class: 'status-line', role: 'status' });
  const fix = /** @type {HTMLButtonElement} */ (createEl('button', { type: 'button', class: 'btn', text: 'Mark fixed' }));
  fix.setAttribute('aria-label', `Mark the report on ${report.questionId} fixed`);
  const item = createEl('li', { class: 'report-item' }, [
    createEl('p', { class: 'report-item__title' }, [createEl('strong', { text: report.questionId }), ` · ${kind}`]),
    createEl('p', { class: 'muted', text: `${formatDateTime(report.createdAt)} · ${report.page} page · ${describeFigures(report.figures)}` }),
    report.question ? createEl('p', { text: `${report.question.topic}: ${report.question.stem}` }) : null,
    report.message ? createEl('blockquote', { class: 'report-item__note', text: report.message }) : null,
    createEl('p', { class: 'actions' }, [fix, status]),
  ]);
  fix.addEventListener('click', async () => {
    fix.disabled = true;
    const result = await requestApi('POST', paths.reportFixed(String(report.id)), {});
    if (result.status === 204 || result.status === 404) {
      reports = reports.filter((other) => other.id !== report.id);
      item.remove();
      ui.status.textContent = `Marked ${report.questionId} fixed.`;
      showEmpty();
      return;
    }
    fix.disabled = false;
    status.textContent = describeFailure(result);
  });
  return item;
}

function showEmpty() {
  ui.empty.hidden = reports.length > 0;
  ui.copy.disabled = reports.length === 0;
}

/** Loads open reports; the section stays hidden if they cannot be read. */
export async function loadReports() {
  const result = await requestApi('GET', paths.reports);
  if (result.status !== 200 || !result.data || !Array.isArray(result.data.reports)) return;
  reports = result.data.reports;
  clearEl(ui.list);
  for (const report of reports) ui.list.appendChild(renderReport(report));
  showEmpty();
  ui.section.hidden = false;
}

ui.copy.addEventListener('click', async () => {
  if (!reports.length) return;
  const ok = await copyText(formatReportsForCopy(reports));
  ui.status.textContent = ok
    ? `Copied ${reports.length} ${reports.length === 1 ? 'report' : 'reports'}. Paste them wherever you need.`
    : 'Copying did not work in this browser.';
});
