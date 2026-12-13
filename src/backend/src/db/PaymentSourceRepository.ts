import type pg from 'pg';
import type { PaymentSource, PaymentSourceFields } from '../domain/types.ts';

const COLUMNS = 'id, user_id, name, type, identifier, created_at';

/** payment_sources rows. Every query is scoped to the owning user. */
export class PaymentSourceRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async list(userId: string): Promise<PaymentSource[]> {
    const { rows } = await this.#pool.query<PaymentSource>(
      `SELECT ${COLUMNS} FROM payment_sources WHERE user_id = $1 ORDER BY name`,
      [userId],
    );
    return rows;
  }

  async create(userId: string, fields: PaymentSourceFields): Promise<PaymentSource> {
    const { rows } = await this.#pool.query<PaymentSource>(
      `INSERT INTO payment_sources (user_id, name, type, identifier)
       VALUES ($1, $2, $3, $4)
       RETURNING ${COLUMNS}`,
      [userId, fields.name, fields.type, fields.identifier],
    );
    return rows[0];
  }

  async update(userId: string, id: string, fields: PaymentSourceFields): Promise<PaymentSource | null> {
    const { rows } = await this.#pool.query<PaymentSource>(
      `UPDATE payment_sources SET name = $1, type = $2, identifier = $3
       WHERE id = $4 AND user_id = $5
       RETURNING ${COLUMNS}`,
      [fields.name, fields.type, fields.identifier, id, userId],
    );
    return rows[0] ?? null;
  }

  /** Subscriptions using the source are detached (FK ON DELETE SET NULL). */
  async delete(userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.#pool.query(
      'DELETE FROM payment_sources WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async exists(userId: string, id: string): Promise<boolean> {
    const { rows } = await this.#pool.query(
      'SELECT 1 FROM payment_sources WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return rows.length > 0;
  }
}
