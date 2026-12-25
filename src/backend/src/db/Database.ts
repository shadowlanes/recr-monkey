import pg from 'pg';
import type { Logger } from 'pino';
import type { DatabaseSettings } from '../config/AppConfig.ts';

// DATE columns come back as plain 'YYYY-MM-DD' strings, not JS Dates
// (a Date would serialize timezone-shifted and land a day off in the UI).
pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);
// NUMERIC columns come back as numbers, not strings.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value: string) => Number.parseFloat(value));

/** A connection pool. better-auth keeps one of its own. */
export class Database {
  readonly pool: pg.Pool;

  constructor(settings: DatabaseSettings, logger: Logger) {
    this.pool = new pg.Pool(settings);
    // Unhandled, a connection that drops (Postgres restarting) stops the whole
    // process. The pool replaces it, so it is only worth a warning.
    this.pool.on('connect', (client) => {
      client.on('error', (error) => logger.warn({ err: error }, 'Database connection lost'));
    });
    // The same error again, for an idle connection.
    this.pool.on('error', () => {});
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
