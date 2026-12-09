/**
 * Renders the read-only body of a question (group exhibit, stem, code,
 * tables, figures, I/II/III statements). Used by the test and review pages.
 * Every API string goes through textContent.
 */
import { createEl, createRichEl, makeId } from './dom.js';

/** Display names for code languages. */
const LANGUAGE_LABELS = Object.freeze({
  pseudocode: 'Pseudocode',
  python: 'Python',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  javascript: 'JavaScript',
  sql: 'SQL',
});

const ROMAN_NUMERALS = Object.freeze(['I', 'II', 'III', 'IV', 'V', 'VI']);

/**
 * @typedef {object} PublicQuestion
 * @property {number} pos
 * @property {string} id
 * @property {string} content_area
 * @property {string} format
 * @property {string} stem
 * @property {string} code
 * @property {string} code_lang
 * @property {boolean} code_line_numbers
 * @property {{ rows: string[][], caption?: string }[]} tables
 * @property {{ url: string, caption: string }[]} figures
 * @property {string[]} statements
 * @property {{ id: string, intro: string, first_pos: number, last_pos: number } | null} group
 * @property {{ letter: string, text: string }[]} options
 */

/**
 * Code block: language label, optional line-number gutter, horizontal scroll.
 * The gutter is a separate aria-hidden element, so copying never copies numbers.
 * @param {string} code
 * @param {string} language
 * @param {boolean} showLineNumbers
 * @returns {HTMLElement}
 */
export function renderCodeBlock(code, language, showLineNumbers) {
  const label = /** @type {Record<string, string>} */ (LANGUAGE_LABELS)[language] ?? 'Code';
  const labelId = makeId('code-label');
  const lines = String(code).replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const pre = createEl('pre', {
    class: showLineNumbers ? 'code-block__pre has-lines' : 'code-block__pre',
    tabindex: 0,
    'aria-labelledby': labelId,
  });
  if (showLineNumbers) {
    const gutter = createEl('span', { class: 'code-block__gutter', 'aria-hidden': 'true' });
    gutter.textContent = lines.map((_line, index) => String(index + 1)).join('\n');
    pre.appendChild(gutter);
  }
  pre.appendChild(createEl('code', { class: 'code-block__code', text: lines.join('\n') }));
  return createEl('figure', { class: 'code-block' }, [
    createEl('figcaption', { class: 'code-block__lang', id: labelId, text: `${label} code` }),
    pre,
  ]);
}

/**
 * Data table in its own scroll region, labeled by its caption.
 * The first row is the header row.
 * @param {{ rows: string[][], caption?: string }} table
 * @param {string} fallbackCaption
 * @returns {HTMLElement}
 */
export function renderDataTable(table, fallbackCaption) {
  const rows = Array.isArray(table?.rows) ? table.rows : [];
  const captionText = table?.caption || fallbackCaption;
  const captionId = makeId('table-caption');
  const tableEl = createEl('table', { class: 'data-table' }, [createRichEl('caption', captionText)]);
  tableEl.querySelector('caption')?.setAttribute('id', captionId);
  if (rows.length) {
    const headRow = createEl('tr');
    for (const cell of rows[0]) headRow.appendChild(createRichEl('th', cell));
    headRow.querySelectorAll('th').forEach((th) => th.setAttribute('scope', 'col'));
    tableEl.appendChild(createEl('thead', {}, [headRow]));
    const body = createEl('tbody');
    for (const row of rows.slice(1)) {
      const tr = createEl('tr');
      for (const cell of row) tr.appendChild(createRichEl('td', cell));
      body.appendChild(tr);
    }
    tableEl.appendChild(body);
  }
  return createEl('div', { class: 'table-wrap', role: 'region', tabindex: 0, 'aria-labelledby': captionId }, [tableEl]);
}

/**
 * Figure with its caption as alt text and as a visible caption, plus a link
 * to the full-size image for zooming on small screens.
 * @param {{ url: string, caption: string }} figure
 * @returns {HTMLElement}
 */
export function renderFigure(figure) {
  const caption = figure?.caption || 'Figure for this question.';
  const url = typeof figure?.url === 'string' && figure.url.startsWith('/') ? figure.url : '';
  const img = createEl('img', { src: url, alt: caption, class: 'q-figure__img', loading: 'eager', decoding: 'async', 'data-state': 'loading' });
  const failed = createEl('p', { class: 'q-figure__failed', role: 'status', hidden: true, text: 'This figure did not load. Reload the page to try again.' });
  const markFailed = () => {
    img.dataset.state = 'failed';
    img.hidden = true;
    failed.hidden = false;
  };
  img.addEventListener('load', () => {
    if (img.naturalWidth === 0) markFailed();
    else img.dataset.state = 'loaded';
  });
  img.addEventListener('error', markFailed);
  if (!url) markFailed();
  return createEl('figure', { class: 'q-figure' }, [
    img,
    failed,
    createEl('figcaption', { class: 'q-figure__caption' }, [
      createRichEl('span', caption),
      ' ',
      url ? createEl('a', { href: url, target: '_blank', rel: 'noopener', class: 'q-figure__zoom', text: 'Open full size' }) : null,
    ]),
  ]);
}

/**
 * I, II, III statements as an ordered list with a fixed numeral column.
 * @param {string[]} statements
 * @returns {HTMLElement}
 */
export function renderStatements(statements) {
  const list = createEl('ol', { class: 'statements' });
  statements.forEach((statement, index) => {
    const numeral = ROMAN_NUMERALS[index] ?? String(index + 1);
    list.appendChild(
      createEl('li', {}, [
        createEl('span', { class: 'statements__numeral', text: `${numeral}.` }),
        createRichEl('span', statement),
      ]),
    );
  });
  return list;
}

/**
 * Lede for a question group, numbered for display (1-based).
 * @param {{ first_pos: number, last_pos: number }} group
 * @returns {string}
 */
export function groupLede(group) {
  const first = Number(group.first_pos) + 1;
  const last = Number(group.last_pos) + 1;
  return first === last ? `Question ${first} is based on the following.` : `Questions ${first} to ${last} are based on the following.`;
}

/**
 * Builds the question body (everything except the options).
 * @param {PublicQuestion} question
 * @param {{ stemId?: string }} [options]
 * @returns {DocumentFragment}
 */
export function renderQuestionBody(question, options = {}) {
  const fragment = document.createDocumentFragment();
  const tables = Array.isArray(question.tables) ? question.tables : [];
  const figures = Array.isArray(question.figures) ? question.figures : [];
  const statements = Array.isArray(question.statements) ? question.statements : [];
  const exhibit = [
    ...tables.map((table, index) => renderDataTable(table, tables.length > 1 ? `Table ${index + 1}` : 'Table')),
    ...figures.map((figure) => renderFigure(figure)),
  ];

  if (question.group) {
    const box = createEl('section', { class: 'group-exhibit', 'aria-label': 'Shared information for this group of questions' }, [
      createEl('p', { class: 'group-exhibit__lede', text: groupLede(question.group) }),
      question.group.intro ? createRichEl('p', question.group.intro, 'group-exhibit__intro') : null,
      ...exhibit,
    ]);
    fragment.appendChild(box);
  }

  const stem = createRichEl('p', question.stem, 'q-stem');
  if (options.stemId) stem.id = options.stemId;
  fragment.appendChild(stem);

  if (question.code) fragment.appendChild(renderCodeBlock(question.code, question.code_lang, Boolean(question.code_line_numbers)));
  if (!question.group) for (const node of exhibit) fragment.appendChild(node);
  if (statements.length) fragment.appendChild(renderStatements(statements));
  return fragment;
}

/** Side of the small canvas a figure is drawn into to check for blank images. */
const BLANK_SAMPLE_SIZE = 48;
/** Channel difference that still counts as the same color (anti-aliasing noise). */
const BLANK_TOLERANCE = 8;

/**
 * True when a loaded image is one flat color, so the student sees nothing.
 * Figures are same-origin, so reading their pixels is allowed.
 * @param {HTMLImageElement} img
 * @returns {boolean}
 */
function isBlankImage(img) {
  const canvas = document.createElement('canvas');
  canvas.width = BLANK_SAMPLE_SIZE;
  canvas.height = BLANK_SAMPLE_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return false;
  try {
    context.drawImage(img, 0, 0, BLANK_SAMPLE_SIZE, BLANK_SAMPLE_SIZE);
    const { data } = context.getImageData(0, 0, BLANK_SAMPLE_SIZE, BLANK_SAMPLE_SIZE);
    for (let i = 4; i < data.length; i += 4) {
      for (let c = 0; c < 4; c += 1) {
        if (Math.abs(data[i + c] - data[c]) > BLANK_TOLERANCE) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * How each question figure inside a node looks right now, in page order:
 * loaded, blank (drawn but one flat color), failed or loading.
 * @param {ParentNode} root
 * @returns {('loaded' | 'blank' | 'failed' | 'loading')[]}
 */
export function figureStates(root) {
  return [...root.querySelectorAll('img.q-figure__img')].map((node) => {
    const img = /** @type {HTMLImageElement} */ (node);
    const state = img.dataset.state;
    if (state === 'failed') return 'failed';
    if (!img.complete) return 'loading';
    if (img.naturalWidth === 0) return 'failed';
    return isBlankImage(img) ? 'blank' : 'loaded';
  });
}
