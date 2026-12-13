/**
 * An expected failure (bad input, missing row). Controllers and MCP tools
 * turn it into a client-facing message; anything else is an internal error.
 */
export class ServiceError extends Error {
  readonly status: 400 | 404;

  constructor(status: 400 | 404, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
  }
}
