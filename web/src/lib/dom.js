/**
 * DOM helpers. Text from the API is only ever set with textContent;
 * nothing here writes HTML strings.
 */

/**
 * Creates an element with attributes and children.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, string | number | boolean | null | undefined>} [attrs]
 *        `class`, `text` (textContent) and plain attributes; false/null/undefined are skipped.
 * @param {Array<Node | string | null | undefined | false>} [children]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function createEl(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (name === 'text') node.textContent = String(value);
    else if (name === 'class') node.className = String(value);
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  appendChildren(node, children);
  return node;
}

/**
 * @param {Node} parent
 * @param {Array<Node | string | null | undefined | false>} children
 */
export function appendChildren(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

/**
 * Renders text that may contain `inline code` spans as text nodes and
 * <code> elements. An unmatched backtick is kept as a literal character.
 * @param {string} text
 * @returns {DocumentFragment}
 */
export function renderInlineText(text) {
  const fragment = document.createDocumentFragment();
  const parts = String(text ?? '').split('`');
  const hasUnmatched = parts.length % 2 === 0;
  parts.forEach((part, index) => {
    const isCode = index % 2 === 1 && !(hasUnmatched && index === parts.length - 1);
    if (isCode) {
      fragment.appendChild(createEl('code', { class: 'ic', text: part }));
    } else {
      const prefix = hasUnmatched && index === parts.length - 1 && index > 0 ? '`' : '';
      if (prefix || part) fragment.appendChild(document.createTextNode(prefix + part));
    }
  });
  return fragment;
}

/**
 * Element whose content is text with inline code.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} text
 * @param {string} [className]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function createRichEl(tag, text, className) {
  const node = createEl(tag, { class: className });
  node.appendChild(renderInlineText(text));
  return node;
}

/**
 * Removes every child of a node.
 * @param {Element} node
 */
export function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/**
 * Finds a required element by id.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function byId(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node;
}

/** Monotonic id counter for aria relationships. */
let nextId = 0;
/**
 * @param {string} prefix
 * @returns {string}
 */
export function makeId(prefix) {
  nextId += 1;
  return `${prefix}-${nextId}`;
}

/** SVG namespace, for small charts. */
export const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * True when a keyboard event comes from a place that types text,
 * so page shortcuts must leave it alone.
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['radio', 'checkbox', 'button', 'submit', 'reset'].includes(target.type);
  }
  return false;
}
