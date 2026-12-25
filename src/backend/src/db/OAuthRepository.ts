import type pg from 'pg';

export interface OAuthConnection {
  client_id: string;
  name: string | null;
  connected_at: string;
}

/**
 * The OAuth provider's tables, as far as the app needs them: who a user has
 * granted access to (oauthConsent), and revoking that access entirely.
 */
export class OAuthRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  /** Whether the user's consent for this client still stands. */
  async hasConsent(userId: string, clientId: string): Promise<boolean> {
    const { rows } = await this.#pool.query(
      'SELECT 1 FROM "oauthConsent" WHERE "userId" = $1 AND "clientId" = $2 LIMIT 1',
      [userId, clientId],
    );
    return rows.length > 0;
  }

  /** Assistants the user has allowed, newest first; connected_at is the first consent. */
  async listConnections(userId: string): Promise<OAuthConnection[]> {
    const { rows } = await this.#pool.query<OAuthConnection>(
      `SELECT c."clientId" AS client_id, a.name, MIN(c."createdAt") AS connected_at
       FROM "oauthConsent" c
       LEFT JOIN "oauthClient" a ON a."clientId" = c."clientId"
       WHERE c."userId" = $1
       GROUP BY c."clientId", a.name
       ORDER BY connected_at DESC`,
      [userId],
    );
    return rows;
  }

  /**
   * Withdraws consent and deletes every token issued to the client for this
   * user. Access tokens are JWTs that would otherwise live until they expire;
   * PrincipalResolver refuses them once the consent row is gone.
   */
  async deleteConnection(userId: string, clientId: string): Promise<boolean> {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query(
        'DELETE FROM "oauthConsent" WHERE "userId" = $1 AND "clientId" = $2',
        [userId, clientId],
      );
      await client.query('DELETE FROM "oauthAccessToken" WHERE "userId" = $1 AND "clientId" = $2', [
        userId,
        clientId,
      ]);
      await client.query('DELETE FROM "oauthRefreshToken" WHERE "userId" = $1 AND "clientId" = $2', [
        userId,
        clientId,
      ]);
      await client.query('COMMIT');
      return (rowCount ?? 0) > 0;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
