/**
 * What every route module receives from the app, plus small helpers the
 * route modules share.
 */

/**
 * @typedef {object} RouteContext
 * @property {import('../config.js').Config} config
 * @property {import('../security.js').Security} security
 * @property {() => import('../db/bank.js').BankRepository} getBank
 * @property {() => Promise<import('../db/history.js').HistoryRepository>} getHistory   Migrated and ready.
 * @property {() => import('../db/history.js').HistoryRepository} peekHistory          Opened, not migrated (health checks).
 * @property {() => number} now                                                        Server clock in ms.
 * @property {{ writes: import('express').RequestHandler, starts: import('express').RequestHandler }} limits
 */

/**
 * Lets only the owner through; visitors get 401 owner_only.
 * @type {import('express').RequestHandler}
 */
export function requireOwner(_req, res, next) {
  if (res.locals.owner === true) {
    next();
    return;
  }
  res.status(401).json({ error: 'owner_only' });
}

/**
 * @param {import('express').Response} res
 * @param {string[]} errors
 */
export function sendInvalid(res, errors) {
  res.status(400).json({ error: 'invalid_request', errors: errors.slice(0, 10) });
}

/**
 * Accepts a missing body or an empty JSON object, for actions that take no input.
 * @param {unknown} body
 * @returns {boolean}
 */
export function isEmptyBody(body) {
  return body === undefined || (typeof body === 'object' && body !== null && !Array.isArray(body) && Object.keys(body).length === 0);
}
