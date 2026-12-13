import type { Request, Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { PrincipalResolver } from '../auth/PrincipalResolver.ts';
import type { Principal } from '../domain/types.ts';
import { Controller } from '../http/Controller.ts';
import type { McpServerFactory } from './McpServerFactory.ts';

/**
 * POST /mcp: stateless Streamable HTTP. A fresh server and transport per
 * request, so there is no session store and restarts lose nothing.
 * Bearer-only: cookie sessions are refused, so there is no ambient
 * credential for another site to ride on.
 */
export class McpController extends Controller {
  readonly #principals: PrincipalResolver;
  readonly #servers: McpServerFactory;
  readonly #apiUrl: string;

  constructor(principals: PrincipalResolver, servers: McpServerFactory, apiUrl: string) {
    super();
    this.#principals = principals;
    this.#servers = servers;
    this.#apiUrl = apiUrl;

    this.router.post('/', (req, res) => this.#handle(req, res));
    // Nothing to stream and no session to end on a stateless server.
    this.router.get('/', (_req, res) => this.#methodNotAllowed(res));
    this.router.delete('/', (_req, res) => this.#methodNotAllowed(res));
  }

  async #handle(req: Request, res: Response): Promise<void> {
    const principal = await this.#bearerPrincipal(req);
    if (!principal) {
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${this.#apiUrl}/.well-known/oauth-protected-resource"`,
      );
      res
        .status(401)
        .json(this.#rpcError(-32000, 'Unauthorized: send an API key or OAuth token as a Bearer token'));
      return;
    }

    const server = this.#servers.create(principal);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('MCP request failed:', error);
      if (!res.headersSent) res.status(500).json(this.#rpcError(-32603, 'Internal server error'));
    }
  }

  async #bearerPrincipal(req: Request): Promise<Principal | null> {
    try {
      const principal = await this.#principals.resolve(req.headers);
      return principal && principal.via !== 'session' ? principal : null;
    } catch (error) {
      console.error('MCP auth error:', error);
      return null;
    }
  }

  #methodNotAllowed(res: Response): void {
    res.status(405).set('Allow', 'POST').json(this.#rpcError(-32000, 'Method not allowed'));
  }

  #rpcError(code: number, message: string) {
    return { jsonrpc: '2.0' as const, id: null, error: { code, message } };
  }
}
