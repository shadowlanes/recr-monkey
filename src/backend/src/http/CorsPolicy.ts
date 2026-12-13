import cors from 'cors';
import type { RequestHandler } from 'express';

// Token, registration and userinfo are called by OAuth clients from anywhere.
// The authorize endpoint is deliberately not opened up.
const OPEN_AUTH_PATHS = [
  '/api/auth/mcp/token',
  '/api/auth/mcp/register',
  '/api/auth/mcp/userinfo',
  '/api/auth/.well-known/',
];

/** The two CORS regimes: open bearer endpoints, and the cookie-based web API. */
export class CorsPolicy {
  /** Bearer-token endpoints for non-browser and third-party clients: any origin, never cookies. */
  readonly open: RequestHandler;
  /** The web app's API: cookies, from known origins only. */
  readonly credentialed: RequestHandler;

  constructor(webOrigins: string[]) {
    this.open = cors({
      origin: true,
      credentials: false,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Accept',
        'Mcp-Protocol-Version',
        'Mcp-Session-Id',
        'Last-Event-ID',
      ],
      exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'],
    });

    this.credentialed = cors({
      origin: (origin, callback) => {
        // No origin: curl, server-to-server.
        if (!origin || webOrigins.includes(origin)) callback(null, true);
        else callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    });
  }

  /** Open CORS for the OAuth endpoints clients call directly, credentialed for the rest. */
  readonly byPath: RequestHandler = (req, res, next) => {
    const open = OPEN_AUTH_PATHS.some((path) => req.path.startsWith(path));
    return open ? this.open(req, res, next) : this.credentialed(req, res, next);
  };
}
