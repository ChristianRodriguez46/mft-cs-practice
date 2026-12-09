/**
 * History page: finished tests, per-area trend sparklines with text values,
 * time per area against the 1:49 pace, and the most-missed questions.
 * The stats shape is provisional, so every field is read defensively.
 */
import { CONTENT_AREAS, PACE_MS_PER_QUESTION } from '../../../server/contracts.js';
import { describeFailure, paths, requestApi } from '../lib/api.js';
import { SVG_NS, byId, clearEl, createEl } from '../lib/dom.js';
import { formatDateTime, formatDuration, formatPercent, labelForKind, percentOf } from '../lib/format.js';
import { loadReports } from './history-reports.js';

const MISSED_LIST_SIZE = 10;
const TREND_POINTS = 10;

const ui = {
  loading: byId('history-loading'),
  error: byId('history-error'),
  errorText: byId('history-error-text'),
  retry: byId('history-retry'),
  locked: byId('history-locked'),
  empty: byId('history-empty'),
  view: byId('history-view'),
  attemptsBody: byId('attempts-body'),
  statsError: byId('stats-error'),
  trendSection: byId('trend-section'),
  trendList: byId('trend-list'),
  paceSection: byId('pace-section'),
  paceBody: byId('pace-body'),
  missedSection: byId('missed-section'),
  missedList: byId('missed-list'),
  missedEmpty: byId('missed-empty'),
};

/**
 * @param {unknown} value
 * @returns {any[]}
 */
function asList(value) {
  return Array.isArray(value) ? value : [];
}

/** @param {any[]} attempts */
function renderAttempts(attempts) {
  clearEl(ui.attemptsBody);
  const sorted = [...attempts].sort((a, b) => Date.parse(b.submittedAt ?? b.startedAt) - Date.parse(a.submittedAt ?? a.startedAt));
  for (const attempt of sorted) {
    const correct = Number(attempt.correct) || 0;
    const total = Number(attempt.total) || 0;
    const percent = Number.isFinite(Number(attempt.percent)) ? Number(attempt.percent) : percentOf(correct, total);
    const reviewLink = createEl('a', { href: `/review?id=${encodeURIComponent(String(attempt.id))}`, text: 'Review' });
    reviewLink.setAttribute('aria-label', `Review the test from ${formatDateTime(attempt.submittedAt ?? attempt.startedAt)}`);
    ui.attemptsBody.appendChild(
      createEl('tr', {}, [
        createEl('td', { text: formatDateTime(attempt.submittedAt ?? attempt.startedAt) }),
        createEl('td', { text: labelForKind(String(attempt.kind)) }),
        createEl('td', { text: `${correct} of ${total}` }),
        createEl('td', { text: formatPercent(percent) }),
        createEl('td', { text: formatDuration(Number(attempt.timeUsedMs) || 0) }),
        createEl('td', {}, [reviewLink]),
      ]),
    );
  }
}

/**
 * Inline SVG sparkline of percents (0..100). Decorative: the values are printed next to it.
 * @param {number[]} percents
 * @returns {SVGSVGElement}
 */
function renderSparkline(percents) {
  const width = 200;
  const height = 40;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'trend__chart');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const axis = document.createElementNS(SVG_NS, 'line');
  axis.setAttribute('class', 'sparkline__axis');
  axis.setAttribute('x1', '0');
  axis.setAttribute('x2', String(width));
  axis.setAttribute('y1', String(height / 2));
  axis.setAttribute('y2', String(height / 2));
  svg.appendChild(axis);
  if (percents.length) {
    const step = percents.length > 1 ? width / (percents.length - 1) : 0;
    const points = percents.map((percent, index) => {
      const x = percents.length > 1 ? index * step : width / 2;
      const y = height - 2 - (Math.min(100, Math.max(0, percent)) / 100) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    if (points.length === 1) points.push(points[0].replace(/^[\d.]+/, String(width / 2 + 1)));
    const line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('class', 'sparkline__line');
    line.setAttribute('points', points.join(' '));
    svg.appendChild(line);
  }
  return svg;
}

/** @param {any[]} areas */
function renderTrends(areas) {
  clearEl(ui.trendList);
  const byArea = new Map(areas.map((row) => [row.area, asList(row.trend)]));
  for (const area of CONTENT_AREAS) {
    const trend = (byArea.get(area) ?? []).filter((point) => Number(point.total) > 0).slice(-TREND_POINTS);
    const percents = trend.map((point) => percentOf(Number(point.correct) || 0, Number(point.total) || 0));
    const latest = trend[trend.length - 1];
    ui.trendList.appendChild(
      createEl('li', {}, [
        createEl('span', { class: 'trend__name', text: area }),
        createEl('span', { class: 'trend__latest', text: latest ? `Latest ${formatPercent(percents[percents.length - 1])} (${latest.correct} of ${latest.total})` : 'No data yet' }),
        renderSparkline(percents),
        createEl('p', { class: 'trend__values', text: percents.length ? `By test: ${percents.map((p) => formatPercent(p)).join(', ')}` : 'Take a test that includes this area to see a trend.' }),
      ]),
    );
  }
  ui.trendSection.hidden = false;
}

/**
 * @param {any} stats
 * @returns {Map<string, number>} average ms per question by area
 */
function averageTimeByArea(stats) {
  /** @type {Map<string, number>} */
  const byArea = new Map();
  for (const row of asList(stats.timeByArea)) byArea.set(row.area, Number(row.avgMs));
  for (const row of asList(stats.areas)) {
    if (row.avgTimeMs !== null && row.avgTimeMs !== undefined) byArea.set(row.area, Number(row.avgTimeMs));
  }
  return byArea;
}

/**
 * @param {Map<string, number>} byArea
 * @param {number} paceMs
 */
function renderPace(byArea, paceMs) {
  clearEl(ui.paceBody);
  for (const area of CONTENT_AREAS) {
    const avgMs = byArea.get(area);
    const hasData = Number.isFinite(avgMs) && /** @type {number} */ (avgMs) > 0;
    const diffMs = hasData ? /** @type {number} */ (avgMs) - paceMs : 0;
    let compared = 'No data yet';
    let className = '';
    if (hasData) {
      if (Math.abs(diffMs) < 5000) compared = 'On pace';
      else if (diffMs > 0) {
        compared = `${formatDuration(diffMs)} slower`;
        className = 'pace-over';
      } else {
        compared = `${formatDuration(-diffMs)} faster`;
        className = 'pace-under';
      }
    }
    ui.paceBody.appendChild(
      createEl('tr', {}, [
        createEl('th', { scope: 'row', text: area }),
        createEl('td', { text: hasData ? formatDuration(/** @type {number} */ (avgMs)) : '–' }),
        createEl('td', { class: className, text: compared }),
      ]),
    );
  }
  ui.paceSection.hidden = false;
}

/** @param {any[]} questions */
function renderMissed(questions) {
  clearEl(ui.missedList);
  const missed = questions
    .map((q) => ({ ...q, misses: (Number(q.seen) || 0) - (Number(q.correct) || 0) }))
    .filter((q) => q.misses > 0)
    .sort((a, b) => b.misses - a.misses || (Number(a.correct) || 0) / (Number(a.seen) || 1) - (Number(b.correct) || 0) / (Number(b.seen) || 1))
    .slice(0, MISSED_LIST_SIZE);
  for (const q of missed) {
    ui.missedList.appendChild(
      createEl('li', {}, [
        createEl('span', { text: q.topic ? `${q.topic} (${q.id})` : String(q.id) }),
        ' ',
        createEl('span', { class: 'muted', text: `${q.contentArea ?? q.content_area ?? ''} · ${q.correct ?? 0} of ${q.seen ?? 0} correct` }),
      ]),
    );
  }
  ui.missedEmpty.hidden = missed.length > 0;
  ui.missedSection.hidden = false;
}

async function load() {
  ui.loading.hidden = false;
  for (const node of [ui.error, ui.locked, ui.empty, ui.view, ui.statsError]) node.hidden = true;
  const [history, stats] = await Promise.all([requestApi('GET', paths.history), requestApi('GET', paths.stats)]);
  ui.loading.hidden = true;
  if (history.status === 401) {
    ui.locked.hidden = false;
    return;
  }
  void loadReports();
  if (history.status !== 200 || !history.data) {
    ui.errorText.textContent = describeFailure(history);
    ui.error.hidden = false;
    return;
  }
  const attempts = asList(history.data.attempts);
  if (!attempts.length) {
    ui.empty.hidden = false;
    return;
  }
  renderAttempts(attempts);
  if (stats.status === 200 && stats.data) {
    renderTrends(asList(stats.data.areas));
    const paceMs = Number(stats.data.paceMsPerQuestion) || PACE_MS_PER_QUESTION;
    renderPace(averageTimeByArea(stats.data), paceMs);
    renderMissed(asList(stats.data.questions));
  } else {
    ui.statsError.hidden = false;
  }
  ui.view.hidden = false;
}

ui.retry.addEventListener('click', () => void load());
void load();
