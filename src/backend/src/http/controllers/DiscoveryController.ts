import type { Request as ExpressRequest, RequestHandler, Response as ExpressResponse } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { oAuthDiscoveryMetadata, oAuthProtectedResourceMetadata } from 'better-auth/plugins';
import type { Auth } from '../../auth/AuthFactory.ts';
import { Controller } from '../Controller.ts';

type FetchHandler = (request: Request) => Promise<Response>;

/**
 * OAuth discovery documents at the origin root. Clients look for them there,
 * sometimes with the resource path appended, not under /api/auth where
 * better-auth serves them.
 */
export class DiscoveryController extends Controller {
  readonly #apiUrl: string;

  constructor(auth: Auth, apiUrl: string, cors: RequestHandler) {
    super();
    this.#apiUrl = apiUrl;
    this.router.get(
      ['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/*resource'],
      cors,
      this.#adapt(oAuthDiscoveryMetadata(auth)),
    );
    this.router.get(
      ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/*resource'],
      cors,
      this.#adapt(oAuthProtectedResourceMetadata(auth)),
    );
  }

  /** Runs a fetch-style (Request → Response) handler for an Express request. */
  #adapt(handler: FetchHandler): RequestHandler {
    return async (req: ExpressRequest, res: ExpressResponse) => {
      try {
        const response = await handler(
          new Request(`${this.#apiUrl}${req.originalUrl}`, { headers: fromNodeHeaders(req.headers) }),
        );
        res.status(response.status);
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.send(await response.text());
      } catch (error) {
        console.error('OAuth discovery error:', error);
        res.status(500).json({ error: 'server_error' });
      }
    };
  }
}
