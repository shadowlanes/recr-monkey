import { z } from 'zod';
import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { Charge, Subscription } from '../domain/types.ts';
import { chargeDatesBetween, isVariable, nextUnposted } from '../lib/bills.ts';
import { formatDateOnly, parseDateOnly, startOfDay } from '../lib/upcoming.ts';
import { dateOnly } from './dateOnly.ts';
import { InputSchema } from './InputSchema.ts';
import { ServiceError } from './ServiceError.ts';

/** A posted bill (REST POST /api/bills, MCP post_bill). */
export const billInput = new InputSchema(
  z.object({
    payment_id: z.string().trim().min(1, 'is required'),
    amount: z.coerce.number().positive('must be greater than 0'),
    // Defaults to the next charge without a bill (today or later; today if it has ended).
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

/** Before any charge: clears from an end date on, and nothing older. */
const EARLIEST = '0001-01-01';

export interface PostedBill {
  bill: Charge;
  /** The bill's recurring payment, its amount now the latest posted bill. */
  subscription: Subscription;
}

/**
 * The charges of every payment (charges): bills posted by hand for
 * variable bills, and past charges of fixed payments, recorded here once
 * their date has passed. No scheduler: reading the list or editing a payment
 * catches up first.
 *
 * For variable bills it keeps the invariant that a variable bill's
 * amount (recurring_payments.amount) is the bill with the latest due date, so
 * upcoming charges always use the last bill.
 */
export class BillService {
  readonly #bills: ChargeRepository;
  readonly #subscriptions: SubscriptionRepository;

  constructor(bills: ChargeRepository, subscriptions: SubscriptionRepository) {
    this.#bills = bills;
    this.#subscriptions = subscriptions;
  }

  /** Bills and recorded charges, newest first, optionally for one payment and/or year. */
  async list(userId: string, rawQuery: unknown): Promise<Charge[]> {
    const { payment_id, year } = billQuery.parse(rawQuery);
    await this.recordCharges(userId);
    return this.#bills.list(userId, {
      paymentId: payment_id,
      ...(year === undefined ? {} : { from: `${year}-01-01`, to: `${year}-12-31` }),
    });
  }

  /** Every bill with a due date in [from, to] (YYYY-MM-DD, inclusive). */
  between(userId: string, from: string, to: string): Promise<Charge[]> {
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
    const today = startOfDay(new Date());
    const dueDate =
      fields.due_date ??
      formatDateOnly(
        nextUnposted(subscription, await this.#bills.list(userId, { paymentId: subscription.id }), today) ?? today,
      );
    const bill = await this.#bills.upsert(userId, subscription.id, dueDate, fields.amount);
    return { bill, subscription: await this.#syncAmount(userId, subscription) };
  }

  /**
   * Deletes a posted bill or recorded charge. A variable bill's amount falls
   * back to the latest one left; a fixed payment keeps its price.
   */
  async delete(userId: string, id: string): Promise<Subscription | null> {
    const bill = await this.#bills.delete(userId, id);
    if (!bill) throw new ServiceError(404, 'Bill not found');
    const subscription = await this.#subscriptions.find(userId, bill.payment_id);
    return subscription && isVariable(subscription) ? this.#syncAmount(userId, subscription) : subscription;
  }

  /**
   * Records every charge of the user's fixed payments up to yesterday that is
   * not recorded yet, at the current price. Call it before changing a price,
   * so charges already made keep the old one.
   */
  async recordCharges(userId: string): Promise<void> {
    for (const payment of await this.#subscriptions.listBehind(userId, this.#dayBefore(new Date()))) {
      await this.#record(userId, payment, payment.charges_through, () => payment.amount);
    }
  }

  /** Brings the charges in line with an edited payment (recordCharges ran before the edit). */
  async applyEdit(userId: string, before: Subscription, after: Subscription): Promise<void> {
    if (isVariable(after)) return this.recordAmount(userId, after);
    if (isVariable(before)) {
      // No longer varies: its posted bills stay, charges are recorded from today.
      return this.#subscriptions.setChargesThrough(userId, after.id, this.#recordableThrough(after));
    }
    if (before.start_date !== after.start_date) {
      // The first charge date was corrected: redo this year's charges on the
      // new dates, each at the price in force at the time.
      const old = await this.#bills.clear(userId, after.id, after.start_date, this.#yearStart());
      await this.#record(
        userId,
        after,
        null,
        (date) => (old.findLast((charge) => charge.due_date <= date) ?? old[0] ?? after).amount,
      );
    }
    if (before.end_date !== after.end_date) await this.#applyEnd(userId, before.end_date, after);
  }

  /**
   * A new end date: charges from it on never happened, and moving a past one
   * later brings back those in between. Clearing it (resuming) adds nothing:
   * the time the payment was off stays uncharged.
   */
  async #applyEnd(userId: string, previous: string | null, after: Subscription): Promise<void> {
    if (!after.end_date) return;
    await this.#bills.clear(userId, after.id, EARLIEST, after.end_date);
    if (previous && previous < after.end_date) {
      await this.#record(userId, after, this.#dayBefore(parseDateOnly(previous)), () => after.amount);
    }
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

  /**
   * Records a fixed payment's charges after `recorded`; with nothing recorded
   * (null), from its first charge date, but no earlier than this year.
   */
  async #record(
    userId: string,
    payment: Subscription,
    recorded: string | null,
    priceOn: (date: string) => number,
  ): Promise<void> {
    let from = parseDateOnly(recorded ?? [payment.start_date, this.#yearStart()].sort()[1]);
    if (recorded) from = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    const yesterday = parseDateOnly(this.#dayBefore(new Date()));
    const dates = chargeDatesBetween(payment, from, yesterday).map(formatDateOnly);
    await this.#bills.addMissing(
      userId,
      payment.id,
      dates.map((date) => ({ due_date: date, amount: priceOn(date) })),
    );
    await this.#subscriptions.setChargesThrough(userId, payment.id, this.#recordableThrough(payment));
  }

  /** Yesterday, or the eve of a first charge still to come: nothing is charged before it. */
  #recordableThrough(payment: Subscription): string {
    return [this.#dayBefore(new Date()), this.#dayBefore(parseDateOnly(payment.start_date))].sort()[1];
  }

  #dayBefore(day: Date): string {
    return formatDateOnly(new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1));
  }

  #yearStart(): string {
    return `${new Date().getFullYear()}-01-01`;
  }

  async #syncAmount(userId: string, subscription: Subscription): Promise<Subscription> {
    const latest = await this.#bills.latest(userId, subscription.id);
    if (!latest || latest.amount === subscription.amount) return subscription;
    return (await this.#subscriptions.setAmount(userId, subscription.id, latest.amount)) ?? subscription;
  }
}
