import { createHmac, timingSafeEqual } from 'node:crypto';

export interface ConsentClaims {
  userId: string;
  clientId: string;
  redirectUri: string;
}

const TTL_MS = 5 * 60 * 1000;

/**
 * Short-lived HMAC tokens that say "this user approved this client for this
 * redirect URI". Minted when the user clicks Allow; checked by ConsentGate.
 */
export class ConsentTokenSigner {
  readonly #secret: () => string;

  /** The secret is read when first needed, so a missing one fails loudly then. */
  constructor(secret: () => string) {
    this.#secret = secret;
  }

  sign(claims: ConsentClaims, now: number = Date.now()): string {
    const payload = Buffer.from(
      JSON.stringify({ u: claims.userId, c: claims.clientId, r: claims.redirectUri, e: now + TTL_MS }),
    ).toString('base64url');
    return `${payload}.${this.#mac(payload)}`;
  }

  verify(token: unknown, expected: ConsentClaims, now: number = Date.now()): boolean {
    if (typeof token !== 'string') return false;
    const [payload, signature, ...rest] = token.split('.');
    if (!payload || !signature || rest.length) return false;

    const given = Buffer.from(signature);
    const wanted = Buffer.from(this.#mac(payload));
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return false;

    try {
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return (
        claims.u === expected.userId &&
        claims.c === expected.clientId &&
        claims.r === expected.redirectUri &&
        typeof claims.e === 'number' &&
        claims.e > now
      );
    } catch {
      return false;
    }
  }

  #mac(payload: string): string {
    return createHmac('sha256', this.#secret()).update(`oauth-consent:${payload}`).digest('base64url');
  }
}
