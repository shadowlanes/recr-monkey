import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { BetterAuthOptions } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import type pg from 'pg';

const MIGRATIONS_DIR = path.join(import.meta.dirname, '..', '..', 'migrations');

/**
 * Brings the schema up to date on startup, in order:
 * 1. better-auth's own tables (user, session, OAuth, JWKS...), planned from
 *    the auth options. App tables reference "user", so this goes first.
 * 2. migrations/*.sql, each once, in filename order, tracked in the
 *    `migrations` table. Never edit an applied file: add a new numbered one.
 */
export class MigrationRunner {
  readonly #pool: pg.Pool;
  readonly #authOptions: BetterAuthOptions;
  readonly #directory: string;

  constructor(pool: pg.Pool, authOptions: BetterAuthOptions, directory: string = MIGRATIONS_DIR) {
    this.#pool = pool;
    this.#authOptions = authOptions;
    this.#directory = directory;
  }

  async run(): Promise<void> {
    console.log('Starting database migrations...');
    await this.#dropLegacyOAuthTables();
    await this.#migrateAuth();
    await this.#migrateApp();
    console.log('All migrations completed successfully!');
  }

  async #migrateAuth(): Promise<void> {
    const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(this.#authOptions);
    const changes = [...toBeCreated, ...toBeAdded].map((change) => change.table);
    if (!changes.length) return;
    console.log(`Migrating auth tables: ${[...new Set(changes)].join(', ')}`);
    await runMigrations();
  }

  async #migrateApp(): Promise<void> {
    const client = await this.#pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS migrations (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL UNIQUE,
          executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        )`);

      const { rows } = await client.query<{ name: string }>('SELECT name FROM migrations');
      const applied = new Set(rows.map((row) => row.name));

      for (const file of await this.#files()) {
        if (applied.has(file)) continue;
        console.log(`Running migration: ${file}`);
        await client.query(await readFile(path.join(this.#directory, file), 'utf8'));
        await client.query('INSERT INTO migrations (name) VALUES ($1)', [file]);
        console.log(`✓ Migration ${file} completed`);
      }
    } finally {
      client.release();
    }
  }

  /**
   * better-auth 1.3's MCP plugin kept OAuth in oauthApplication,
   * oauthAccessToken and oauthConsent. 1.7's provider reuses two of those
   * names with different columns, so the old tables are dropped (once: only
   * while oauthApplication still exists). Connected assistants reconnect.
   */
  async #dropLegacyOAuthTables(): Promise<void> {
    const { rows } = await this.#pool.query<{ legacy: string | null }>(
      `SELECT to_regclass('public."oauthApplication"')::text AS legacy`,
    );
    if (!rows[0]?.legacy) return;
    console.log('Dropping better-auth 1.3 OAuth tables (assistants must reconnect)');
    await this.#pool.query(
      'DROP TABLE IF EXISTS "oauthConsent", "oauthAccessToken", "oauthApplication" CASCADE',
    );
  }

  async #files(): Promise<string[]> {
    return (await readdir(this.#directory)).filter((file) => file.endsWith('.sql')).sort();
  }
}
