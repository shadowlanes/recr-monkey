import type { RequestHandler } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from './AuthFactory.ts';
import type { ConsentTokenSigner } from './ConsentTokenSigner.ts';

/** The query parameter the consent page adds to the authorize URL. */
const CONSENT_PARAM = 'recr_consent';

/**
 * Mounted on /api/auth/mcp/authorize, ahead of better-auth.
 *
 * Why it exists: the installed better-auth MCP plugin issues an authorization
 * code to any registered client as soon as a signed-in user lands on
 * /mcp/authorize, and anyone can register a client. Without a consent step,
 * opening a crafted link would hand a stranger a token.
 *
 * So a request only gets through when it carries a consent token this server
 * signed for exactly this user, client and redirect URI (minted by
 * POST /api/oauth/consent, which only the web app's origin can call).
 * Everything else is sent to the web app's consent page.
 */
export class ConsentGate {
  readonly #auth: Auth;
  readonly #signer: ConsentTokenSigner;
  readonly #consentPage: string;

  constructor(auth: Auth, signer: ConsentTokenSigner, consentPage: string) {
    this.#auth = auth;
    this.#signer = signer;
    this.#consentPage = consentPage;
  }

  readonly handle: RequestHandler = async (req, res, next) => {
    const query = new URLSearchParams(req.originalUrl.split('?')[1] ?? '');
    const token = query.get(CONSENT_PARAM);
    query.delete(CONSENT_PARAM);
    const toConsentPage = () => res.redirect(302, `${this.#consentPage}?${query.toString()}`);

    try {
      if (!token) return toConsentPage();
      const session = await this.#auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
      const approved =
        !!session?.user &&
        this.#signer.verify(token, {
          userId: session.user.id,
          clientId: query.get('client_id') ?? '',
          redirectUri: query.get('redirect_uri') ?? '',
        });
      if (!approved) return toConsentPage();

      // Hand better-auth the request without our parameter.
      req.url = `${req.url.split('?')[0]}?${query.toString()}`;
      req.originalUrl = `${req.originalUrl.split('?')[0]}?${query.toString()}`;
      next();
    } catch (error) {
      console.error('OAuth consent gate error:', error);
      toConsentPage();
    }
  };
}
