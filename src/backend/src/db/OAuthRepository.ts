import type pg from 'pg';

export interface OAuthClient {
  clientId: string;
  name: string;
  redirectUris: string[];
}

export interface OAuthConnection {
  client_id: string;
  name: string;
  connected_at: string;
}

/** Reads better-auth's OAuth tables (oauthApplication, oauthAccessToken). */
export class OAuthRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async findClient(clientId: string): Promise<OAuthClient | null> {
    if (!clientId) return null;
    const { rows } = await this.#pool.query<{
      clientId: string;
      name: string;
      redirectURLs: string | null;
    }>(
      `SELECT "clientId", name, "redirectURLs" FROM "oauthApplication"
       WHERE "clientId" = $1 AND disabled IS NOT TRUE`,
      [clientId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      clientId: row.clientId,
      name: row.name,
      redirectUris: String(row.redirectURLs ?? '').split(',').filter(Boolean),
    };
  }

  /** Assistants that currently hold a token for this user. */
  async listConnections(userId: string): Promise<OAuthConnection[]> {
    const { rows } = await this.#pool.query<OAuthConnection>(
      `SELECT t."clientId" AS client_id, a.name, MIN(t."createdAt") AS connected_at
       FROM "oauthAccessToken" t
       JOIN "oauthApplication" a ON a."clientId" = t."clientId"
       WHERE t."userId" = $1
       GROUP BY t."clientId", a.name
       ORDER BY connected_at DESC`,
      [userId],
    );
    return rows;
  }

  /** Revokes access and refresh tokens together (they share a row). */
  async deleteConnection(userId: string, clientId: string): Promise<boolean> {
    const { rowCount } = await this.#pool.query(
      'DELETE FROM "oauthAccessToken" WHERE "userId" = $1 AND "clientId" = $2',
      [userId, clientId],
    );
    return (rowCount ?? 0) > 0;
  }
}
