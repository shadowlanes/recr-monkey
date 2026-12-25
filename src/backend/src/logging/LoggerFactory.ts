import { pino, stdTimeFunctions, type DestinationStream, type Logger } from 'pino';

/** What may be logged of an error, besides its message, stack and cause. */
const SAFE_FIELDS = ['code', 'status', 'severity', 'schema', 'table', 'column', 'constraint', 'syscall'];

/**
 * Builds the app's logger: one JSON object per line on stdout, with the level
 * as a word, which is what Dozzle needs to show a stack as one entry and to
 * filter by level.
 */
export class LoggerFactory {
  create(destination?: DestinationStream): Logger {
    const options = {
      // The process id and the container's name say nothing here.
      base: null,
      timestamp: stdTimeFunctions.isoTime,
      formatters: { level: (level: string) => ({ level }) },
      serializers: { err: (error: unknown) => this.#error(error) },
    };
    return destination ? pino(options, destination) : pino(options);
  }

  /**
   * Only known fields: others can hold private data, such as the row Postgres
   * refused (`detail`), a request's body, or a connection string.
   */
  #error(error: unknown, depth = 0): unknown {
    if (!(error instanceof Error)) return { type: typeof error, message: String(error) };
    const fields = error as unknown as Record<string, unknown>;
    return {
      type: error.name,
      message: error.message,
      stack: error.stack,
      ...Object.fromEntries(SAFE_FIELDS.filter((name) => fields[name] !== undefined).map((name) => [name, fields[name]])),
      ...(error.cause !== undefined && depth < 3 ? { cause: this.#error(error.cause, depth + 1) } : {}),
    };
  }
}
