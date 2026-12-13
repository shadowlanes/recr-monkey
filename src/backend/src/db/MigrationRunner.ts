import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';

const MIGRATIONS_DIR = path.join(import.meta.dirname, '..', '..', 'migrations');

/**
 * Runs migrations/*.sql in filename order, each once, tracked in the
 * `migrations` table. Never edit an applied file: add a new numbered one.
 */
export class MigrationRunner {
  readonly #pool: pg.Pool;
  readonly #directory: string;

  constructor(pool: pg.Pool, directory: string = MIGRATIONS_DIR) {
    this.#pool = pool;
    this.#directory = directory;
  }

  async run(): Promise<void> {
    const client = await this.#pool.connect();
    try {
      console.log('Starting database migrations...');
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
      console.log('All migrations completed successfully!');
    } finally {
      client.release();
    }
  }

  async #files(): Promise<string[]> {
    return (await readdir(this.#directory)).filter((file) => file.endsWith('.sql')).sort();
  }
}
