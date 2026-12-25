import type { Logger } from 'pino';
import type { Rates } from '../lib/money.ts';
import { ServiceError } from './ServiceError.ts';

const PROVIDER_URL = 'https://open.er-api.com/v6/latest/USD';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** After a failure, so requests don't each wait for a provider that is down. */
const RETRY_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 5000;

/** Rough rates, served if the provider is unreachable and nothing is cached yet. */
const FALLBACK_RATES: Rates = {
  base: 'USD',
  rates: { USD: 1, INR: 88.4, AED: 3.67, EUR: 0.93, GBP: 0.79, JPY: 155, CAD: 1.4, AUD: 1.54 },
  fetched_at: null,
};

/** USD-based exchange rates, cached in memory for a day. */
export class RatesService {
  readonly #logger: Logger;
  readonly #fetch: typeof fetch;
  #cache: { rates: Rates; expires: number } | null = null;

  constructor(logger: Logger, fetcher: typeof fetch = globalThis.fetch) {
    this.#logger = logger;
    this.#fetch = fetcher;
  }

  async current(): Promise<Rates> {
    if (this.#cache && Date.now() < this.#cache.expires) return this.#cache.rates;
    try {
      const rates = await this.#download();
      this.#cache = { rates, expires: Date.now() + CACHE_TTL_MS };
      return rates;
    } catch (error) {
      // Stale rates beat no rates.
      const rates = this.#cache?.rates ?? FALLBACK_RATES;
      this.#logger.warn(
        { err: error, ratesFrom: rates.fetched_at ?? 'built-in' },
        'Could not fetch exchange rates: using older ones',
      );
      this.#cache = { rates, expires: Date.now() + RETRY_MS };
      return rates;
    }
  }

  /** Refuses a currency without a rate: no total could include it. */
  async assertKnown(field: string, currency: string): Promise<void> {
    const { rates, fetched_at } = await this.current();
    // The built-in rates are only a few, so they can't tell.
    const known = fetched_at === null ? Intl.supportedValuesOf('currency').includes(currency) : currency in rates;
    if (!known) throw new ServiceError(400, `${field}: ${currency} is not a currency with an exchange rate`);
  }

  async #download(): Promise<Rates> {
    const response = await this.#fetch(PROVIDER_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Rates provider returned ${response.status}`);
    const body = (await response.json()) as { result?: string; rates?: Record<string, number> };
    if (body.result !== 'success' || !body.rates?.USD) {
      throw new Error('Rates provider returned an unexpected payload');
    }
    return { base: 'USD', rates: body.rates, fetched_at: new Date().toISOString() };
  }
}
