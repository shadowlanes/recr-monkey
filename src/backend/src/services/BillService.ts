import { z } from 'zod';
import type { BillRepository } from '../db/BillRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { BillAmount, Subscription } from '../domain/types.ts';
import { isVariable } from '../lib/bills.ts';
import { formatDateOnly, nextChargeDate, startOfDay } from '../lib/upcoming.ts';
import { dateOnly } from './dateOnly.ts';
import { InputSchema } from './InputSchema.ts';
import { ServiceError } from './ServiceError.ts';

/** A posted bill (REST POST /api/bills, MCP post_bill). */
export const billInput = new InputSchema(
  z.object({
    payment_id: z.string().trim().min(1, 'is required'),
    amount: z.coerce.number().positive('must be greater than 0'),
    // Defaults to the bill's next charge date (today or later).
    due_date: dateOnly.optional(),
  }),
);

/** Which bills to list (REST query, MCP list_bills). */
export const billQuery = new InputSchema(
  z.object({
    payment_id: z.string().trim().min(1).optional(),
    year: z.coerce.number().int().min(2000, 'must be between 2000 and 2100').max(2100, 'must be between 2000 and 2100').optional(),
  }),
);

export interface PostedBill {
  bill: BillAmount;
  /** The bill's recurring payment, its amount now the latest posted bill. */
  subscription: Subscription;
}

/**
 * Posted bills of variable bills. Keeps the invariant that a variable bill's
 * amount (recurring_payments.amount) is the bill with the latest due date, so
 * upcoming charges always use the last bill.
 */
export class BillService {
  readonly #bills: BillRepository;
  readonly #subscriptions: SubscriptionRepository;

  constructor(bills: BillRepository, subscriptions: SubscriptionRepository) {
    this.#bills = bills;
    this.#subscriptions = subscriptions;
  }

  /** Bills, newest due date first, optionally for one payment and/or year. */
  async list(userId: string, rawQuery: unknown): Promise<BillAmount[]> {
    const { payment_id, year } = billQuery.parse(rawQuery);
    return this.#bills.list(userId, {
      paymentId: payment_id,
      ...(year === undefined ? {} : { from: `${year}-01-01`, to: `${year}-12-31` }),
    });
  }

  /** Every bill with a due date in [from, to] (YYYY-MM-DD, inclusive). */
  between(userId: string, from: string, to: string): Promise<BillAmount[]> {
    return this.#bills.list(userId, { from, to });
  }

  /** Records a bill, replacing one already posted for the same due date. */
  async post(userId: string, raw: unknown): Promise<PostedBill> {
    const fields = billInput.parse(raw);
    const subscription = await this.#subscriptions.find(userId, fields.payment_id);
    if (!subscription) throw new ServiceError(404, 'Subscription not found');
    if (subscription.kind !== 'bill' || !isVariable(subscription)) {
      throw new ServiceError(400, 'payment_id: only bills whose amount varies take posted bills');
    }
    const dueDate = fields.due_date ?? formatDateOnly(nextChargeDate(subscription, startOfDay(new Date())));
    const bill = await this.#bills.upsert(userId, subscription.id, dueDate, fields.amount);
    return { bill, subscription: await this.#syncAmount(userId, subscription) };
  }

  /** Deletes a posted bill; the payment's amount falls back to the latest one left. */
  async delete(userId: string, id: string): Promise<Subscription | null> {
    const bill = await this.#bills.delete(userId, id);
    if (!bill) throw new ServiceError(404, 'Bill not found');
    const subscription = await this.#subscriptions.find(userId, bill.payment_id);
    return subscription ? this.#syncAmount(userId, subscription) : null;
  }

  /**
   * After a variable bill is created or edited, its amount is its latest
   * bill: the first one is recorded on its start date, and a changed amount
   * corrects the latest bill.
   */
  async recordAmount(userId: string, subscription: Subscription): Promise<void> {
    if (subscription.kind !== 'bill' || !isVariable(subscription)) return;
    const latest = await this.#bills.latest(userId, subscription.id);
    if (!latest) {
      await this.#bills.upsert(userId, subscription.id, subscription.start_date, subscription.amount);
    } else if (latest.amount !== subscription.amount) {
      await this.#bills.upsert(userId, subscription.id, latest.due_date, subscription.amount);
    }
  }

  async #syncAmount(userId: string, subscription: Subscription): Promise<Subscription> {
    const latest = await this.#bills.latest(userId, subscription.id);
    if (!latest || latest.amount === subscription.amount) return subscription;
    return (await this.#subscriptions.setAmount(userId, subscription.id, latest.amount)) ?? subscription;
  }
}
