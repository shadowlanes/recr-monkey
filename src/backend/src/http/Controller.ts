import express, { type Request, type RequestHandler, type Response } from 'express';
import { ServiceError } from '../services/ServiceError.ts';

/**
 * A group of routes. Subclasses register handlers on `router` in their
 * constructor; `respond` wraps a handler in the `{ data, error }` envelope.
 */
export abstract class Controller {
  readonly router = express.Router();

  /**
   * Sends `{ data, error: null }` with whatever the action returns. A
   * ServiceError becomes its status and message; anything else is logged and
   * reported as `fallback` with a 500.
   */
  protected respond(fallback: string, action: (req: Request) => Promise<unknown>): RequestHandler {
    return async (req, res) => {
      try {
        res.json({ data: await action(req), error: null });
      } catch (error) {
        this.fail(req, res, error, fallback);
      }
    };
  }

  protected fail(req: Request, res: Response, error: unknown, fallback: string): void {
    if (error instanceof ServiceError) {
      res.status(error.status).json({ data: null, error: { message: error.message } });
      return;
    }
    req.log.error({ err: error }, fallback);
    res.status(500).json({ data: null, error: { message: fallback } });
  }

  /** The signed-in user. Only valid behind an AuthMiddleware guard. */
  protected userId(req: Request): string {
    const userId = req.principal?.userId;
    if (!userId) throw new Error('Route is missing an auth guard');
    return userId;
  }

  /** A named route parameter (`/:id`). */
  protected param(req: Request, name: string): string {
    return this.text(req.params[name]);
  }

  /** A query or body value as a string; arrays and objects become ''. */
  protected text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }
}
