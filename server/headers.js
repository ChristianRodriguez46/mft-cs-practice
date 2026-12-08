/**
 * Security headers, defined once. Express sends them on API responses, and
 * vercel.json carries the same list for the static pages that Vercel's CDN
 * serves without passing through Express. A test keeps the two in step.
 */

/** @type {string} */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** @type {ReadonlyArray<{ key: string, value: string }>} */
export const SECURITY_HEADERS = Object.freeze([
  { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]);

/**
 * Express middleware that sets every security header.
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function securityHeaders(_req, res, next) {
  for (const { key, value } of SECURITY_HEADERS) res.setHeader(key, value);
  next();
}
