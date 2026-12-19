import type { AuthMiddleware } from '../../auth/AuthMiddleware.ts';
import type { BillService } from '../../services/BillService.ts';
import { Controller } from '../Controller.ts';

/** /api/bills: posted bills, and the recorded charges of fixed payments. */
export class BillController extends Controller {
  readonly #bills: BillService;

  constructor(bills: BillService, guard: AuthMiddleware) {
    super();
    this.#bills = bills;
    const router = this.router;
    router.use(guard.requireAuth);

    // ?payment_id= and ?year= narrow the list; newest due date first.
    router.get(
      '/',
      this.respond('Failed to get bills', (req) =>
        this.#bills.list(this.userId(req), {
          payment_id: req.query.payment_id === undefined ? undefined : this.text(req.query.payment_id),
          year: req.query.year === undefined ? undefined : this.text(req.query.year),
        }),
      ),
    );

    // { bill, subscription }: the payment comes back with its amount synced.
    router.post(
      '/',
      this.respond('Failed to post bill', (req) => this.#bills.post(this.userId(req), req.body)),
    );

    // Marks a charge of a payment made by hand paid (recording it if needed).
    router.post(
      '/pay',
      this.respond('Failed to mark paid', (req) => this.#bills.pay(this.userId(req), req.body)),
    );

    // { paid }: changes it back, or marks a listed charge paid.
    router.put(
      '/:id',
      this.respond('Failed to update bill', (req) =>
        this.#bills.setPaid(this.userId(req), this.param(req, 'id'), req.body),
      ),
    );

    // { amount }: corrects or confirms a bill.
    router.put(
      '/:id/amount',
      this.respond('Failed to update bill', (req) =>
        this.#bills.setAmount(this.userId(req), this.param(req, 'id'), req.body),
      ),
    );

    router.delete(
      '/:id',
      this.respond('Failed to delete bill', async (req) => ({
        subscription: await this.#bills.delete(this.userId(req), this.param(req, 'id')),
      })),
    );
  }
}
