import type { RequestHandler } from 'express';

const HEADERS = {
  // The API serves data, never pages: nothing in an answer may load, run or be framed.
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Browsers ignore this one over plain http, so local use is unaffected.
  'Strict-Transport-Security': 'max-age=31536000',
  // Answers hold payments. A route that may be cached (OAuth discovery) says so itself.
  'Cache-Control': 'no-store',
};

/** Sets the security headers on every answer, before any route can send one. */
export class SecurityHeaders {
  readonly handle: RequestHandler = (_req, res, next) => {
    res.set(HEADERS);
    next();
  };
}
