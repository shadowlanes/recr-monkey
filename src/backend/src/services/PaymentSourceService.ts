import { z } from 'zod';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PaymentSource } from '../domain/types.ts';
import { InputSchema } from './InputSchema.ts';
import { ServiceError } from './ServiceError.ts';

export const paymentSourceInput = new InputSchema(
  z.object({
    name: z.string().trim().min(1, 'is required').max(100),
    type: z.enum(['bank_account', 'debit_card', 'credit_card']),
    identifier: z.string().trim().max(20).default(''),
  }),
);

/** Payment sources: optional metadata a subscription can point at. */
export class PaymentSourceService {
  readonly #sources: PaymentSourceRepository;

  constructor(sources: PaymentSourceRepository) {
    this.#sources = sources;
  }

  list(userId: string): Promise<PaymentSource[]> {
    return this.#sources.list(userId);
  }

  create(userId: string, raw: unknown): Promise<PaymentSource> {
    return this.#sources.create(userId, paymentSourceInput.parse(raw));
  }

  async update(userId: string, id: string, raw: unknown): Promise<PaymentSource> {
    const updated = await this.#sources.update(userId, id, paymentSourceInput.parse(raw));
    if (!updated) throw new ServiceError(404, 'Payment source not found');
    return updated;
  }

  /** Subscriptions keep working: they are detached, not deleted. */
  async delete(userId: string, id: string): Promise<void> {
    if (!(await this.#sources.delete(userId, id))) {
      throw new ServiceError(404, 'Payment source not found');
    }
  }
}
