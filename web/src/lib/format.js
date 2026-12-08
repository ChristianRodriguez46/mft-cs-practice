/** Formatting for times, scores and dates shown in the UI. */

/**
 * Duration as M:SS, or H:MM:SS from one hour up.
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  const totalSeconds = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${ss}` : `${minutes}:${ss}`;
}

/**
 * Duration in words for screen readers and summaries, e.g. "1 hour 5 minutes".
 * @param {number} ms
 * @returns {string}
 */
export function describeDuration(ms) {
  const totalMinutes = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 60000)) : 0;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const parts = [];
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (minutes || !hours) parts.push(`${minutes} minute${minutes === 1 ? '' : 's'}`);
  return parts.join(' ');
}

/**
 * Percent with at most one decimal.
 * @param {number} correct
 * @param {number} total
 * @returns {number}
 */
export function percentOf(correct, total) {
  if (!total) return 0;
  return Math.round((correct / total) * 1000) / 10;
}

/**
 * @param {number} value
 * @returns {string}
 */
export function formatPercent(value) {
  return `${Number.isFinite(value) ? Math.round(value * 10) / 10 : 0}%`;
}

/**
 * Short local date and time.
 * @param {string} iso
 * @returns {string}
 */
export function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Display names for attempt kinds. */
export const KIND_LABELS = Object.freeze({
  full: 'Full exam',
  custom: 'Custom',
  weak: 'Weak areas',
  review: 'Review',
  topic: 'Topic practice',
  demo: 'Demo',
});

/**
 * @param {string} kind
 * @returns {string}
 */
export function labelForKind(kind) {
  return /** @type {Record<string, string>} */ (KIND_LABELS)[kind] ?? 'Practice';
}
