import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Deletes the e2e-…@test.local users the suite created. The database code lives
// in the backend (it owns the DB config), so this just runs its script.
export default function globalTeardown() {
  try {
    execFileSync('npm', ['run', '--silent', 'e2e:cleanup'], {
      cwd: path.resolve(__dirname, '../../backend'),
      stdio: 'inherit',
    });
  } catch {
    console.warn('e2e cleanup failed; run `npm run e2e:cleanup` in src/backend.');
  }
}
