import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { ApiKeyService } from '../../services/ApiKeyService.ts';
import { Controller } from '../Controller.ts';

/** /api/api-keys: browser session only, so a key can never mint keys. */
export class ApiKeyController extends Controller {
  readonly #keys: ApiKeyService;

  constructor(keys: ApiKeyService, guard: AuthMiddleware) {
    super();
    this.#keys = keys;
    this.router.use(guard.requireSession);

    this.router.get(
      '/',
      this.respond('Failed to list API keys', (req) => this.#keys.list(this.userId(req))),
    );

    // The response is the only time the full key is returned.
    this.router.post(
      '/',
      this.respond('Failed to create API key', (req) => this.#keys.create(this.userId(req), req.body)),
    );

    this.router.delete(
      '/:id',
      this.respond('Failed to revoke API key', async (req) => {
        await this.#keys.revoke(this.userId(req), this.param(req, 'id'));
        return null;
      }),
    );
  }
}
