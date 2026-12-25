/*
 * Applies pending migrations (better-auth's tables, then migrations/*.sql)
 * and exits. The server also does this on every start.
 */
import { Application } from '../src/Application.ts';
import { AppConfig } from '../src/config/AppConfig.ts';
import { LoggerFactory } from '../src/logging/LoggerFactory.ts';

const app = new Application(new AppConfig(process.env), new LoggerFactory().create());
try {
  await app.migrate();
} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
} finally {
  await app.database.close();
  // better-auth holds its own pg pool; don't wait for its idle timeout.
  process.exit(process.exitCode ?? 0);
}
