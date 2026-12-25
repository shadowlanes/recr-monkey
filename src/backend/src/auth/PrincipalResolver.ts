import type { IncomingHttpHeaders } from 'node:http';
import { isAPIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import type { OAuthRepository } from '../db/OAuthRepository.ts';
import type { Principal } from '../domain/types.ts';
import { KEY_PREFIX, type ApiKeyService } from '../services/ApiKeyService.ts';
import type { Auth } from './AuthFactory.ts';
import type { OAuthTokenVerifier } from './OAuthTokenVerifier.ts';

/**
 * The single place a caller is identified: a `recr_…` API key, an OAuth
 * access token, or a browser session cookie. Every protected entry point
 * (REST and MCP) goes through here.
 */
export class PrincipalResolver {
  readonly #auth: Auth;
  readonly #apiKeys: ApiKeyService;
  readonly #oauthTokens: OAuthTokenVerifier;
  readonly #oauth: OAuthRepository;

  constructor(
    auth: Auth,
    apiKeys: ApiKeyService,
    oauthTokens: OAuthTokenVerifier,
    oauth: OAuthRepository,
  ) {
    this.#auth = auth;
    this.#apiKeys = apiKeys;
    this.#oauthTokens = oauthTokens;
    this.#oauth = oauth;
  }

  async resolve(headers: IncomingHttpHeaders): Promise<Principal | null> {
    const token = this.#bearerToken(headers);

    // A request that presents a bearer credential stands or falls on it:
    // never fall back to cookies.
    if (token !== null) {
      if (!token) return null;
      return token.startsWith(KEY_PREFIX) ? this.#fromApiKey(token) : this.#fromOAuthToken(token);
    }

    const session = await this.#auth.api.getSession({ headers: fromNodeHeaders(headers) }).catch((error) => {
      if (isAPIError(error) && error.statusCode === 401) return null;
      throw error;
    });
    if (!session?.user) return null;
    return { userId: session.user.id, via: 'session', canWrite: true };
  }

  /** null: no Authorization header. '': a malformed or empty bearer. */
  #bearerToken(headers: IncomingHttpHeaders): string | null {
    const header = headers.authorization;
    if (!header) return null;
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    return match ? match[1].trim() : '';
  }

  async #fromApiKey(token: string): Promise<Principal | null> {
    const key = await this.#apiKeys.verify(token);
    return key ? { userId: key.userId, via: 'api_key', canWrite: key.scope === 'write' } : null;
  }

  async #fromOAuthToken(token: string): Promise<Principal | null> {
    const grant = await this.#oauthTokens.verify(token);
    if (!grant) return null;
    // A signed token outlives a Disconnect until it expires; the consent row does not.
    if (!(await this.#oauth.hasConsent(grant.userId, grant.clientId))) return null;
    return { userId: grant.userId, via: 'oauth', canWrite: true };
  }
}
