import { Application } from './Application.ts';
import { AppConfig } from './config/AppConfig.ts';

try {
  await new Application(new AppConfig(process.env)).start();
} catch (error) {
  console.error('Failed to start:', error);
  process.exit(1);
}
