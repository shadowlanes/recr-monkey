import pg from 'pg';
import type { DatabaseSettings } from '../config/AppConfig.ts';

// DATE columns come back as plain 'YYYY-MM-DD' strings, not JS Dates
// (a Date would serialize timezone-shifted and land a day off in the UI).
pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);
// NUMERIC columns come back as numbers, not strings.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value: string) => Number.parseFloat(value));

/** The app's connection pool. better-auth keeps a pool of its own. */
export class Database {
  readonly pool: pg.Pool;

  constructor(settings: DatabaseSettings) {
    this.pool = new pg.Pool(settings);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
