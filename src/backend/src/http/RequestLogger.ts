import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import type { Logger } from 'pino';

declare global {
  namespace Express {
    interface Request {
      /** Its lines carry the request's id, method and path, and the user once known. */
      log: Logger;
    }
  }
}

/**
 * Gives each request its logger, and logs the ones that were refused or
 * failed. Never the query, headers or body: they hold codes, keys and
 * payments.
 */
export class RequestLogger {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  readonly handle: RequestHandler = (req, res, next) => {
    const started = performance.now();
    const path = req.originalUrl.split('?')[0];
    req.log = this.#logger.child({ requestId: randomUUID(), method: req.method, path });
    res.on('finish', () => {
      const level = this.#level(res);
      if (!level) return;
      const durationMs = Math.round(performance.now() - started);
      req.log[level]({ status: res.statusCode, durationMs }, `${req.method} ${path} answered ${res.statusCode}`);
    });
    next();
  };

  #level({ statusCode }: Response): 'error' | 'warn' | 'info' | null {
    if (statusCode >= 500) return 'error';
    if (statusCode === 401 || statusCode === 403 || statusCode === 429) return 'warn';
    return statusCode >= 400 ? 'info' : null;
  }
}
