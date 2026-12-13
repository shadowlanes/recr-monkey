import cors from 'cors';
import type { RequestHandler } from 'express';

// Called by OAuth clients directly, from anywhere, without cookies. Authorize
// and consent run in the user's browser and stay on the credentialed list.
const OPEN_AUTH_PATHS = [
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/register',
  '/api/auth/oauth2/revoke',
  '/api/auth/oauth2/userinfo',
  '/api/auth/jwks',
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
