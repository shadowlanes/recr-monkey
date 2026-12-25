import type { Request as ExpressRequest, RequestHandler, Response as ExpressResponse } from 'express';
import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from '../../auth/AuthFactory.ts';
import { Controller } from '../Controller.ts';

type FetchHandler = (request: Request) => Promise<Response>;

/**
 * OAuth discovery documents at the origin root, where MCP clients look for
 * them (sometimes with a path appended, RFC 8414 / RFC 9728), rather than
 * under /api/auth where better-auth serves its endpoints.
 */
export class DiscoveryController extends Controller {
  readonly #apiUrl: string;

  constructor(auth: Auth, apiUrl: string, cors: RequestHandler) {
    super();
    this.#apiUrl = apiUrl;
    this.router.get(
      ['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/*path'],
      cors,
      this.#adapt(oauthProviderAuthServerMetadata(auth)),
    );
    // The MCP plugin answers protected-resource metadata itself, at the root
    // path, from inside the better-auth handler.
    this.router.get(
      ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/*path'],
      cors,
      this.#adapt((request) => auth.handler(request)),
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
        req.log.error({ err: error }, 'OAuth discovery failed');
        res.status(500).json({ error: 'server_error' });
      }
    };
  }
}
