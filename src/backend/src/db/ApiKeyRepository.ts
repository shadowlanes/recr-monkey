import type pg from 'pg';
import type { ApiKey, KeyScope } from '../domain/types.ts';

const COLUMNS = 'id, name, scope, key_hint, last_used_at, created_at';

/** api_keys rows. Only the SHA-256 hash of a key is ever stored. */
export class ApiKeyRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async list(userId: string): Promise<ApiKey[]> {
    const { rows } = await this.#pool.query<ApiKey>(
      `SELECT ${COLUMNS} FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId],
    );
    return rows;
  }

  async count(userId: string): Promise<number> {
    const { rows } = await this.#pool.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM api_keys WHERE user_id = $1',
      [userId],
    );
    return rows[0].count;
  }

  async create(
    userId: string,
    key: { name: string; scope: KeyScope; hash: string; hint: string },
  ): Promise<ApiKey> {
    const { rows } = await this.#pool.query<ApiKey>(
      `INSERT INTO api_keys (user_id, name, key_hash, key_hint, scope)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${COLUMNS}`,
      [userId, key.name, key.hash, key.hint, key.scope],
    );
    return rows[0];
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.#pool.query(
      'DELETE FROM api_keys WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  /** Finds the key by hash and stamps its last use in one statement. */
  async touch(hash: string): Promise<{ userId: string; scope: KeyScope } | null> {
    const { rows } = await this.#pool.query<{ user_id: string; scope: KeyScope }>(
      'UPDATE api_keys SET last_used_at = NOW() WHERE key_hash = $1 RETURNING user_id, scope',
      [hash],
    );
    return rows[0] ? { userId: rows[0].user_id, scope: rows[0].scope } : null;
  }
}
