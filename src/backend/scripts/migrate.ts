/*
 * Applies pending app migrations (migrations/*.sql) and exits.
 * `npm run migrate` runs better-auth's own migration first.
 */
import { AppConfig } from '../src/config/AppConfig.ts';
import { Database } from '../src/db/Database.ts';
import { MigrationRunner } from '../src/db/MigrationRunner.ts';

const database = new Database(new AppConfig(process.env).database);
try {
  await new MigrationRunner(database.pool).run();
} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
} finally {
  await database.close();
}
