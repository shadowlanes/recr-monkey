import { z } from 'zod';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { UserPreferences } from '../domain/types.ts';
import { InputSchema } from './InputSchema.ts';
import type { RatesService } from './RatesService.ts';

export const preferencesInput = new InputSchema(
  z.object({
    display_currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'must be a 3-letter currency code'),
  }),
);

/** Per-user settings: currently just the display currency. */
export class PreferencesService {
  readonly #preferences: PreferencesRepository;
  readonly #rates: RatesService;

  constructor(preferences: PreferencesRepository, rates: RatesService) {
    this.#preferences = preferences;
    this.#rates = rates;
  }

  get(userId: string): Promise<UserPreferences> {
    return this.#preferences.get(userId);
  }

  async update(userId: string, raw: unknown): Promise<UserPreferences> {
    const { display_currency } = preferencesInput.parse(raw);
    await this.#rates.assertKnown('display_currency', display_currency);
    return this.#preferences.save(userId, display_currency);
  }
}
