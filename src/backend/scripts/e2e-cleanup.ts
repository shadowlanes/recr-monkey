/*
 * Deletes what the Playwright suite (src/web/e2e) leaves behind: the throwaway
 * users it signs in as (email e2e-…@test.local) and the OAuth clients it
 * registers (name e2e-…). Everything hanging off them (subscriptions, sources,
 * preferences, sessions, API keys, OAuth tokens) goes too (ON DELETE CASCADE).
 * A database first migrated before better-auth had made its "user" table lacks
 * that cascade on the oldest tables, so rows whose user is gone are deleted
 * here as well.
 * Run automatically by the suite's global teardown; safe to run by hand.
 *
 *   npm run e2e:cleanup
 */
import type pg from 'pg';
import { AppConfig } from '../src/config/AppConfig.ts';
import { Database } from '../src/db/Database.ts';
import { LoggerFactory } from '../src/logging/LoggerFactory.ts';

/** Payments first: their charges go with them, and they point at sources. */
const OLDEST_TABLES = ['recurring_payments', 'payment_sources', 'user_preferences'];

class E2eCleanup {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async run(): Promise<void> {
    const users = await this.#pool.query(`DELETE FROM "user" WHERE email LIKE 'e2e-%@test.local'`);
    // Dynamically registered clients belong to no user, so they need their own pass.
    const clients = await this.#pool.query(`DELETE FROM "oauthClient" WHERE name LIKE 'e2e-%'`);
    let leftovers = 0;
    for (const table of OLDEST_TABLES) {
      const rows = await this.#pool.query(
        `DELETE FROM ${table} WHERE NOT EXISTS (SELECT 1 FROM "user" WHERE "user".id = ${table}.user_id)`,
      );
      leftovers += rows.rowCount ?? 0;
    }
    console.log(
      `e2e cleanup: removed ${users.rowCount ?? 0} test user(s), ${clients.rowCount ?? 0} OAuth client(s), ` +
        `${leftovers} leftover row(s).`,
    );
  }
}

const config = new AppConfig(process.env);
if (config.isProduction) {
  console.error('Refusing to run e2e cleanup with NODE_ENV=production.');
  process.exit(1);
}

const database = new Database(config.database, new LoggerFactory().create());
try {
  await new E2eCleanup(database.pool).run();
} catch (error) {
  console.error('e2e cleanup failed:', error);
  process.exitCode = 1;
} finally {
  await database.close();
}
