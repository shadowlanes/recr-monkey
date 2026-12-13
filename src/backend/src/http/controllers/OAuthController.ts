import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { ConsentTokenSigner } from '../../auth/ConsentTokenSigner.ts';
import type { OAuthClient, OAuthRepository } from '../../db/OAuthRepository.ts';
import { ServiceError } from '../../services/ServiceError.ts';
import { Controller } from '../Controller.ts';

/** /api/oauth: the consent page's backend, and connected assistants. */
export class OAuthController extends Controller {
  readonly #oauth: OAuthRepository;
  readonly #signer: ConsentTokenSigner;

  constructor(oauth: OAuthRepository, signer: ConsentTokenSigner, guard: AuthMiddleware) {
    super();
    this.#oauth = oauth;
    this.#signer = signer;
    const router = this.router;
    router.use(guard.requireSession);

    // What the consent page shows about the client asking for access.
    router.get(
      '/client',
      this.respond('Failed to load application', async (req) => {
        const client = await this.#client(this.text(req.query.client_id));
        const redirectUri = this.text(req.query.redirect_uri);
        const registered = client.redirectUris.includes(redirectUri);
        return {
          client_id: client.clientId,
          name: client.name,
          redirect_host: this.#host(registered ? redirectUri : (client.redirectUris[0] ?? '')),
          redirect_uri_valid: registered,
        };
      }),
    );

    // The user clicked Allow.
    router.post(
      '/consent',
      this.respond('Failed to record consent', async (req) => {
        const clientId = this.text(req.body?.client_id);
        const redirectUri = this.text(req.body?.redirect_uri);
        const client = await this.#client(clientId);
        if (!client.redirectUris.includes(redirectUri)) {
          throw new ServiceError(400, 'redirect_uri is not registered for this application');
        }
        return { consent: this.#signer.sign({ userId: this.userId(req), clientId, redirectUri }) };
      }),
    );

    router.get(
      '/connections',
      this.respond('Failed to list connected assistants', (req) =>
        this.#oauth.listConnections(this.userId(req)),
      ),
    );

    router.delete(
      '/connections/:clientId',
      this.respond('Failed to disconnect assistant', async (req) => {
        if (!(await this.#oauth.deleteConnection(this.userId(req), this.param(req, 'clientId')))) {
          throw new ServiceError(404, 'Connection not found');
        }
        return null;
      }),
    );
  }

  async #client(clientId: string): Promise<OAuthClient> {
    const client = await this.#oauth.findClient(clientId);
    if (!client) throw new ServiceError(404, 'Unknown application');
    return client;
  }

  #host(uri: string): string {
    try {
      return new URL(uri).host;
    } catch {
      return '';
    }
  }
}
