import type { Logger } from 'pino';
import { LoggerFactory } from '../LoggerFactory.ts';

/** The real logger, writing to memory: `lines` is what Dozzle would get. */
export class LogRecorder {
  readonly raw: string[] = [];
  readonly logger: Logger = new LoggerFactory().create({ write: (line) => void this.raw.push(line) });

  get lines(): Record<string, any>[] {
    return this.raw.map((line) => JSON.parse(line));
  }
}
