import type { Server } from 'node:http';
import express, { type Express, type RequestHandler, type Router } from 'express';
import type { CorsPolicy } from './CorsPolicy.ts';

export interface HttpRoutes {
  cors: CorsPolicy;
  mcp: Router;
  discovery: Router;
  openApi: Router;
  consentGate: RequestHandler;
  /** Present only when dev login is enabled. */
  devLogin: Router | null;
  betterAuth: RequestHandler;
  api: Record<string, Router>;
  health: Router;
}

/**
 * The Express app. Mount order is load-bearing:
 * 1. /mcp, discovery and /openapi.json get open CORS, ahead of the allowlist.
 * 2. The consent gate runs before better-auth's /mcp/authorize.
 * 3. better-auth reads the raw body (its token endpoint is form-encoded), so
 *    it is mounted before express.json().
 */
export class HttpServer {
  readonly app: Express;

  constructor(routes: HttpRoutes) {
    const app = express();
    app.use('/mcp', routes.cors.open, express.json(), routes.mcp);
    app.use(routes.discovery);
    app.use('/openapi.json', routes.cors.open, routes.openApi);

    app.use(routes.cors.byPath);

    app.all('/api/auth/mcp/authorize', routes.consentGate);
    if (routes.devLogin) {
      console.warn('⚠️  DEV_AUTH_BYPASS is ON: POST /api/auth/dev-login accepts any credentials');
      app.use('/api/auth', routes.devLogin); // must precede the better-auth catch-all
    }
    app.all('/api/auth/*splat', routes.betterAuth);

    app.use(express.json());
    for (const [path, router] of Object.entries(routes.api)) app.use(path, router);
    app.use(routes.health);
    this.app = app;
  }

  listen(port: number): Promise<Server> {
    return new Promise((resolve) => {
      const server = this.app.listen(port, '0.0.0.0', () => resolve(server));
    });
  }
}
