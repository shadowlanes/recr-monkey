import { z } from 'zod';
import type { ChargeRepository, NewCharge } from '../db/ChargeRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { Charge, Subscription } from '../domain/types.ts';
import { chargeDatesBetween, isPaidByHand, isVariable, nextDue, nextUnposted } from '../lib/bills.ts';
import { formatDateOnly, isFree, parseDateOnly, startOfDay } from '../lib/upcoming.ts';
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
    // false: the bill is in but the user has not paid it yet.
    paid: z.boolean().default(true),
  }),
);

/** A payment made by hand (REST POST /api/bills/pay, MCP mark_paid). */
export const payInput = new InputSchema(
  z.object({
    payment_id: z.string().trim().min(1, 'is required'),
    // Defaults to the oldest charge not paid yet.
    due_date: dateOnly.optional(),
    // Defaults to the posted bill, or a fixed payment's price.
    amount: z.coerce.number().positive('must be greater than 0').optional(),
  }),
);

/** REST PUT /api/bills/:id */
export const paidInput = new InputSchema(z.object({ paid: z.boolean() }));

/** REST PUT /api/bills/:id/amount */
export const amountInput = new InputSchema(
  z.object({ amount: z.coerce.number().positive('must be greater than 0') }),
);

/** Which bills to list (REST query, MCP list_bills). */
export const billQuery = new InputSchema(
  z.object({
    payment_id: z.string().trim().min(1).optional(),
    year: z.coerce.number().int().min(2000, 'must be between 2000 and 2100').max(2100, 'must be between 2000 and 2100').optional(),
  }),
);

/** More than half of the longest gap between two charges, a year. */
const HALF_YEAR_DAYS = 184;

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
 * A payment made by hand (autopay off) keeps each charge due until it is marked
 * paid: charges recorded for it start unpaid.
 *
 * For variable bills it keeps the invariant that a variable bill's
 * amount (recurring_payments.amount) is the bill with the latest due date, so
 * upcoming charges always use the last bill.
 */
export class BillService {
  readonly #bills: ChargeRepository;
  readonly #subscriptions: SubscriptionRepository;

  readonly #onChange: (userId: string) => void;

  /** `onChange` hears about every change a user or assistant makes to a charge. */
  constructor(
    bills: ChargeRepository,
    subscriptions: SubscriptionRepository,
    onChange: (userId: string) => void = () => {},
  ) {
    this.#bills = bills;
    this.#subscriptions = subscriptions;
    this.#onChange = onChange;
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

  /** Every bill and recorded charge, by payment. */
  async byPayment(userId: string): Promise<Map<string, Charge[]>> {
    return Map.groupBy(await this.#bills.list(userId), (charge) => charge.payment_id);
  }

  /** Records a bill, replacing one already posted for the same due date. */
  async post(userId: string, raw: unknown): Promise<PostedBill> {
    const fields = billInput.parse(raw);
    const subscription = await this.#subscriptions.find(userId, fields.payment_id);
    if (!subscription) throw new ServiceError(404, 'Subscription not found');
    if (!isVariable(subscription)) {
      throw new ServiceError(400, 'payment_id: only bills whose amount varies take posted bills');
    }
    const today = startOfDay(new Date());
    const dueDate =
      fields.due_date ??
      formatDateOnly(
        nextUnposted(
          subscription,
          await this.#bills.list(userId, { paymentId: subscription.id }),
          this.#askedFrom(subscription, today),
        ) ?? today,
      );
    // Autopay sees to its own bills.
    const paid = fields.paid || subscription.autopay;
    const bill = await this.#bills.upsert(userId, subscription.id, dueDate, fields.amount, paid);
    const synced = await this.#syncAmount(userId, subscription);
    this.#onChange(userId);
    return { bill, subscription: synced };
  }

  /**
   * Marks a charge of a payment made by hand paid, by its due date; without
   * one, the oldest still to pay. A charge not on record yet is recorded, so
   * one can be paid early. `amountConfirmed: false` says the amount is a guess.
   */
  async pay(userId: string, raw: unknown, { amountConfirmed = true } = {}): Promise<PostedBill> {
    const fields = payInput.parse(raw);
    const subscription = await this.#subscriptions.find(userId, fields.payment_id);
    if (!subscription) throw new ServiceError(404, 'Subscription not found');
    if (!isPaidByHand(subscription)) {
      throw new ServiceError(400, 'payment_id: it is on autopay, so there is nothing to mark paid');
    }
    if (isFree(subscription, new Date())) {
      throw new ServiceError(400, 'payment_id: it is on a free trial, so there is nothing to pay yet');
    }
    await this.recordCharges(userId);
    const charges = await this.#bills.list(userId, { paymentId: subscription.id });
    const next = nextDue(subscription, charges, new Date());
    const dueDate = fields.due_date ?? (next && formatDateOnly(next.date));
    if (!dueDate) throw new ServiceError(400, 'payment_id: it has ended and nothing is left to pay');

    const recorded = charges.find((charge) => charge.due_date === dueDate);
    const variable = isVariable(subscription);
    if (!recorded && !variable && !this.#isChargeDate(subscription, dueDate)) {
      throw new ServiceError(400, 'due_date: is not a charge date of this payment');
    }
    const amount = fields.amount ?? recorded?.amount ?? (variable ? null : subscription.amount);
    if (amount === null) throw new ServiceError(400, 'amount: is required, this bill has not been posted yet');
    const bill = await this.#bills.upsert(userId, subscription.id, dueDate, amount, true, amountConfirmed);
    const synced = await this.#syncAmount(userId, subscription);
    this.#onChange(userId);
    return { bill, subscription: synced };
  }

  /**
   * Marks one recorded charge paid or not. Taken back, two kinds go back to
   * being unrecorded (null): a fixed payment's charge still to come, so it
   * follows the price, and one whose amount was only a guess.
   */
  async setPaid(
    userId: string,
    id: string,
    raw: unknown,
  ): Promise<{ bill: Charge | null; subscription: Subscription | null }> {
    const { paid } = paidInput.parse(raw);
    const existing = await this.#bills.find(userId, id);
    const subscription = existing && (await this.#subscriptions.find(userId, existing.payment_id));
    if (!paid && subscription?.autopay) {
      throw new ServiceError(400, 'paid: it is on autopay, so its charges are always paid');
    }
    const bill = await this.#bills.setPaid(userId, id, paid);
    if (!bill) throw new ServiceError(404, 'Bill not found');
    const toCome = bill.due_date >= formatDateOnly(new Date());
    if (!paid && subscription && (isVariable(subscription) ? !bill.amount_confirmed : toCome)) {
      await this.#bills.delete(userId, id);
      const synced = await this.#syncAmount(userId, subscription);
      this.#onChange(userId);
      return { bill: null, subscription: synced };
    }
    this.#onChange(userId);
    return { bill, subscription };
  }

  /** Corrects or confirms what a posted bill came to. */
  async setAmount(userId: string, id: string, raw: unknown): Promise<PostedBill> {
    const { amount } = amountInput.parse(raw);
    const existing = await this.#bills.find(userId, id);
    const subscription = existing && (await this.#subscriptions.find(userId, existing.payment_id));
    if (!existing || !subscription) throw new ServiceError(404, 'Bill not found');
    // A bill posted at a guess can still be settled once the amount is fixed.
    if (!isVariable(subscription) && existing.amount_confirmed) {
      throw new ServiceError(400, 'id: only a posted bill can be corrected');
    }
    const bill = await this.#bills.upsert(userId, subscription.id, existing.due_date, amount);
    const synced = await this.#syncAmount(userId, subscription);
    this.#onChange(userId);
    return { bill, subscription: synced };
  }

  /**
   * Deletes a posted bill or recorded charge. A variable bill's amount falls
   * back to the latest one left; a fixed payment keeps its price.
   */
  async delete(userId: string, id: string): Promise<Subscription | null> {
    const bill = await this.#bills.delete(userId, id);
    if (!bill) throw new ServiceError(404, 'Bill not found');
    const subscription = await this.#subscriptions.find(userId, bill.payment_id);
    const synced = subscription && (await this.#syncAmount(userId, subscription));
    this.#onChange(userId);
    return synced;
  }

  /**
   * Records every charge of the user's fixed payments up to yesterday that is
   * not recorded yet, at the current price. Call it before changing a price,
   * so charges already made keep the old one.
   */
  async recordCharges(userId: string): Promise<void> {
    for (const payment of await this.#subscriptions.listBehind(userId, this.#dayBefore(new Date()))) {
      await this.#record(userId, payment, payment.charges_through);
    }
  }

  /**
   * Brings the charges in line with an edited payment (recordCharges ran before
   * the edit). Returns the payment, a variable bill's amount in line too.
   */
  async applyEdit(userId: string, before: Subscription, after: Subscription): Promise<Subscription> {
    // On autopay nothing is left for the user to pay.
    if (after.autopay && !before.autopay) await this.#bills.setAllPaid(userId, after.id);
    if (isVariable(after)) {
      // A fixed payment's charges become its bills, unchanged unless the amount was.
      if (isVariable(before) || before.amount !== after.amount || !(await this.#bills.latest(userId, after.id))) {
        await this.recordAmount(userId, after);
      }
      return this.#syncAmount(userId, after);
    }
    if (isVariable(before)) {
      // No longer varies: its posted bills stay, charges are recorded from today.
      await this.#subscriptions.setChargesThrough(userId, after.id, this.#recordableThrough(after));
      return after;
    }
    if (before.start_date !== after.start_date) await this.#reschedule(userId, before, after);
    if (before.end_date !== after.end_date) await this.#applyEnd(userId, before.end_date, after);
    return after;
  }

  /**
   * The first charge date was corrected: redoes this year's charges on the new
   * dates. Each takes the price of the old charge closest to it, and is paid if
   * that one was. One paid ahead stays paid, on its new date.
   */
  async #reschedule(userId: string, before: Subscription, after: Subscription): Promise<void> {
    const old = await this.#bills.clear(userId, after.id, after.start_date, this.#yearStart());
    const today = formatDateOnly(new Date());
    const known = new Map<string, Partial<NewCharge>>();
    if (old.length) {
      const last = parseDateOnly([old.at(-1)!.due_date, today].sort()[1]);
      last.setDate(last.getDate() + HALF_YEAR_DAYS);
      const dates = chargeDatesBetween(after, this.#recordableFrom(after), last).map(formatDateOnly);
      for (const date of dates) {
        const charge = this.#closest(old, date, (row) => row.due_date);
        // Each old charge answers for one new date only, or one payment would settle two.
        const same = this.#closest(dates, charge.due_date, (day) => day) === date;
        if (date < today) {
          const settled = same || before.frequency !== after.frequency;
          known.set(date, { amount: charge.amount, ...(settled && { paid: charge.paid }) });
        } else if (same && charge.due_date >= today) {
          await this.#bills.upsert(userId, after.id, date, charge.amount, charge.paid);
        }
      }
    }
    await this.#record(userId, after, null, (date) => known.get(date));
  }

  /**
   * A new end date: charges from it on never happened, and moving it later
   * brings back those in between. Clearing it (resuming) adds nothing: the time
   * the payment was off stays uncharged.
   */
  async #applyEnd(userId: string, previous: string | null, after: Subscription): Promise<void> {
    if (!after.end_date) return this.#bills.dropEnded(userId, after.id);
    await this.#bills.setEnd(userId, after.id, after.end_date);
    if (previous && previous < after.end_date) {
      const from = [previous, after.start_date].sort()[1];
      await this.#record(userId, after, this.#dayBefore(parseDateOnly(from)));
    }
  }

  /**
   * After a variable bill is created or edited, its amount is its latest
   * bill: the first one is recorded on its start date, and a changed amount
   * corrects the latest bill.
   */
  async recordAmount(userId: string, subscription: Subscription): Promise<void> {
    if (!isVariable(subscription)) return;
    const latest = await this.#bills.latest(userId, subscription.id);
    if (!latest) {
      // A first bill paid by hand is still to pay, unless its date has passed.
      const paid = subscription.autopay || subscription.start_date < formatDateOnly(new Date());
      await this.#bills.upsert(userId, subscription.id, subscription.start_date, subscription.amount, paid);
    } else if (latest.amount !== subscription.amount) {
      await this.#bills.upsert(userId, subscription.id, latest.due_date, subscription.amount);
    }
  }

  /**
   * Records a fixed payment's charges after `recorded`; with nothing recorded
   * (null), from its first charge date, but no earlier than this year. Each is
   * at the current price, and unpaid when made by hand from pay_since on,
   * unless `known` says otherwise.
   */
  async #record(
    userId: string,
    payment: Subscription,
    recorded: string | null,
    known: (date: string) => Partial<NewCharge> | undefined = () => undefined,
  ): Promise<void> {
    const from = recorded ? parseDateOnly(recorded) : this.#recordableFrom(payment);
    if (recorded) from.setDate(from.getDate() + 1);
    const yesterday = parseDateOnly(this.#dayBefore(new Date()));
    const dates = chargeDatesBetween(payment, from, yesterday).map(formatDateOnly);
    await this.#bills.addMissing(
      userId,
      payment.id,
      dates.map((date) => ({
        due_date: date,
        amount: payment.amount,
        paid: payment.autopay || date < payment.pay_since,
        ...known(date),
      })),
    );
    await this.#subscriptions.setChargesThrough(userId, payment.id, this.#recordableThrough(payment));
  }

  #closest<T>(rows: T[], date: string, dateOf: (row: T) => string): T {
    const gap = (row: T) => Math.abs(+parseDateOnly(dateOf(row)) - +parseDateOnly(date));
    return rows.reduce((best, row) => (gap(row) < gap(best) ? row : best));
  }

  /** Where to look for a charge without a bill: one paid by hand can be overdue. */
  #askedFrom(payment: Subscription, today: Date): Date {
    const since = parseDateOnly(payment.pay_since);
    return isPaidByHand(payment) && since < today ? since : today;
  }

  #isChargeDate(payment: Subscription, date: string): boolean {
    const day = parseDateOnly(date);
    return date >= payment.start_date && chargeDatesBetween(payment, day, day).length > 0;
  }

  /** The first charge, but no earlier than this year. */
  #recordableFrom(payment: Subscription): Date {
    return parseDateOnly([payment.start_date, this.#yearStart()].sort()[1]);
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
    if (!isVariable(subscription)) return subscription;
    const latest = await this.#bills.latest(userId, subscription.id);
    if (!latest || latest.amount === subscription.amount) return subscription;
    return (await this.#subscriptions.setAmount(userId, subscription.id, latest.amount)) ?? subscription;
  }
}
