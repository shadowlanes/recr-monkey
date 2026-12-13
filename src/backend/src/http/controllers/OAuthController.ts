import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { OAuthRepository } from '../../db/OAuthRepository.ts';
import { ServiceError } from '../../services/ServiceError.ts';
import { Controller } from '../Controller.ts';

/**
 * /api/oauth: the assistants a user has connected. Signing in and consenting
 * happen in the OAuth provider's own endpoints (/api/auth/oauth2/*).
 */
export class OAuthController extends Controller {
  readonly #oauth: OAuthRepository;

  constructor(oauth: OAuthRepository, guard: AuthMiddleware) {
    super();
    this.#oauth = oauth;
    this.router.use(guard.requireSession);

    this.router.get(
      '/connections',
      this.respond('Failed to list connected assistants', (req) =>
        this.#oauth.listConnections(this.userId(req)),
      ),
    );

    // Withdraws consent and revokes every token the assistant holds.
    this.router.delete(
      '/connections/:clientId',
      this.respond('Failed to disconnect assistant', async (req) => {
        if (!(await this.#oauth.deleteConnection(this.userId(req), this.param(req, 'clientId')))) {
          throw new ServiceError(404, 'Connection not found');
        }
        return null;
      }),
    );
  }
}
