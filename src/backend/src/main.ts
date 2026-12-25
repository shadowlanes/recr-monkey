import { Application } from './Application.ts';
import { AppConfig } from './config/AppConfig.ts';

/** Docker kills the process 10 seconds after asking it to stop. */
const STOP_WITHIN_MS = 8000;

try {
  const app = new Application(new AppConfig(process.env));
  await app.start();
  // Node ignores SIGTERM as a container's first process unless it is handled.
  process.once('SIGTERM', () => {
    setTimeout(() => process.exit(0), STOP_WITHIN_MS).unref();
    void app.stop().finally(() => process.exit(0));
  });
} catch (error) {
  console.error('Failed to start:', error);
  process.exit(1);
}
