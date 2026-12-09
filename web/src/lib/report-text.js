/**
 * Plain-text form of problem reports, for the "Copy open reports" button on
 * the history page. No DOM here, so it can be tested in Node.
 */

/** Kinds shown in the report dialog and in copied reports. */
export const REPORT_KIND_LABELS = Object.freeze({
  figure: 'A figure or graph is missing or broken',
  display: 'Code, a table or text shows wrong',
  answer: 'The marked answer looks wrong',
  wording: 'Typo or unclear wording',
  other: 'Something else',
});

/**
 * One line describing figure states, e.g. "2 figures: 1 loaded, 1 blank".
 * @param {unknown} figures
 * @returns {string}
 */
export function describeFigures(figures) {
  const list = Array.isArray(figures) ? figures.map(String) : [];
  if (!list.length) return 'no figures';
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const state of list) counts.set(state, (counts.get(state) ?? 0) + 1);
  const parts = [...counts].map(([state, n]) => `${n} ${state}`);
  return `${list.length} ${list.length === 1 ? 'figure' : 'figures'}: ${parts.join(', ')}`;
}

/**
 * @param {any} report   One entry from GET /api/v1/reports.
 * @param {number} index
 * @returns {string}
 */
function reportBlock(report, index) {
  const kind = /** @type {Record<string, string>} */ (REPORT_KIND_LABELS)[report.kind] ?? String(report.kind);
  const question = report.question ?? null;
  const lines = [
    `${index + 1}. ${report.questionId} — ${kind}`,
    `   Reported: ${report.createdAt} on the ${report.page} page${report.viewport ? `, window ${report.viewport}` : ''}`,
  ];
  if (question) {
    lines.push(`   Question: ${question.topic} (${question.source})`);
    lines.push(`   Stem: ${String(question.stem).replace(/\s+/g, ' ')}`);
    if (Array.isArray(question.figureFiles) && question.figureFiles.length) lines.push(`   Figure files: ${question.figureFiles.join(', ')}`);
  } else {
    lines.push('   Question: not found in the current bank');
  }
  lines.push(`   Figures when reported: ${describeFigures(report.figures)}`);
  lines.push(`   Note: ${report.message ? String(report.message).replace(/\r?\n/g, '\n         ') : '(none)'}`);
  if (report.attemptId) lines.push(`   Attempt: ${report.attemptId}`);
  lines.push(`   Report id: ${report.id}`);
  return lines.join('\n');
}

/**
 * The whole list as text to paste into a chat or an issue.
 * @param {any[]} reports
 * @param {Date} [now]
 * @returns {string}
 */
export function formatReportsForCopy(reports, now = new Date()) {
  const header = `MFT CS practice: ${reports.length} open problem ${reports.length === 1 ? 'report' : 'reports'} (copied ${now.toISOString()})`;
  return [header, '', ...reports.map((report, index) => reportBlock(report, index)).join('\n\n').split('\n')].join('\n');
}
