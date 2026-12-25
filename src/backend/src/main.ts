import { Application } from './Application.ts';
import { AppConfig } from './config/AppConfig.ts';
import { LoggerFactory } from './logging/LoggerFactory.ts';

/** Docker kills the process 10 seconds after asking it to stop. */
const STOP_WITHIN_MS = 8000;

const logger = new LoggerFactory().create();

// Promises nobody handled end up here too. The state is unknown: stop, and let Docker restart.
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Uncaught exception');
  process.exit(1);
});

try {
  const app = new Application(new AppConfig(process.env), logger);
  await app.start();
  // Node ignores SIGTERM as a container's first process unless it is handled.
  process.once('SIGTERM', () => {
    setTimeout(() => process.exit(0), STOP_WITHIN_MS).unref();
    void app.stop().finally(() => process.exit(0));
  });
} catch (error) {
  logger.fatal({ err: error }, 'Failed to start');
  process.exit(1);
}
