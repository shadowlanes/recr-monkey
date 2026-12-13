import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { PaymentSourceService } from '../../services/PaymentSourceService.ts';
import { Controller } from '../Controller.ts';

/** /api/payment-sources */
export class PaymentSourceController extends Controller {
  readonly #sources: PaymentSourceService;

  constructor(sources: PaymentSourceService, guard: AuthMiddleware) {
    super();
    this.#sources = sources;
    const router = this.router;
    router.use(guard.requireAuth);

    router.get(
      '/',
      this.respond('Failed to get payment sources', (req) => this.#sources.list(this.userId(req))),
    );

    // Created and updated rows come back as one-item arrays.
    router.post(
      '/',
      this.respond('Failed to create payment source', async (req) => [
        await this.#sources.create(this.userId(req), req.body),
      ]),
    );

    router.put(
      '/:id',
      this.respond('Failed to update payment source', async (req) => [
        await this.#sources.update(this.userId(req), this.param(req, 'id'), req.body),
      ]),
    );

    router.delete(
      '/:id',
      this.respond('Failed to delete payment source', async (req) => {
        await this.#sources.delete(this.userId(req), this.param(req, 'id'));
        return null;
      }),
    );
  }
}
