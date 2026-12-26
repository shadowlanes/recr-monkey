import { z } from 'zod';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { CreatedVia, Subscription, SubscriptionFields } from '../domain/types.ts';
import { dueCharges, isPaidByHand, isSpending, isVariable, monthlyEquivalent, paymentYear } from '../lib/bills.ts';
import type { AmountType, PaymentKind } from '../lib/bills.ts';
import { convert } from '../lib/money.ts';
import { formatDateOnly, hasEnded, isFree, startOfDay, trialCycles, trialState } from '../lib/upcoming.ts';
import type { BillService } from './BillService.ts';
import { dateOnly } from './dateOnly.ts';
import { InputSchema } from './InputSchema.ts';
import type { RatesService } from './RatesService.ts';
import { ServiceError } from './ServiceError.ts';

const subscriptionFields = z.object({
  name: z.string().trim().min(1, 'is required').max(200),
  amount: z.coerce.number().positive('must be greater than 0'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'must be a 3-letter currency code'),
  frequency: z.enum(['weekly', 'monthly', '4weeks', 'quarterly', 'yearly']),
  start_date: dateOnly,
  // Nothing is charged on this day or after. null: it runs on.
  end_date: dateOnly.nullable().optional(),
  payment_source_id: z
    .string()
    .nullish()
    .transform((value) => value || null),
  category: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((value) => value || null),
  // A subscription (the default), a bill (utilities and the like), or a
  // transfer (a card repayment, savings), which never counts as spending.
  kind: z.enum(['subscription', 'bill', 'transfer']).default('subscription'),
  // 'variable': the amount changes; it is then the latest bill.
  // A subscription is always 'fixed'.
  amount_type: z.enum(['fixed', 'variable']).default('fixed'),
  // true: it charges itself. false: the user pays it and marks it paid.
  // Left out when adding: false.
  autopay: z.boolean().optional(),
  // The day a free trial began (subscriptions only). start_date is then its
  // first charge, a whole number of billing cycles later. null: no trial.
  trial_start: dateOnly.nullable().optional(),
  // The user keeps it after the trial. Cancelled instead: end_date = start_date.
  trial_kept: z.boolean().optional(),
});

/** Every field, for a full replace (REST PUT). An absent end_date, autopay or trial is kept. */
export const subscriptionInput = new InputSchema(subscriptionFields);

/** For create (REST POST, MCP): the first charge date can be left out, see `create`. */
export const subscriptionCreate = new InputSchema(
  subscriptionFields.extend({ start_date: dateOnly.optional() }),
);

/**
 * Only the fields being changed. Transforms can still invent a null for an
 * absent key, so `update` keeps just the keys the caller sent.
 */
export const subscriptionPatch = new InputSchema(subscriptionFields.partial());

const MAX_WINDOW_DAYS = 365;
const DEFAULT_WINDOW_DAYS = 30;

export interface UpcomingResult {
  from: string;
  to: string;
  display_currency: string;
  /** to_pay + autopay. Money leaving, so transfers are in it. */
  /** Without trials the user has not decided to keep. */
  total_in_display_currency: number;
  /** The part the user has to pay by hand, late charges included. */
  to_pay_in_display_currency: number;
  /** The part that charges itself. */
  autopay_in_display_currency: number;
  charges: Array<{
    date: string;
    subscription_id: string;
    name: string;
    amount: number;
    currency: string;
    amount_in_display_currency: number;
    category: string | null;
    kind: PaymentKind;
    amount_type: AmountType;
    /** It charges itself. Otherwise the user has to pay it, and it stays listed until marked paid. */
    autopay: boolean;
    /** True for a variable bill not posted yet: amount is its last bill. */
    estimated: boolean;
    /** To pay by hand, and its date has passed. */
    late: boolean;
    /** Charged only if the user keeps it after its free trial: in no total here. */
    trial: boolean;
  }>;
}

export interface SummaryResult {
  display_currency: string;
  /** Every subscription and bill still running; transfers are not spending. */
  subscription_count: number;
  bill_count: number;
  /** Payments whose end date has come: only in the yearly numbers. */
  ended_count: number;
  /** The current rate: what everything costs per month now. Not yearly_total / 12. */
  monthly_total: number;
  /** This calendar year: yearly_charged + yearly_to_come. */
  yearly_total: number;
  /** Charges and posted bills dated before today, this year. */
  yearly_charged: number;
  /** Charges due from today to 31 December, at current prices. */
  yearly_to_come: number;
  /** The calendar year the yearly numbers cover. */
  year: number;
  /** yearly_total split: subscriptions, bills (fixed + posted), and the estimated rest of variable bills. */
  yearly_breakdown: { subscriptions: number; bills: number; bills_estimated: number };
  /** Transfers still running, and what they move per month: in no other number here. */
  transfers: { count: number; monthly_total: number };
  /** Free trials not decided on, and what keeping them all would add per month: in no other number here. */
  trials: { count: number; monthly_total_if_kept: number };
  by_category: Array<{ category: string; monthly_total: number; count: number }>;
  /** null: rough built-in rates, as none could be fetched. */
  rates_fetched_at: string | null;
}

/**
 * Subscriptions (recurring_payments) and the numbers derived from them.
 * Amounts stay in their billing currency; only totals are converted, at read
 * time, to the user's display currency.
 */
export class SubscriptionService {
  readonly #subscriptions: SubscriptionRepository;
  readonly #sources: PaymentSourceRepository;
  readonly #preferences: PreferencesRepository;
  readonly #rates: RatesService;
  readonly #bills: BillService;
  readonly #onChange: (userId: string) => void;

  constructor(
    subscriptions: SubscriptionRepository,
    sources: PaymentSourceRepository,
    preferences: PreferencesRepository,
    rates: RatesService,
    bills: BillService,
    onChange: (userId: string) => void = () => {},
  ) {
    this.#subscriptions = subscriptions;
    this.#sources = sources;
    this.#preferences = preferences;
    this.#rates = rates;
    this.#bills = bills;
    this.#onChange = onChange;
  }

  list(userId: string): Promise<Subscription[]> {
    return this.#subscriptions.list(userId);
  }

  /**
   * Without a start_date, a payment starts on 1 January this year. A variable
   * bill starts today instead: its amount is its latest bill, due on that date.
   */
  async create(userId: string, raw: unknown, via: CreatedVia): Promise<Subscription> {
    const input = subscriptionCreate.parse(raw);
    const now = new Date();
    if (input.trial_start && !input.start_date) {
      throw new ServiceError(400, 'start_date: is required with trial_start, it is the first charge after the trial');
    }
    const varies = input.kind !== 'subscription' && isVariable(input);
    const start_date = input.start_date ?? (varies ? formatDateOnly(now) : `${now.getFullYear()}-01-01`);
    const fields = this.#normalize({
      ...input,
      start_date,
      end_date: input.end_date ?? null,
      autopay: input.autopay ?? false,
      trial_start: input.trial_start ?? null,
      trial_kept: input.trial_kept ?? false,
      pay_since: formatDateOnly(now),
    });
    await this.#assertOwnsSource(userId, fields.payment_source_id);
    await this.#rates.assertKnown('currency', fields.currency);
    const created = await this.#subscriptions.create(userId, fields, via);
    await this.#bills.recordAmount(userId, created);
    await this.#bills.recordCharges(userId);
    this.#onChange(userId);
    return created;
  }

  /** Full replace: every field is required (REST PUT). */
  async replace(userId: string, id: string, raw: unknown): Promise<Subscription> {
    const input = subscriptionInput.parse(raw);
    const existing = await this.#find(userId, id);
    const {
      end_date = existing.end_date,
      autopay = existing.autopay,
      trial_start = existing.trial_start,
      trial_kept = existing.trial_kept,
    } = input;
    const fields = this.#normalize(
      { ...input, end_date, autopay, trial_start, trial_kept, pay_since: existing.pay_since },
      existing,
    );
    await this.#assertOwnsSource(userId, fields.payment_source_id);
    return this.#save(userId, existing, fields);
  }

  /** Partial update (REST PATCH, MCP): only the supplied fields change. */
  async update(userId: string, id: string, rawPatch: unknown): Promise<Subscription> {
    const existing = await this.#find(userId, id);
    const supplied = rawPatch as Record<string, unknown>;
    const patch = subscriptionPatch.parse(supplied);
    const changes = Object.fromEntries(
      Object.entries(patch).filter(([key]) => key in supplied),
    ) as Partial<SubscriptionFields>;

    const merged: SubscriptionFields = { ...existing, ...changes };
    this.#normalize(merged, existing);
    if ('payment_source_id' in changes) {
      await this.#assertOwnsSource(userId, merged.payment_source_id);
    }
    return this.#save(userId, existing, merged);
  }

  async delete(userId: string, id: string): Promise<void> {
    if (!(await this.#subscriptions.delete(userId, id))) {
      throw new ServiceError(404, 'Subscription not found');
    }
    this.#onChange(userId);
  }

  /**
   * Every charge due in the next `days` days, in date order, after the late
   * ones still to pay by hand. Paid ones, and posted bills on autopay, are out.
   */
  async upcoming(userId: string, days: number = DEFAULT_WINDOW_DAYS): Promise<UpcomingResult> {
    const window = Math.min(
      MAX_WINDOW_DAYS,
      Math.max(1, Math.floor(days) || DEFAULT_WINDOW_DAYS),
    );
    const { subscriptions, display, rates } = await this.#portfolio(userId);
    await this.#bills.recordCharges(userId);
    const from = startOfDay(new Date());
    const to = new Date(from);
    to.setDate(to.getDate() + window);
    const bills = await this.#bills.byPayment(userId);

    const due = dueCharges(subscriptions, (payment) => bills.get(payment.id) ?? [], window, from);
    const charges = due.map(({ payment, date, amount, estimated, late }) => {
      return {
        date: formatDateOnly(date),
        subscription_id: payment.id,
        name: payment.name,
        amount,
        currency: payment.currency,
        amount_in_display_currency: this.#round(convert(amount, payment.currency, display, rates)),
        category: payment.category,
        kind: payment.kind,
        amount_type: payment.amount_type,
        autopay: payment.autopay,
        estimated,
        late,
        trial: isFree(payment, from),
      };
    });

    const sum = (rows: typeof charges) =>
      this.#round(rows.reduce((total, charge) => total + (charge.trial ? 0 : charge.amount_in_display_currency), 0));
    return {
      from: formatDateOnly(from),
      to: formatDateOnly(to),
      display_currency: display,
      total_in_display_currency: sum(charges),
      to_pay_in_display_currency: sum(charges.filter(isPaidByHand)),
      autopay_in_display_currency: sum(charges.filter((charge) => charge.autopay)),
      charges,
    };
  }

  /**
   * Spend in the display currency: the current monthly rate, by category, and
   * this calendar year (charges so far plus the ones still due, see
   * `paymentYear`). Transfers are kept apart.
   */
  async summary(userId: string): Promise<SummaryResult> {
    const { subscriptions, display, rates } = await this.#portfolio(userId);
    const today = new Date();
    const year = today.getFullYear();
    await this.#bills.recordCharges(userId);
    const bills = await this.#bills.byPayment(userId);

    let monthly = 0;
    let charged = 0;
    let toCome = 0;
    const transfers = { count: 0, monthly_total: 0 };
    const trials = { count: 0, monthly_total: 0 };
    const breakdown = { subscriptions: 0, bills: 0, bills_estimated: 0 };
    const categories = new Map<string, { monthly_total: number; count: number }>();
    for (const subscription of subscriptions) {
      const own = bills.get(subscription.id) ?? [];
      const toDisplay = (amount: number) => convert(amount, subscription.currency, display, rates);
      const value = toDisplay(monthlyEquivalent(subscription, own, year));
      if (!isSpending(subscription)) {
        if (hasEnded(subscription, today)) continue;
        transfers.count += 1;
        transfers.monthly_total += value;
        continue;
      }
      if (isFree(subscription, today)) {
        if (trialState(subscription, today) === 'cancelled') continue;
        trials.count += 1;
        trials.monthly_total += value;
        continue;
      }
      const spend = paymentYear(subscription, own, today);
      charged += toDisplay(spend.soFar);
      toCome += toDisplay(spend.toCome);
      if (subscription.kind === 'bill') {
        breakdown.bills += toDisplay(spend.total - spend.estimated);
        breakdown.bills_estimated += toDisplay(spend.estimated);
      } else {
        breakdown.subscriptions += toDisplay(spend.total);
      }
      // Once ended, a payment only counts in the year.
      if (hasEnded(subscription, today)) continue;
      monthly += value;
      const key = subscription.category || 'Other';
      const entry = categories.get(key) ?? { monthly_total: 0, count: 0 };
      entry.monthly_total += value;
      entry.count += 1;
      categories.set(key, entry);
    }

    const spending = subscriptions.filter((row) => isSpending(row) && !isFree(row, today));
    const running = spending.filter((subscription) => !hasEnded(subscription, today));
    return {
      display_currency: display,
      subscription_count: running.length,
      ended_count: spending.length - running.length,
      bill_count: running.filter((subscription) => subscription.kind === 'bill').length,
      monthly_total: this.#round(monthly),
      yearly_total: this.#round(charged + toCome),
      yearly_charged: this.#round(charged),
      yearly_to_come: this.#round(toCome),
      year,
      yearly_breakdown: {
        subscriptions: this.#round(breakdown.subscriptions),
        bills: this.#round(breakdown.bills),
        bills_estimated: this.#round(breakdown.bills_estimated),
      },
      transfers: { count: transfers.count, monthly_total: this.#round(transfers.monthly_total) },
      trials: { count: trials.count, monthly_total_if_kept: this.#round(trials.monthly_total) },
      by_category: [...categories.entries()]
        .map(([category, entry]) => ({
          category,
          monthly_total: this.#round(entry.monthly_total),
          count: entry.count,
        }))
        .sort((a, b) => b.monthly_total - a.monthly_total),
      rates_fetched_at: rates.fetched_at,
    };
  }

  async #portfolio(userId: string) {
    const [subscriptions, preferences, rates] = await Promise.all([
      this.#subscriptions.list(userId),
      this.#preferences.get(userId),
      this.#rates.current(),
    ]);
    return { subscriptions, display: preferences.display_currency, rates };
  }

  /**
   * A subscription is always fixed and only it has a trial, a transfer has no
   * category. Nothing ends before it starts. `existing` is the row being edited.
   */
  #normalize(fields: SubscriptionFields, existing?: Subscription): SubscriptionFields {
    if (fields.kind === 'subscription') fields.amount_type = 'fixed';
    if (fields.kind === 'transfer') fields.category = null;
    this.#normalizeTrial(fields, existing);
    if (fields.end_date && fields.end_date < fields.start_date) {
      throw new ServiceError(400, 'end_date: must not be before start_date');
    }
    return fields;
  }

  #normalizeTrial(fields: SubscriptionFields, existing?: Subscription): void {
    if (fields.kind !== 'subscription') fields.trial_start = null;
    if (!fields.trial_start) {
      fields.trial_start = null;
      fields.trial_kept = false;
      return;
    }
    const today = new Date();
    if (fields.start_date <= formatDateOnly(today)) {
      // Over: its first charge can be corrected freely, even to before the trial.
      if (fields.start_date <= fields.trial_start) {
        fields.trial_start = null;
        fields.trial_kept = false;
        return;
      }
    } else {
      if (fields.start_date <= fields.trial_start) {
        throw new ServiceError(400, 'trial_start: must be before start_date, the first charge');
      }
      if (trialCycles(fields) === null) {
        throw new ServiceError(
          400,
          'start_date: must be a whole number of billing cycles after trial_start (such as 1, 2 or 3 months when monthly)',
        );
      }
      const moved = existing && trialState(existing, today) === 'cancelled' && fields.end_date === existing.end_date;
      // Cancelled part-way, it is still free until the first charge date; a
      // cancelled one whose length is corrected stays cancelled.
      if (fields.end_date && (moved || fields.end_date < fields.start_date)) fields.end_date = fields.start_date;
    }
    // Resumed after it ended: they have it again, so there is nothing to ask.
    if (existing && hasEnded(existing, today) && !fields.end_date) fields.trial_kept = true;
  }

  async #find(userId: string, id: string): Promise<Subscription> {
    const subscription = await this.#subscriptions.find(userId, id);
    if (!subscription) throw new ServiceError(404, 'Subscription not found');
    return subscription;
  }

  async #save(userId: string, existing: Subscription, fields: SubscriptionFields): Promise<Subscription> {
    if (fields.currency !== existing.currency) await this.#rates.assertKnown('currency', fields.currency);
    // Charges already made keep the price and schedule they were made on.
    await this.#bills.recordCharges(userId);
    // Off autopay: the user pays from today, nothing older is asked about.
    if (existing.autopay && !fields.autopay) fields.pay_since = formatDateOnly(new Date());
    const updated = await this.#subscriptions.update(userId, existing.id, fields);
    if (!updated) throw new ServiceError(404, 'Subscription not found');
    const saved = await this.#bills.applyEdit(userId, existing, updated);
    this.#onChange(userId);
    return saved;
  }

  async #assertOwnsSource(userId: string, sourceId: string | null): Promise<void> {
    if (sourceId && !(await this.#sources.exists(userId, sourceId))) {
      throw new ServiceError(400, 'payment_source_id not found');
    }
  }

  #round(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
