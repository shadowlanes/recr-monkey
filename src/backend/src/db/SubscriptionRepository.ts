import type pg from 'pg';
import type { CreatedVia, Subscription, SubscriptionFields } from '../domain/types.ts';

const COLUMNS =
  'id, user_id, name, amount, currency, frequency, payment_source_id, start_date, category, kind, amount_type, created_via, created_at';

/** recurring_payments rows. Every query is scoped to the owning user. */
export class SubscriptionRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async list(userId: string): Promise<Subscription[]> {
    const { rows } = await this.#pool.query<Subscription>(
      `SELECT ${COLUMNS} FROM recurring_payments WHERE user_id = $1 ORDER BY name`,
      [userId],
    );
    return rows;
  }

  async find(userId: string, id: string): Promise<Subscription | null> {
    const { rows } = await this.#pool.query<Subscription>(
      `SELECT ${COLUMNS} FROM recurring_payments WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return rows[0] ?? null;
  }

  async create(userId: string, fields: SubscriptionFields, via: CreatedVia): Promise<Subscription> {
    const { rows } = await this.#pool.query<Subscription>(
      `INSERT INTO recurring_payments
         (user_id, name, amount, currency, frequency, payment_source_id, start_date, category,
          kind, amount_type, created_via)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING ${COLUMNS}`,
      [userId, ...this.#values(fields), via],
    );
    return rows[0];
  }

  async update(userId: string, id: string, fields: SubscriptionFields): Promise<Subscription | null> {
    const { rows } = await this.#pool.query<Subscription>(
      `UPDATE recurring_payments
       SET name = $1, amount = $2, currency = $3, frequency = $4,
           payment_source_id = $5, start_date = $6, category = $7,
           kind = $8, amount_type = $9
       WHERE id = $10 AND user_id = $11
       RETURNING ${COLUMNS}`,
      [...this.#values(fields), id, userId],
    );
    return rows[0] ?? null;
  }

  /** Sets just the amount (a variable bill's latest posted bill). */
  async setAmount(userId: string, id: string, amount: number): Promise<Subscription | null> {
    const { rows } = await this.#pool.query<Subscription>(
      `UPDATE recurring_payments SET amount = $1
       WHERE id = $2 AND user_id = $3
       RETURNING ${COLUMNS}`,
      [amount, id, userId],
    );
    return rows[0] ?? null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.#pool.query(
      'DELETE FROM recurring_payments WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  #values(fields: SubscriptionFields): unknown[] {
    return [
      fields.name,
      fields.amount,
      fields.currency,
      fields.frequency,
      fields.payment_source_id,
      fields.start_date,
      fields.category,
      fields.kind,
      fields.amount_type,
    ];
  }
}
