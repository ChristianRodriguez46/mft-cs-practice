/**
 * Debounced autosave for owner attempts. Each position keeps only its latest
 * payload; failed saves retry with exponential backoff. Status changes are
 * reported through onStatus: 'idle' | 'saving' | 'saved' | 'retrying' | 'locked'.
 */
import { paths, requestApi } from './api.js';

const DEBOUNCE_MS = 500;
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30000;

/**
 * @typedef {object} SaveItemPayload
 * @property {string | null} letter
 * @property {boolean} flagged
 * @property {boolean} guessed
 * @property {number} timeMs
 */

/**
 * @param {{ attemptId: string, onStatus: (status: string) => void, onLocked: () => void }} options
 */
export function createAutosaver({ attemptId, onStatus, onLocked }) {
  /** @type {Map<number, SaveItemPayload>} */
  const pending = new Map();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let retryDelayMs = FIRST_RETRY_MS;
  let isFlushing = false;
  let isLocked = false;

  function schedule(delayMs) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, delayMs);
  }

  /**
   * Queues the latest state of one item.
   * @param {number} pos
   * @param {SaveItemPayload} payload
   */
  function queue(pos, payload) {
    if (isLocked) return;
    pending.set(pos, { ...payload, timeMs: Math.max(0, Math.round(payload.timeMs)) });
    onStatus('saving');
    if (!isFlushing) schedule(DEBOUNCE_MS);
  }

  /**
   * Sends everything queued. Resolves true when nothing is left unsaved.
   * @returns {Promise<boolean>}
   */
  async function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (isFlushing || isLocked) return pending.size === 0;
    isFlushing = true;
    let failed = false;
    try {
      for (const [pos, payload] of [...pending]) {
        const result = await requestApi('PUT', paths.item(attemptId, pos), payload);
        if (result.status === 204 || result.status === 200) {
          if (pending.get(pos) === payload) pending.delete(pos);
        } else if (result.status === 409) {
          isLocked = true;
          pending.clear();
          onStatus('locked');
          onLocked();
          return false;
        } else if (result.status === 400 || result.status === 401 || result.status === 404) {
          // The server refused this payload; retrying would repeat the refusal.
          pending.delete(pos);
        } else {
          failed = true;
          break;
        }
      }
    } finally {
      isFlushing = false;
    }
    if (failed) {
      onStatus('retrying');
      schedule(retryDelayMs);
      retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_MS);
      return false;
    }
    retryDelayMs = FIRST_RETRY_MS;
    if (pending.size) {
      schedule(DEBOUNCE_MS);
      return false;
    }
    onStatus('saved');
    return true;
  }

  return {
    queue,
    flush,
    /** @returns {boolean} */
    hasPending: () => pending.size > 0,
  };
}
