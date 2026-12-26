import type pg from 'pg';
import type { CreatedVia, Subscription, SubscriptionFields } from '../domain/types.ts';

const COLUMNS =
  'id, user_id, name, amount, currency, frequency, payment_source_id, start_date, end_date, category, kind, amount_type, autopay, trial_start, trial_kept, pay_since, created_via, created_at';

/** A fixed payment and the last day its charges are recorded for (null: none yet). */
export type BehindSubscription = Subscription & { charges_through: string | null };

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
          kind, amount_type, end_date, autopay, pay_since, trial_start, trial_kept, created_via)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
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
           kind = $8, amount_type = $9, end_date = $10,
           autopay = $11, pay_since = $12, trial_start = $13, trial_kept = $14
       WHERE id = $15 AND user_id = $16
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

  /** Fixed payments whose charges are not recorded up to `through` (YYYY-MM-DD) yet. */
  async listBehind(userId: string, through: string): Promise<BehindSubscription[]> {
    const { rows } = await this.#pool.query<BehindSubscription>(
      `SELECT ${COLUMNS}, charges_through FROM recurring_payments
       WHERE user_id = $1 AND amount_type = 'fixed'
         AND (charges_through IS NULL OR charges_through < $2)`,
      [userId, through],
    );
    return rows;
  }

  async setChargesThrough(userId: string, id: string, through: string): Promise<void> {
    await this.#pool.query(
      'UPDATE recurring_payments SET charges_through = $1 WHERE id = $2 AND user_id = $3',
      [through, id, userId],
    );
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
      fields.end_date,
      fields.autopay,
      fields.pay_since,
      fields.trial_start,
      fields.trial_kept,
    ];
  }
}
