import type pg from 'pg';
import type { BillAmount } from '../domain/types.ts';

const COLUMNS = 'id, user_id, payment_id, due_date, amount, created_at';

export interface BillFilter {
  paymentId?: string;
  /** Inclusive YYYY-MM-DD bounds on the due date. */
  from?: string;
  to?: string;
}

/** bill_amounts rows: posted bills. Every query is scoped to the owning user. */
export class BillRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /** Newest due date first. */
  async list(userId: string, filter: BillFilter = {}): Promise<BillAmount[]> {
    const conditions = ['user_id = $1'];
    const values: unknown[] = [userId];
    const add = (sql: string, value: unknown) => {
      values.push(value);
      conditions.push(`${sql} $${values.length}`);
    };
    if (filter.paymentId) add('payment_id =', filter.paymentId);
    if (filter.from) add('due_date >=', filter.from);
    if (filter.to) add('due_date <=', filter.to);
    const { rows } = await this.#pool.query<BillAmount>(
      `SELECT ${COLUMNS} FROM bill_amounts WHERE ${conditions.join(' AND ')}
       ORDER BY due_date DESC`,
      values,
    );
    return rows;
  }

  /** Records the bill for a due date, replacing one already posted for it. */
  async upsert(userId: string, paymentId: string, dueDate: string, amount: number): Promise<BillAmount> {
    const { rows } = await this.#pool.query<BillAmount>(
      `INSERT INTO bill_amounts (user_id, payment_id, due_date, amount)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (payment_id, due_date) DO UPDATE SET amount = EXCLUDED.amount
       RETURNING ${COLUMNS}`,
      [userId, paymentId, dueDate, amount],
    );
    return rows[0];
  }

  /** The bill with the latest due date, if any. */
  async latest(userId: string, paymentId: string): Promise<BillAmount | null> {
    const { rows } = await this.#pool.query<BillAmount>(
      `SELECT ${COLUMNS} FROM bill_amounts WHERE user_id = $1 AND payment_id = $2
       ORDER BY due_date DESC LIMIT 1`,
      [userId, paymentId],
    );
    return rows[0] ?? null;
  }

  /** Deletes the bill and returns it, or null when there is none to delete. */
  async delete(userId: string, id: string): Promise<BillAmount | null> {
    const { rows } = await this.#pool.query<BillAmount>(
      `DELETE FROM bill_amounts WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
      [id, userId],
    );
    return rows[0] ?? null;
  }
}
