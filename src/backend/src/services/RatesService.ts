import type { Rates } from '../lib/money.ts';

const PROVIDER_URL = 'https://open.er-api.com/v6/latest/USD';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** Served if the provider is unreachable and nothing is cached yet. */
const FALLBACK_RATES: Rates = {
  base: 'USD',
  rates: { USD: 1, INR: 88.4, AED: 3.67, EUR: 0.93, GBP: 0.79, JPY: 155, CAD: 1.4, AUD: 1.54 },
  fetched_at: new Date(0).toISOString(),
};

/** USD-based exchange rates, cached in memory for a day. */
export class RatesService {
  readonly #fetch: typeof fetch;
  #cache: { rates: Rates; expires: number } | null = null;

  constructor(fetcher: typeof fetch = globalThis.fetch) {
    this.#fetch = fetcher;
  }

  async current(): Promise<Rates> {
    if (this.#cache && Date.now() < this.#cache.expires) return this.#cache.rates;
    try {
      const rates = await this.#download();
      this.#cache = { rates, expires: Date.now() + CACHE_TTL_MS };
      return rates;
    } catch (error) {
      console.error('Failed to fetch exchange rates:', error);
      // Stale rates beat no rates.
      return this.#cache?.rates ?? FALLBACK_RATES;
    }
  }

  async #download(): Promise<Rates> {
    const response = await this.#fetch(PROVIDER_URL);
    if (!response.ok) throw new Error(`Rates provider returned ${response.status}`);
    const body = (await response.json()) as { result?: string; rates?: Record<string, number> };
    if (body.result !== 'success' || !body.rates?.USD) {
      throw new Error('Rates provider returned an unexpected payload');
    }
    return { base: 'USD', rates: body.rates, fetched_at: new Date().toISOString() };
  }
}
