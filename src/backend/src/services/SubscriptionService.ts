import { z } from 'zod';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { CreatedVia, Subscription, SubscriptionFields } from '../domain/types.ts';
import { convert, monthlyAmount } from '../lib/money.ts';
import { formatDateOnly, startOfDay, upcomingCharges } from '../lib/upcoming.ts';
import { InputSchema } from './InputSchema.ts';
import type { RatesService } from './RatesService.ts';
import { ServiceError } from './ServiceError.ts';

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .refine((value) => {
    // Reject impossible dates such as 2026-02-30, which Date would roll over.
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }, 'is not a real date');

const subscriptionFields = z.object({
  name: z.string().trim().min(1, 'is required').max(200),
  amount: z.coerce.number().positive('must be greater than 0'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'must be a 3-letter currency code'),
  frequency: z.enum(['weekly', 'monthly', '4weeks', 'yearly']),
  start_date: dateOnly,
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
});

/** Every field, for create and full replace (REST POST/PUT). */
export const subscriptionInput = new InputSchema(subscriptionFields);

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
  total_in_display_currency: number;
  charges: Array<{
    date: string;
    subscription_id: string;
    name: string;
    amount: number;
    currency: string;
    amount_in_display_currency: number;
    category: string | null;
  }>;
}

export interface SummaryResult {
  display_currency: string;
  subscription_count: number;
  monthly_total: number;
  yearly_total: number;
  by_category: Array<{ category: string; monthly_total: number; count: number }>;
  rates_fetched_at: string;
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

  constructor(
    subscriptions: SubscriptionRepository,
    sources: PaymentSourceRepository,
    preferences: PreferencesRepository,
    rates: RatesService,
  ) {
    this.#subscriptions = subscriptions;
    this.#sources = sources;
    this.#preferences = preferences;
    this.#rates = rates;
  }

  list(userId: string): Promise<Subscription[]> {
    return this.#subscriptions.list(userId);
  }

  async create(userId: string, raw: unknown, via: CreatedVia): Promise<Subscription> {
    const fields = subscriptionInput.parse(raw);
    await this.#assertOwnsSource(userId, fields.payment_source_id);
    return this.#subscriptions.create(userId, fields, via);
  }

  /** Full replace: every field is required (REST PUT). */
  async replace(userId: string, id: string, raw: unknown): Promise<Subscription> {
    const fields = subscriptionInput.parse(raw);
    await this.#find(userId, id);
    await this.#assertOwnsSource(userId, fields.payment_source_id);
    return this.#save(userId, id, fields);
  }

  /** Partial update: only the supplied fields change. */
  async update(userId: string, id: string, rawPatch: unknown): Promise<Subscription> {
    const existing = await this.#find(userId, id);
    const supplied = Object.fromEntries(
      Object.entries((rawPatch ?? {}) as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    const patch = subscriptionPatch.parse(supplied);
    const changes = Object.fromEntries(
      Object.entries(patch).filter(([key]) => key in supplied),
    ) as Partial<SubscriptionFields>;

    const merged: SubscriptionFields = {
      name: existing.name,
      amount: existing.amount,
      currency: existing.currency,
      frequency: existing.frequency,
      start_date: existing.start_date,
      payment_source_id: existing.payment_source_id,
      category: existing.category,
      ...changes,
    };
    if ('payment_source_id' in changes) {
      await this.#assertOwnsSource(userId, merged.payment_source_id);
    }
    return this.#save(userId, id, merged);
  }

  async delete(userId: string, id: string): Promise<void> {
    if (!(await this.#subscriptions.delete(userId, id))) {
      throw new ServiceError(404, 'Subscription not found');
    }
  }

  /** Every charge due in the next `days` days, in date order. */
  async upcoming(userId: string, days: number = DEFAULT_WINDOW_DAYS): Promise<UpcomingResult> {
    const window = Math.min(
      MAX_WINDOW_DAYS,
      Math.max(1, Math.floor(Number(days)) || DEFAULT_WINDOW_DAYS),
    );
    const { subscriptions, display, rates } = await this.#portfolio(userId);
    const from = startOfDay(new Date());
    const to = new Date(from);
    to.setDate(to.getDate() + window);

    const charges = upcomingCharges(subscriptions, window, from).map(({ payment, date }) => ({
      date: formatDateOnly(date),
      subscription_id: payment.id,
      name: payment.name,
      amount: payment.amount,
      currency: payment.currency,
      amount_in_display_currency: this.#round(convert(payment.amount, payment.currency, display, rates)),
      category: payment.category,
    }));

    return {
      from: formatDateOnly(from),
      to: formatDateOnly(to),
      display_currency: display,
      total_in_display_currency: this.#round(
        charges.reduce((sum, charge) => sum + charge.amount_in_display_currency, 0),
      ),
      charges,
    };
  }

  /** Monthly and yearly spend in the display currency, by category. */
  async summary(userId: string): Promise<SummaryResult> {
    const { subscriptions, display, rates } = await this.#portfolio(userId);

    let monthly = 0;
    const categories = new Map<string, { monthly_total: number; count: number }>();
    for (const subscription of subscriptions) {
      const value = convert(
        monthlyAmount(subscription.amount, subscription.frequency),
        subscription.currency,
        display,
        rates,
      );
      monthly += value;
      const key = subscription.category || 'Other';
      const entry = categories.get(key) ?? { monthly_total: 0, count: 0 };
      entry.monthly_total += value;
      entry.count += 1;
      categories.set(key, entry);
    }

    return {
      display_currency: display,
      subscription_count: subscriptions.length,
      monthly_total: this.#round(monthly),
      yearly_total: this.#round(monthly * 12),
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

  async #find(userId: string, id: string): Promise<Subscription> {
    const subscription = await this.#subscriptions.find(userId, id);
    if (!subscription) throw new ServiceError(404, 'Subscription not found');
    return subscription;
  }

  async #save(userId: string, id: string, fields: SubscriptionFields): Promise<Subscription> {
    const updated = await this.#subscriptions.update(userId, id, fields);
    if (!updated) throw new ServiceError(404, 'Subscription not found');
    return updated;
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
