import { verifyBearerToken } from 'better-auth/oauth2';
import type { Auth } from './AuthFactory.ts';

export interface OAuthGrant {
  userId: string;
  clientId: string;
}

/**
 * Checks an OAuth access token issued by our own authorization server: a
 * JWT signed with our JWKS, from our issuer, for the MCP resource, unexpired.
 * Keys are read in-process (no HTTP call to ourselves).
 */
export class OAuthTokenVerifier {
  readonly #auth: Auth;
  readonly #resource: string;

  constructor(auth: Auth, resource: string) {
    this.#auth = auth;
    this.#resource = resource;
  }

  /** The user and client the token was issued to, or null if it is not valid. */
  async verify(token: string): Promise<OAuthGrant | null> {
    const { baseURL } = await this.#auth.$context;
    let keyError: unknown = null;
    try {
      const claims = await verifyBearerToken(token, {
        verifyOptions: { issuer: baseURL, audience: this.#resource, requiredClaims: ['sub', 'azp'] },
        jwksFetch: () =>
          this.#auth.api.getJwks().catch((error) => {
            keyError = error;
            throw error;
          }),
      });
      if (typeof claims.sub !== 'string' || typeof claims.azp !== 'string') return null;
      return { userId: claims.sub, clientId: claims.azp };
    } catch {
      // Our keys could not be read: that says nothing about the token.
      if (keyError) throw keyError;
      return null;
    }
  }
}
