import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Principal } from '../domain/types.ts';
import type { PrincipalResolver } from './PrincipalResolver.ts';

declare global {
  namespace Express {
    interface Request {
      principal?: Principal;
    }
  }
}

/** Express guards that resolve the caller and put it on `req.principal`. */
export class AuthMiddleware {
  readonly #principals: PrincipalResolver;

  constructor(principals: PrincipalResolver) {
    this.#principals = principals;
  }

  /** Session cookie, API key or OAuth token. Read-only keys cannot mutate. */
  readonly requireAuth: RequestHandler = async (req, res, next) => {
    const principal = await this.#authenticate(req, res);
    if (!principal) return;
    const readOnlyMethod = req.method === 'GET' || req.method === 'HEAD';
    if (!readOnlyMethod && !principal.canWrite) {
      this.#deny(res, 403, 'This API key is read-only');
      return;
    }
    next();
  };

  /**
   * Browser session only: for managing credentials, which a key or token
   * must never be able to do for itself.
   */
  readonly requireSession: RequestHandler = async (req, res, next: NextFunction) => {
    const principal = await this.#authenticate(req, res);
    if (!principal) return;
    if (principal.via !== 'session') {
      this.#deny(res, 403, 'This action requires signing in to the web app');
      return;
    }
    next();
  };

  async #authenticate(req: Request, res: Response): Promise<Principal | null> {
    try {
      const principal = await this.#principals.resolve(req.headers);
      if (!principal) {
        this.#deny(res, 401, 'Unauthorized - Please sign in');
        return null;
      }
      req.principal = principal;
      req.log = req.log.child({ userId: principal.userId });
      return principal;
    } catch (error) {
      // Not a refusal: the caller may well be signed in.
      req.log.error({ err: error }, 'Could not check who the caller is');
      this.#deny(res, 500, 'Could not check who you are. Try again.');
      return null;
    }
  }

  #deny(res: Response, status: number, message: string): void {
    res.status(status).json({ data: null, error: { message } });
  }
}
