import type pg from 'pg';
import type { UserPreferences } from '../domain/types.ts';

const DEFAULT_DISPLAY_CURRENCY = 'USD';

/** user_preferences rows; a user without a row gets the defaults. */
export class PreferencesRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async get(userId: string): Promise<UserPreferences> {
    const { rows } = await this.#pool.query<UserPreferences>(
      'SELECT user_id, display_currency, updated_at FROM user_preferences WHERE user_id = $1',
      [userId],
    );
    return rows[0] ?? { user_id: userId, display_currency: DEFAULT_DISPLAY_CURRENCY };
  }

  async save(userId: string, displayCurrency: string): Promise<UserPreferences> {
    const { rows } = await this.#pool.query<UserPreferences>(
      `INSERT INTO user_preferences (user_id, display_currency, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET display_currency = $2, updated_at = NOW()
       RETURNING user_id, display_currency, updated_at`,
      [userId, displayCurrency],
    );
    return rows[0];
  }
}
