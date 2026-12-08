/**
 * Results page: score first, breakdown on request, then a link to the review.
 */
import { CONTENT_AREAS, INDICATORS } from '../../../server/contracts.js';
import { renderBars } from '../lib/bars.js';
import { byId, clearEl } from '../lib/dom.js';
import { formatDuration, formatPercent } from '../lib/format.js';
import { attemptQuery, loadReviewData } from '../lib/review-data.js';

const ui = {
  loading: byId('results-loading'),
  error: byId('results-error'),
  errorText: byId('results-error-text'),
  retry: byId('results-retry'),
  empty: byId('results-empty'),
  view: byId('results-view'),
  demoNote: byId('demo-note'),
  correct: byId('score-correct'),
  total: byId('score-total'),
  percent: byId('score-percent'),
  time: byId('fact-time'),
  flagged: byId('fact-flagged'),
  guessed: byId('fact-guessed'),
  hinted: byId('fact-hinted'),
  toggle: byId('breakdown-toggle'),
  breakdown: byId('breakdown'),
  areaBars: byId('area-bars'),
  indicatorBars: byId('indicator-bars'),
  reviewLink: /** @type {HTMLAnchorElement} */ (byId('review-link')),
};

async function load() {
  ui.loading.hidden = false;
  ui.error.hidden = true;
  ui.empty.hidden = true;
  const result = await loadReviewData();
  ui.loading.hidden = true;
  if (result.kind === 'error') {
    ui.errorText.textContent = result.message;
    ui.error.hidden = false;
    return;
  }
  if (result.kind === 'empty') {
    if (result.message) /** @type {HTMLElement} */ (ui.empty.querySelector('p')).textContent = result.message;
    ui.empty.hidden = false;
    return;
  }
  const { score, items, isDemo } = result.data;
  ui.demoNote.hidden = !isDemo;
  ui.correct.textContent = String(score.correct ?? 0);
  ui.total.textContent = String(score.total ?? 0);
  ui.percent.textContent = formatPercent(Number(score.percent) || 0);
  ui.time.textContent = formatDuration(Number(score.timeUsedMs) || 0);
  ui.flagged.textContent = String(items.filter((item) => item.flagged).length);
  ui.guessed.textContent = String(items.filter((item) => item.guessed).length);
  ui.hinted.textContent = String(items.filter((item) => item.hinted).length);
  ui.reviewLink.href = `/review${attemptQuery(result.data)}`;

  const byArea = new Map((Array.isArray(score.byArea) ? score.byArea : []).map((row) => [row.area, row]));
  clearEl(ui.areaBars);
  renderBars(ui.areaBars, CONTENT_AREAS.map((area) => ({ name: area, correct: byArea.get(area)?.correct ?? 0, total: byArea.get(area)?.total ?? 0 })));
  const byIndicator = new Map((Array.isArray(score.byIndicator) ? score.byIndicator : []).map((row) => [row.indicator, row]));
  clearEl(ui.indicatorBars);
  renderBars(ui.indicatorBars, Object.keys(INDICATORS).map((name) => ({ name, correct: byIndicator.get(name)?.correct ?? 0, total: byIndicator.get(name)?.total ?? 0 })));
  ui.view.hidden = false;
}

ui.toggle.addEventListener('click', () => {
  const isOpen = ui.toggle.getAttribute('aria-expanded') === 'true';
  ui.toggle.setAttribute('aria-expanded', String(!isOpen));
  ui.toggle.textContent = isOpen ? 'Show breakdown' : 'Hide breakdown';
  ui.breakdown.hidden = isOpen;
});
ui.retry.addEventListener('click', () => void load());
void load();
