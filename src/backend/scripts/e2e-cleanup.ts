/*
 * Deletes what the Playwright suite (src/web/e2e) leaves behind: the throwaway
 * users it signs in as (email e2e-…@test.local) and the OAuth clients it
 * registers (name e2e-…). Everything hanging off them (subscriptions, sources,
 * preferences, sessions, API keys, OAuth tokens) goes too (ON DELETE CASCADE).
 * Run automatically by the suite's global teardown; safe to run by hand.
 *
 *   npm run e2e:cleanup
 */
import { pool } from '../src/database';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run e2e cleanup with NODE_ENV=production.');
  process.exit(1);
}

async function main() {
  const users = await pool.query(`DELETE FROM "user" WHERE email LIKE 'e2e-%@test.local'`);
  // Dynamically registered clients belong to no user, so they need their own pass.
  const clients = await pool.query(`DELETE FROM "oauthApplication" WHERE name LIKE 'e2e-%'`);
  console.log(
    `e2e cleanup: removed ${users.rowCount ?? 0} test user(s), ${clients.rowCount ?? 0} OAuth client(s).`,
  );
}

main()
  .catch((error) => {
    console.error('e2e cleanup failed:', error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
