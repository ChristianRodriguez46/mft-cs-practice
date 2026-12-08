/**
 * Security primitives for the API: the owner session cookie, passcode
 * comparison, client IP hashing, the encrypted demo token, and the
 * request guards that protect state-changing routes.
 */
import {
  createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual,
} from 'node:crypto';
import { DEADLINE_GRACE_MS, QUESTION_ID, TEST_DURATION_MS } from './contracts.js';

export const SESSION_COOKIE = 'mft_session';
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** Tolerated clock difference between instances when checking issue times. */
const CLOCK_SKEW_MS = 60 * 1000;
export const DEMO_TOKEN_MAX_AGE_MS = TEST_DURATION_MS + DEADLINE_GRACE_MS;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_FAILURE_LIMIT = 5;

const DEMO_TOKEN_VERSION = 1;
const DEMO_TOKEN_AAD = Buffer.from('mft-demo-token-v1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_DEMO_TOKEN_CHARS = 3000;
const OPTION_ID = /^o\d{1,2}$/;
const SESSION_VALUE = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/;
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * The selection a demo attempt carries in its token.
 * @typedef {object} DemoPayload
 * @property {string[]} questionIds
 * @property {string[][]} shownOptions   Option ids in display order, per question.
 * @property {number} startedAt          ms since epoch.
 * @property {import('./contracts.js').HintRound} hintRound
 */

/**
 * Derives an independent 32-byte key for one purpose from the session secret.
 * @param {string} secret
 * @param {string} label
 * @returns {Buffer}
 */
export function deriveKey(secret, label) {
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), label, 32));
}

/**
 * @param {string} text
 * @returns {Buffer}
 */
function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest();
}

/**
 * Builds the security helpers bound to one configuration.
 * @param {{ sessionSecret: string, passcode?: string }} options
 */
export function createSecurity({ sessionSecret, passcode }) {
  const sessionKey = deriveKey(sessionSecret, 'session-cookie');
  const ipKey = deriveKey(sessionSecret, 'ip-hash');
  const demoKey = deriveKey(sessionSecret, 'demo-token');
  const passcodeDigest = passcode ? sha256(passcode) : null;

  /**
   * @param {number} issuedAtMs
   * @returns {Buffer}
   */
  function sessionSignature(issuedAtMs) {
    return createHmac('sha256', sessionKey).update(['owner', String(issuedAtMs)].join('|')).digest();
  }

  return {
    /** True when an owner passcode is configured. */
    ownerModeAvailable: passcodeDigest !== null,

    /**
     * Compares a candidate passcode in constant time (both sides hashed first,
     * so the comparison does not depend on length either).
     * @param {string} candidate
     * @returns {boolean}
     */
    passcodeMatches(candidate) {
      if (!passcodeDigest) return false;
      return timingSafeEqual(sha256(candidate), passcodeDigest);
    },

    /**
     * @param {number} nowMs
     * @returns {string} cookie value
     */
    signSession(nowMs) {
      return [String(nowMs), sessionSignature(nowMs).toString('base64url')].join('.');
    },

    /**
     * @param {string | undefined} value
     * @param {number} nowMs
     * @returns {boolean}
     */
    verifySession(value, nowMs) {
      if (!passcodeDigest || typeof value !== 'string') return false;
      const match = SESSION_VALUE.exec(value);
      if (!match) return false;
      const issuedAtMs = Number(match[1]);
      const given = Buffer.from(match[2], 'base64url');
      const expected = sessionSignature(issuedAtMs);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
      return issuedAtMs <= nowMs + CLOCK_SKEW_MS && nowMs - issuedAtMs < SESSION_MAX_AGE_MS;
    },

    /**
     * Keyed hash of a client IP, so the failure log never stores raw addresses.
     * @param {string} ip
     * @returns {string}
     */
    hashIp(ip) {
      return createHmac('sha256', ipKey).update(ip).digest('base64url');
    },

    /**
     * Encrypts and authenticates a demo selection (AES-256-GCM).
     * @param {DemoPayload} payload
     * @returns {string} base64url token
     */
    sealDemoToken(payload) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv('aes-256-gcm', demoKey, iv);
      cipher.setAAD(DEMO_TOKEN_AAD);
      const plain = JSON.stringify({
        v: DEMO_TOKEN_VERSION, q: payload.questionIds, s: payload.shownOptions, t: payload.startedAt, h: payload.hintRound,
      });
      const sealed = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString('base64url');
    },

    /**
     * Decrypts a demo token and checks its shape and age.
     * @param {unknown} token
     * @param {number} nowMs
     * @returns {DemoPayload | null} null when the token is invalid, tampered or expired
     */
    openDemoToken(token, nowMs) {
      if (typeof token !== 'string' || token.length > MAX_DEMO_TOKEN_CHARS || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
      const bytes = Buffer.from(token, 'base64url');
      if (bytes.length <= IV_BYTES + TAG_BYTES) return null;
      /** @type {unknown} */
      let data;
      try {
        const decipher = createDecipheriv('aes-256-gcm', demoKey, bytes.subarray(0, IV_BYTES));
        decipher.setAAD(DEMO_TOKEN_AAD);
        decipher.setAuthTag(bytes.subarray(bytes.length - TAG_BYTES));
        const plain = Buffer.concat([decipher.update(bytes.subarray(IV_BYTES, bytes.length - TAG_BYTES)), decipher.final()]);
        data = JSON.parse(plain.toString('utf8'));
      } catch {
        return null;
      }
      const payload = toDemoPayload(data);
      if (!payload) return null;
      if (payload.startedAt > nowMs + CLOCK_SKEW_MS || nowMs - payload.startedAt > DEMO_TOKEN_MAX_AGE_MS) return null;
      return payload;
    },
  };
}

/** @typedef {ReturnType<typeof createSecurity>} Security */

/**
 * @param {unknown} data
 * @returns {DemoPayload | null}
 */
function toDemoPayload(data) {
  if (typeof data !== 'object' || data === null) return null;
  const { v, q, s, t, h } = /** @type {Record<string, unknown>} */ (data);
  if (v !== DEMO_TOKEN_VERSION || !Number.isInteger(t) || (h !== 2 && h !== 3 && h !== 4)) return null;
  if (!Array.isArray(q) || !Array.isArray(s) || q.length === 0 || q.length !== s.length) return null;
  if (!q.every((id) => typeof id === 'string' && QUESTION_ID.test(id))) return null;
  if (!s.every((ids) => Array.isArray(ids) && ids.length >= 2 && ids.length <= 5 && ids.every((id) => typeof id === 'string' && OPTION_ID.test(id)))) return null;
  return { questionIds: q, shownOptions: s, startedAt: /** @type {number} */ (t), hintRound: h };
}

/**
 * Reads one cookie from the request's Cookie header.
 * @param {import('express').Request} req
 * @param {string} name
 * @returns {string | undefined}
 */
export function readCookie(req, name) {
  const header = req.headers.cookie;
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

/**
 * Guards every state-changing request: a present Origin header must match
 * the host the request was sent to (else 403), and the body must be declared
 * as JSON (else 415). Together these stop cross-site form posts.
 * @type {import('express').RequestHandler}
 */
export function requireSameOriginJson(req, res, next) {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (origin !== undefined && !originMatchesHost(origin, req.host)) {
    res.status(403).json({ error: 'cross_origin' });
    return;
  }
  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    res.status(415).json({ error: 'unsupported_media_type' });
    return;
  }
  next();
}

/**
 * @param {string} origin
 * @param {string | undefined} host
 * @returns {boolean}
 */
function originMatchesHost(origin, host) {
  if (!host) return false;
  try {
    const url = new URL(origin);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.host === host.toLowerCase();
  } catch {
    return false;
  }
}
