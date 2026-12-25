import type pg from 'pg';
import type { Charge } from '../domain/types.ts';

const COLUMNS = 'id, user_id, payment_id, due_date, amount, paid, amount_confirmed, created_at';

export interface ChargeFilter {
  paymentId?: string;
  /** Inclusive YYYY-MM-DD bounds on the due date. */
  from?: string;
  to?: string;
}

export type NewCharge = Pick<Charge, 'due_date' | 'amount' | 'paid'>;

/**
 * charges rows: posted bills and recorded charges. Every query is scoped to the
 * owning user. Rows past their payment's end date (`ended`) are never returned.
 */
export class ChargeRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /** Newest due date first. */
  async list(userId: string, filter: ChargeFilter = {}): Promise<Charge[]> {
    const conditions = ['user_id = $1', 'NOT ended'];
    const values: unknown[] = [userId];
    const add = (sql: string, value: unknown) => {
      values.push(value);
      conditions.push(`${sql} $${values.length}`);
    };
    if (filter.paymentId) add('payment_id =', filter.paymentId);
    if (filter.from) add('due_date >=', filter.from);
    if (filter.to) add('due_date <=', filter.to);
    const { rows } = await this.#pool.query<Charge>(
      `SELECT ${COLUMNS} FROM charges WHERE ${conditions.join(' AND ')}
       ORDER BY due_date DESC`,
      values,
    );
    return rows;
  }

  /**
   * Records the bill for a due date, replacing one already posted for it.
   * Without `paid`, an existing bill keeps its state and a new one is paid.
   */
  async upsert(
    userId: string,
    paymentId: string,
    dueDate: string,
    amount: number,
    paid: boolean | null = null,
    amountConfirmed = true,
  ): Promise<Charge> {
    const { rows } = await this.#pool.query<Charge>(
      `INSERT INTO charges (user_id, payment_id, due_date, amount, paid, amount_confirmed)
       VALUES ($1, $2, $3, $4, COALESCE($5::boolean, TRUE), $6)
       ON CONFLICT (payment_id, due_date) DO UPDATE
         SET amount = EXCLUDED.amount, paid = COALESCE($5::boolean, charges.paid),
             amount_confirmed = EXCLUDED.amount_confirmed, ended = FALSE
       RETURNING ${COLUMNS}`,
      [userId, paymentId, dueDate, amount, paid, amountConfirmed],
    );
    return rows[0];
  }

  /** Records charges, leaving any already recorded for the same date alone. */
  async addMissing(userId: string, paymentId: string, charges: NewCharge[]): Promise<void> {
    if (!charges.length) return;
    await this.#pool.query(
      `INSERT INTO charges (user_id, payment_id, due_date, amount, paid)
       SELECT $1, $2, due_date, amount, paid
       FROM unnest($3::date[], $4::numeric[], $5::boolean[]) AS charge (due_date, amount, paid)
       ON CONFLICT (payment_id, due_date) DO NOTHING`,
      [
        userId,
        paymentId,
        charges.map((charge) => charge.due_date),
        charges.map((charge) => charge.amount),
        charges.map((charge) => charge.paid),
      ],
    );
  }

  /** Marks one charge paid or not; null when there is no such charge. */
  async setPaid(userId: string, id: string, paid: boolean): Promise<Charge | null> {
    const { rows } = await this.#pool.query<Charge>(
      `UPDATE charges SET paid = $1 WHERE id = $2 AND user_id = $3 RETURNING ${COLUMNS}`,
      [paid, id, userId],
    );
    return rows[0] ?? null;
  }

  async find(userId: string, id: string): Promise<Charge | null> {
    const { rows } = await this.#pool.query<Charge>(
      `SELECT ${COLUMNS} FROM charges WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return rows[0] ?? null;
  }

  /** Marks every charge of a payment paid. */
  async setAllPaid(userId: string, paymentId: string): Promise<void> {
    await this.#pool.query(
      'UPDATE charges SET paid = TRUE WHERE user_id = $1 AND payment_id = $2 AND NOT paid',
      [userId, paymentId],
    );
  }

  /** Hides a payment's charges from its end date on, and brings back earlier ones. */
  async setEnd(userId: string, paymentId: string, endDate: string): Promise<void> {
    await this.#pool.query(
      `UPDATE charges SET ended = due_date >= $3
       WHERE user_id = $1 AND payment_id = $2 AND ended <> (due_date >= $3)`,
      [userId, paymentId, endDate],
    );
  }

  /** Deletes the hidden ones: the payment runs on, and its time off stays uncharged. */
  async dropEnded(userId: string, paymentId: string): Promise<void> {
    await this.#pool.query('DELETE FROM charges WHERE user_id = $1 AND payment_id = $2 AND ended', [userId, paymentId]);
  }

  /** Deletes a payment's charges dated before `before` or from `from` on; returns them, oldest first. */
  async clear(userId: string, paymentId: string, before: string, from: string): Promise<Charge[]> {
    await this.dropEnded(userId, paymentId);
    const { rows } = await this.#pool.query<Charge>(
      `DELETE FROM charges
       WHERE user_id = $1 AND payment_id = $2 AND (due_date < $3 OR due_date >= $4)
       RETURNING ${COLUMNS}`,
      [userId, paymentId, before, from],
    );
    return rows.sort((a, b) => a.due_date.localeCompare(b.due_date));
  }

  /** The bill with the latest due date, if any. */
  async latest(userId: string, paymentId: string): Promise<Charge | null> {
    const { rows } = await this.#pool.query<Charge>(
      `SELECT ${COLUMNS} FROM charges WHERE user_id = $1 AND payment_id = $2 AND NOT ended
       ORDER BY due_date DESC LIMIT 1`,
      [userId, paymentId],
    );
    return rows[0] ?? null;
  }

  /** Deletes the bill and returns it, or null when there is none to delete. */
  async delete(userId: string, id: string): Promise<Charge | null> {
    const { rows } = await this.#pool.query<Charge>(
      `DELETE FROM charges WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
      [id, userId],
    );
    return rows[0] ?? null;
  }
}
