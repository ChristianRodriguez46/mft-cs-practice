/**
 * Small JSON client for the same-origin API under /api/v1.
 * Every call resolves (never throws) to { status, data, offline }:
 * status 0 with offline true means the request never reached the server.
 */

const API_BASE = '/api/v1';

/**
 * @typedef {object} ApiResult
 * @property {number} status      HTTP status, or 0 when the network failed.
 * @property {any} data           Parsed JSON body, or null.
 * @property {boolean} offline    True when the request could not be sent.
 */

/**
 * Sends one request to the API.
 * @param {'GET' | 'POST' | 'PUT' | 'DELETE'} method
 * @param {string} path           Path under /api/v1, starting with "/".
 * @param {unknown} [body]        Sent as JSON; writes without a body send {}.
 * @returns {Promise<ApiResult>}
 */
export async function requestApi(method, path, body) {
  /** @type {RequestInit} */
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (method !== 'GET') {
    // The API requires a JSON body on every write, even when there is nothing to send.
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body ?? {});
  }
  let response;
  try {
    response = await fetch(API_BASE + path, init);
  } catch {
    return { status: 0, data: null, offline: true };
  }
  let data = null;
  if (response.status !== 204) {
    const text = await response.text().catch(() => '');
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
  }
  return { status: response.status, data, offline: false };
}

/**
 * Plain-language message for a failed request.
 * @param {ApiResult} result
 * @returns {string}
 */
export function describeFailure(result) {
  if (result.offline) return 'You appear to be offline. Check your connection and try again.';
  if (result.status === 401) return 'This needs owner mode. Unlock it on the Owner mode page.';
  if (result.status === 403) return 'The server refused this request. Reload the page and try again.';
  if (result.status === 429) return 'Too many requests. Wait a minute and try again.';
  if (result.status >= 500) return 'The server had a problem. Try again in a moment.';
  if (result.data && typeof result.data.message === 'string') return result.data.message;
  return 'Something went wrong. Try again.';
}

/** Path helpers, so every page spells the endpoints the same way. */
export const paths = {
  session: '/session',
  attempts: '/attempts',
  currentAttempt: '/attempts/current',
  /** @param {string} id @param {number} pos */
  item: (id, pos) => `/attempts/${encodeURIComponent(id)}/items/${pos}`,
  /** @param {string} id @param {number} pos */
  itemHint: (id, pos) => `/attempts/${encodeURIComponent(id)}/items/${pos}/hint`,
  /** @param {string} id */
  submit: (id) => `/attempts/${encodeURIComponent(id)}/submit`,
  /** @param {string} id */
  abandon: (id) => `/attempts/${encodeURIComponent(id)}/abandon`,
  /** @param {string} id */
  review: (id) => `/attempts/${encodeURIComponent(id)}/review`,
  demoHint: '/demo/hint',
  demoSubmit: '/demo/submit',
  history: '/history',
  stats: '/stats',
  reports: '/reports',
  allReports: '/reports?status=all',
  /** @param {string} id */
  reportFixed: (id) => `/reports/${encodeURIComponent(id)}/fixed`,
};
