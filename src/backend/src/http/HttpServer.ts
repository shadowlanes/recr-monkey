import type { Server } from 'node:http';
import express, { type ErrorRequestHandler, type Express, type RequestHandler, type Router } from 'express';
import type { Logger } from 'pino';
import type { CorsPolicy } from './CorsPolicy.ts';
import { RequestLogger } from './RequestLogger.ts';
import { SecurityHeaders } from './SecurityHeaders.ts';

export interface HttpRoutes {
  cors: CorsPolicy;
  mcp: Router;
  discovery: Router;
  openApi: Router;
  /** Present only when dev login is enabled. */
  devLogin: Router | null;
  betterAuth: RequestHandler;
  api: Record<string, Router>;
  health: Router;
}

/**
 * The Express app. Mount order is load-bearing:
 * 1. /mcp, discovery and /openapi.json get open CORS, ahead of the allowlist.
 * 2. better-auth reads the raw body (its token endpoint is form-encoded), so
 *    it is mounted before express.json().
 */
export class HttpServer {
  readonly app: Express;

  constructor(routes: HttpRoutes, logger: Logger) {
    const app = express();
    app.disable('x-powered-by');
    app.use(new RequestLogger(logger).handle);
    app.use(new SecurityHeaders().handle);
    app.use('/mcp', routes.cors.open, express.json(), routes.mcp);
    app.use(routes.discovery);
    app.use('/openapi.json', routes.cors.open, routes.openApi);

    app.use(routes.cors.byPath);

    if (routes.devLogin) {
      logger.warn('DEV_AUTH_BYPASS is ON: POST /api/auth/dev-login accepts any credentials');
      app.use('/api/auth', routes.devLogin); // must precede the better-auth catch-all
    }
    app.all('/api/auth/*splat', routes.betterAuth);

    app.use(express.json());
    for (const [path, router] of Object.entries(routes.api)) app.use(path, router);
    app.use(routes.health);
    app.use(this.#onError);
    this.app = app;
  }

  listen(port: number): Promise<Server> {
    return new Promise((resolve, reject) => {
      const server = this.app.listen(port, '0.0.0.0', (error) => (error ? reject(error) : resolve(server)));
    });
  }

  /** What fails before a controller runs: a body that is not JSON, a refused origin. */
  readonly #onError: ErrorRequestHandler = (error, req, res, _next) => {
    const status = Number(error.status) || 500;
    if (status >= 500 || res.headersSent) req.log.error({ err: error }, 'Request failed');
    // Half an answer is out: cut it off. Express would too, but prints the error as plain text.
    if (res.headersSent) return void res.destroy();
    const message = status >= 500 ? 'Something went wrong' : error.message;
    res.status(status).json({ data: null, error: { message } });
  };
}
