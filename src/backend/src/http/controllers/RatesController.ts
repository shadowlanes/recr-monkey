import type { RatesService } from '../../services/RatesService.ts';
import { Controller } from '../Controller.ts';

/** /api/rates: public, USD-based exchange rates. */
export class RatesController extends Controller {
  readonly #rates: RatesService;

  constructor(rates: RatesService) {
    super();
    this.#rates = rates;
    this.router.get('/', this.respond('Failed to get rates', () => this.#rates.current()));
  }
}
