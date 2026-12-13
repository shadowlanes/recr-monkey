import type { z } from 'zod';
import { ServiceError } from './ServiceError.ts';

/**
 * A zod schema for untrusted input. `parse` turns the first problem into a
 * 400 ServiceError naming the field ("amount: must be greater than 0").
 */
export class InputSchema<S extends z.ZodType> {
  readonly zod: S;

  constructor(zod: S) {
    this.zod = zod;
  }

  parse(raw: unknown): z.output<S> {
    const result = this.zod.safeParse(raw ?? {});
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    const field = issue.path.join('.');
    throw new ServiceError(400, field ? `${field}: ${issue.message}` : issue.message);
  }

  accepts(raw: unknown): boolean {
    return this.zod.safeParse(raw ?? {}).success;
  }
}
