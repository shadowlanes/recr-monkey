import { z } from 'zod';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { UserPreferences } from '../domain/types.ts';
import { InputSchema } from './InputSchema.ts';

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

  constructor(preferences: PreferencesRepository) {
    this.#preferences = preferences;
  }

  get(userId: string): Promise<UserPreferences> {
    return this.#preferences.get(userId);
  }

  update(userId: string, raw: unknown): Promise<UserPreferences> {
    return this.#preferences.save(userId, preferencesInput.parse(raw).display_currency);
  }
}
