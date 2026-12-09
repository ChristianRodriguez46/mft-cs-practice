/**
 * Review page: every question with your answer, the correct answer, the hint,
 * explanation steps, key idea and trap; filters; "Practice this topic".
 */
import { describeFailure, paths, requestApi } from '../lib/api.js';
import { SVG_NS, byId, clearEl, createEl, createRichEl } from '../lib/dom.js';
import { formatDuration, formatPercent } from '../lib/format.js';
import { renderQuestionBody } from '../lib/question-view.js';
import { createReportButton } from '../lib/report.js';
import { attemptQuery, loadReviewData } from '../lib/review-data.js';

const FILTERS = /** @type {const} */ ([
  { key: 'all', label: 'All', test: () => true },
  { key: 'missed', label: 'Missed', test: (/** @type {any} */ item) => !item.isCorrect },
  { key: 'flagged', label: 'Flagged', test: (/** @type {any} */ item) => Boolean(item.flagged) },
  { key: 'guessed', label: 'Guessed', test: (/** @type {any} */ item) => Boolean(item.guessed) },
  { key: 'hinted', label: 'Hinted', test: (/** @type {any} */ item) => Boolean(item.hinted) },
]);

const ui = {
  loading: byId('review-loading'),
  error: byId('review-error'),
  errorText: byId('review-error-text'),
  retry: byId('review-retry'),
  empty: byId('review-empty'),
  emptyText: byId('review-empty-text'),
  view: byId('review-view'),
  score: byId('review-score'),
  resultsLink: /** @type {HTMLAnchorElement} */ (byId('results-link')),
  filters: byId('filters'),
  filterStatus: byId('filter-status'),
  list: byId('review-list'),
  filterEmpty: byId('filter-empty'),
};

/** @type {{ items: any[], hintRound: number | null, isDemo: boolean, attemptId: string | null }} */
const state = { items: [], hintRound: null, isDemo: false, attemptId: null };

/**
 * Small check or cross icon next to the verdict word.
 * @param {'correct' | 'wrong' | 'blank'} kind
 * @returns {SVGSVGElement}
 */
function verdictIcon(kind) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', kind === 'correct' ? 'M5 12l5 5 9-10' : kind === 'wrong' ? 'M6 6l12 12M18 6L6 18' : 'M6 12h12');
  svg.appendChild(path);
  return svg;
}

/**
 * @param {any} item ReviewItem
 * @returns {HTMLElement}
 */
function renderVerdict(item) {
  const kind = item.isCorrect ? 'correct' : item.yourLetter ? 'wrong' : 'blank';
  const word = kind === 'correct' ? 'Correct' : kind === 'wrong' ? 'Wrong' : 'Not answered';
  return createEl('span', { class: `verdict verdict--${kind}` }, [verdictIcon(kind), word]);
}

/**
 * @param {any} item ReviewItem
 * @returns {HTMLElement}
 */
function renderOptions(item) {
  const notes = new Map((Array.isArray(item.optionNotes) ? item.optionNotes : []).map((/** @type {any} */ note) => [note.letter, note.whyWrong]));
  const list = createEl('ol', { class: 'review-options', 'aria-label': 'Answer choices' });
  for (const option of item.question?.options ?? []) {
    const isCorrect = option.letter === item.correctLetter;
    const isYours = option.letter === item.yourLetter;
    const classes = ['review-option'];
    if (isCorrect) classes.push('is-correct');
    if (isYours && !isCorrect) classes.push('is-chosen-wrong');
    const marks = [];
    if (isYours) marks.push(createEl('span', { class: isCorrect ? 'mark-correct' : 'mark-wrong', text: 'Your answer' }));
    if (isCorrect) marks.push(createEl('span', { class: 'mark-correct', text: 'Correct answer' }));
    const whyWrong = notes.get(option.letter);
    list.appendChild(
      createEl('li', { class: classes.join(' ') }, [
        createEl('span', { class: 'option__letter', text: option.letter }),
        createEl('div', { class: 'review-option__body' }, [
          createRichEl('span', option.text),
          marks.length ? createEl('div', { class: 'review-option__marks' }, marks) : null,
        ]),
        whyWrong && !isCorrect ? createRichEl('p', `Why not: ${whyWrong}`, 'review-option__why') : null,
      ]),
    );
  }
  return list;
}

/**
 * @param {string} title
 * @param {Node} content
 * @returns {HTMLElement}
 */
function renderSection(title, content) {
  return createEl('section', { class: 'review-section' }, [createEl('h3', { text: title }), content]);
}

/**
 * @param {any} item ReviewItem
 * @param {number} index
 * @returns {HTMLElement}
 */
function renderItem(item, index) {
  const question = item.question ?? {};
  const headingId = `review-q-${index + 1}`;
  const tags = [];
  if (item.flagged) tags.push('Flagged');
  if (item.guessed) tags.push('Guess');
  if (item.hinted) tags.push('Hint used');

  const article = createEl('article', { class: 'review-item', 'aria-labelledby': headingId }, [
    createEl('div', { class: 'review-item__head' }, [
      createEl('h2', { id: headingId, text: `Question ${index + 1}` }),
      renderVerdict(item),
      tags.length ? createEl('ul', { class: 'tags', 'aria-label': 'Marks' }, tags.map((tag) => createEl('li', { class: 'tag', text: tag }))) : null,
    ]),
    createEl('p', {
      class: 'review-item__meta',
      text: `${question.content_area ?? 'Unknown area'} · Time spent ${formatDuration(Number(item.timeMs) || 0)} · ${item.yourLetter ? `You chose ${item.yourLetter}` : 'No answer'}, correct is ${item.correctLetter}`,
    }),
  ]);
  article.appendChild(renderQuestionBody(question));
  article.appendChild(renderOptions(item));

  if (item.hint) {
    const hintTitle = state.hintRound === 3 ? 'Ask yourself first' : 'Hint';
    article.appendChild(createEl('div', { class: 'hint-box' }, [createEl('p', { class: 'hint-box__title', text: hintTitle }), createRichEl('p', item.hint)]));
  }
  const steps = Array.isArray(item.explanation) ? item.explanation : [];
  if (steps.length) {
    article.appendChild(renderSection('Explanation', createEl('ol', {}, steps.map((/** @type {string} */ step) => createRichEl('li', step)))));
  }
  if (item.keyIdea) article.appendChild(renderSection('Key idea', createRichEl('p', item.keyIdea)));
  if (item.trap) article.appendChild(renderSection('Trap', createRichEl('p', item.trap)));

  const status = createEl('p', { class: 'status-line', role: 'status' });
  const practice = createEl('button', { type: 'button', class: 'btn', text: 'Practice this topic' });
  if (state.isDemo) {
    practice.disabled = true;
    status.textContent = 'Topic practice needs owner mode.';
  } else {
    practice.addEventListener('click', () => void practiceTopic(String(question.id), practice, status));
  }
  const report = state.isDemo ? null : createReportButton(() => ({
    questionId: String(question.id), attemptId: state.attemptId, page: 'review', label: `Question ${index + 1}`, root: article,
  }));
  article.appendChild(createEl('div', { class: 'review-item__actions' }, [practice, report, status]));
  return createEl('li', {}, [article]);
}

/**
 * Starts a short test on the topic of one question.
 * @param {string} questionId
 * @param {HTMLButtonElement} button
 * @param {HTMLElement} status
 */
async function practiceTopic(questionId, button, status) {
  button.disabled = true;
  status.textContent = 'Starting a topic test.';
  const result = await requestApi('POST', paths.attempts, { kind: 'topic', topicOf: questionId });
  if (result.status === 200 || result.status === 201) {
    window.location.assign('/test');
    return;
  }
  button.disabled = false;
  if (result.status === 409) {
    clearEl(status);
    status.append('You already have a test in progress. ', createEl('a', { href: '/test', text: 'Resume it' }), ' or abandon it on the practice page first.');
  } else {
    status.textContent = describeFailure(result);
  }
}

/** @param {string} key */
function applyFilter(key) {
  const filter = FILTERS.find((candidate) => candidate.key === key) ?? FILTERS[0];
  let shown = 0;
  ui.list.querySelectorAll(':scope > li').forEach((node, index) => {
    const isShown = filter.test(state.items[index]);
    /** @type {HTMLElement} */ (node).hidden = !isShown;
    if (isShown) shown += 1;
  });
  ui.filterStatus.textContent = `Showing ${shown} of ${state.items.length} questions`;
  ui.filterEmpty.hidden = shown > 0;
}

function renderFilters() {
  clearEl(ui.filters);
  for (const filter of FILTERS) {
    const count = state.items.filter(filter.test).length;
    const input = createEl('input', { type: 'radio', name: 'filter', value: filter.key });
    input.checked = filter.key === 'all';
    input.addEventListener('change', () => applyFilter(filter.key));
    ui.filters.appendChild(createEl('label', { class: 'filter-chip' }, [input, `${filter.label} (${count})`]));
  }
}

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
    if (result.message) ui.emptyText.textContent = result.message;
    ui.empty.hidden = false;
    return;
  }
  const { score, items, hintRound, isDemo } = result.data;
  state.items = items;
  state.hintRound = hintRound;
  state.isDemo = isDemo;
  state.attemptId = isDemo ? null : result.data.attemptId;
  ui.score.textContent = `${score.correct ?? 0} of ${score.total ?? 0} correct (${formatPercent(Number(score.percent) || 0)}).`;
  ui.resultsLink.href = `/results${attemptQuery(result.data)}`;
  clearEl(ui.list);
  items.forEach((item, index) => ui.list.appendChild(renderItem(item, index)));
  renderFilters();
  applyFilter('all');
  ui.view.hidden = false;
}

ui.retry.addEventListener('click', () => void load());
void load();
