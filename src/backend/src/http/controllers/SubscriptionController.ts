import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { SubscriptionService } from '../../services/SubscriptionService.ts';
import { Controller } from '../Controller.ts';

/** /api/recurring-payments */
export class SubscriptionController extends Controller {
  readonly #subscriptions: SubscriptionService;

  constructor(subscriptions: SubscriptionService, guard: AuthMiddleware) {
    super();
    this.#subscriptions = subscriptions;
    const router = this.router;
    router.use(guard.requireAuth);

    router.get(
      '/',
      this.respond('Failed to get recurring payments', (req) =>
        this.#subscriptions.list(this.userId(req)),
      ),
    );

    // Charges due in the next ?days= (default 30), with display-currency totals.
    router.get(
      '/upcoming',
      this.respond('Failed to get upcoming charges', (req) =>
        this.#subscriptions.upcoming(this.userId(req), Number(req.query.days)),
      ),
    );

    // Monthly/yearly spend in the display currency, by category.
    router.get(
      '/summary',
      this.respond('Failed to get spend summary', (req) =>
        this.#subscriptions.summary(this.userId(req)),
      ),
    );

    // Created and updated rows come back as one-item arrays.
    router.post(
      '/',
      this.respond('Failed to create recurring payment', async (req) => {
        const via = req.principal?.via === 'session' ? 'web' : 'api';
        return [await this.#subscriptions.create(this.userId(req), req.body, via)];
      }),
    );

    router.put(
      '/:id',
      this.respond('Failed to update recurring payment', async (req) => [
        await this.#subscriptions.replace(this.userId(req), this.param(req, 'id'), req.body),
      ]),
    );

    // Only the fields sent change; PUT replaces them all.
    router.patch(
      '/:id',
      this.respond('Failed to update recurring payment', async (req) => [
        await this.#subscriptions.update(this.userId(req), this.param(req, 'id'), req.body ?? {}),
      ]),
    );

    router.delete(
      '/:id',
      this.respond('Failed to delete recurring payment', async (req) => {
        await this.#subscriptions.delete(this.userId(req), this.param(req, 'id'));
        return null;
      }),
    );
  }
}
