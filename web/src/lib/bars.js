/**
 * Score bars: name, "correct of total", a bar and the percent as text,
 * so the bar is never the only carrier of the value.
 */
import { createEl } from './dom.js';
import { formatPercent, percentOf } from './format.js';

/**
 * @param {HTMLElement} list
 * @param {{ name: string, correct: number, total: number }[]} rows
 */
export function renderBars(list, rows) {
  for (const row of rows) {
    const correct = Number(row.correct) || 0;
    const total = Number(row.total) || 0;
    const percent = percentOf(correct, total);
    const fill = createEl('span', { class: 'bar__fill' });
    fill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    list.appendChild(
      createEl('li', {}, [
        createEl('span', { class: 'bar__name', text: row.name }),
        createEl('span', { class: 'bar__value', text: total ? `${correct} of ${total}` : 'None in this test' }),
        createEl('span', { class: 'bar', 'aria-hidden': 'true' }, [fill]),
        createEl('span', { class: 'bar__pct', text: total ? formatPercent(percent) : '' }),
      ]),
    );
  }
}
