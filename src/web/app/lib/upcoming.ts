// DUPLICATED between src/web/app/lib and src/backend/src/lib.
// Keep the two copies byte-identical: copies.test.ts in the backend checks it.
// Charge-date math for recurring payments. All dates are local.

import type { Frequency } from './money.ts';

export interface RecurringLike {
  start_date: string; // YYYY-MM-DD
  frequency: Frequency;
  // Nothing is charged on this day or after (YYYY-MM-DD); absent or null: it runs on.
  end_date?: string | null;
}

// Parse a YYYY-MM-DD string as a local date (no timezone shift).
export function parseDateOnly(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

// Format a Date as its local YYYY-MM-DD (never toISOString(), which shifts
// the day for anyone off UTC).
export function formatDateOnly(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// Add months, clamping to the last day of a shorter month
// (Jan 31 + 1 month = Feb 28/29), anchored to the original start day.
function addMonthsClamped(start: Date, months: number): Date {
  const targetMonth = start.getMonth() + months;
  const year = start.getFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(start.getDate(), lastDayOfMonth));
}

// The schedule's first date on or after `from`, projected back when the first
// charge is later.
export function scheduledDate(payment: RecurringLike, from: Date): Date {
  const start = parseDateOnly(payment.start_date);
  const fromDay = startOfDay(from);
  if (payment.frequency === 'weekly' || payment.frequency === '4weeks') {
    const stepDays = payment.frequency === 'weekly' ? 7 : 28;
    // Rounded: a day is 23 or 25 hours long when the clocks change.
    const days = Math.round((fromDay.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
    const steps = Math.ceil(days / stepDays);
    return new Date(start.getFullYear(), start.getMonth(), start.getDate() + steps * stepDays);
  }
  const stepMonths = { monthly: 1, quarterly: 3, yearly: 12 }[payment.frequency];
  const months =
    (fromDay.getFullYear() - start.getFullYear()) * 12 + (fromDay.getMonth() - start.getMonth());
  const steps = Math.floor(months / stepMonths);
  const date = addMonthsClamped(start, steps * stepMonths);
  return date < fromDay ? addMonthsClamped(start, (steps + 1) * stepMonths) : date;
}

// First date of the schedule on or after `from`, even past the payment's end.
// Use nextCharge for what will really be charged.
export function nextChargeDate(payment: RecurringLike, from: Date): Date {
  const start = parseDateOnly(payment.start_date);
  return start >= startOfDay(from) ? start : scheduledDate(payment, from);
}

// The next charge on or after `from`, or null when the payment ends first.
export function nextCharge(payment: RecurringLike, from: Date): Date | null {
  const next = nextChargeDate(payment, from);
  return chargesOn(payment, next) ? next : null;
}

// Whether the payment still runs on `day`.
export function chargesOn(payment: RecurringLike, day: Date): boolean {
  return !payment.end_date || formatDateOnly(day) < payment.end_date;
}

// Over as of `today`: its end date has come.
export function hasEnded(payment: RecurringLike, today: Date): boolean {
  return !chargesOn(payment, today);
}

// A subscription can begin with a free trial: start_date is its first charge.
export interface TrialLike extends RecurringLike {
  trial_start?: string | null; // the day the trial began; absent or null: none
  trial_kept?: boolean; // the user decided to keep it
}

// How long a trial lasts: as the provider puts it, whatever the billing cycle
// (a yearly plan can be free for 30 days).
export interface TrialLength {
  count: number;
  unit: 'day' | 'week' | 'month' | 'year';
}

// The first charge after a trial of this length.
export function trialEnd(trialStart: string, { count, unit }: TrialLength): Date {
  const start = parseDateOnly(trialStart);
  if (unit === 'month' || unit === 'year') return addMonthsClamped(start, unit === 'year' ? count * 12 : count);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + (unit === 'week' ? count * 7 : count));
}

// The length of a trial, in the largest unit that gives its dates exactly, or
// null when there is none.
export function trialLength(payment: TrialLike): TrialLength | null {
  if (!payment.trial_start || payment.start_date <= payment.trial_start) return null;
  const start = parseDateOnly(payment.trial_start);
  const end = parseDateOnly(payment.start_date);
  const months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
  if (months > 0 && addMonthsClamped(start, months).getTime() === end.getTime()) {
    return months % 12 === 0 ? { count: months / 12, unit: 'year' } : { count: months, unit: 'month' };
  }
  const days = Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
  return days % 7 === 0 ? { count: days / 7, unit: 'week' } : { count: days, unit: 'day' };
}

// undecided: still free, and the user has not said whether they keep it.
// kept: they keep it, and it has not charged yet.
// cancelled: it ends without a charge, once the trial is over.
// unanswered: the first charge date came and they never said.
export type TrialState = 'undecided' | 'kept' | 'cancelled' | 'unanswered';

// Where a trial stands, or null when there is none or it is behind the user.
export function trialState(payment: TrialLike, today: Date): TrialState | null {
  if (!payment.trial_start || hasEnded(payment, today)) return null;
  if (payment.end_date && payment.end_date <= payment.start_date) return 'cancelled';
  if (formatDateOnly(today) < payment.start_date) return payment.trial_kept ? 'kept' : 'undecided';
  return payment.trial_kept ? null : 'unanswered';
}

// On a trial the user has not chosen to keep: it counts in no spend number.
export function isFree(payment: TrialLike, today: Date): boolean {
  const state = trialState(payment, today);
  return state === 'undecided' || state === 'cancelled';
}

export interface UpcomingCharge<T extends RecurringLike> {
  payment: T;
  date: Date;
}

// Every charge in the window [from, from + days], sorted by date.
// A weekly payment can appear multiple times.
export function upcomingCharges<T extends RecurringLike>(
  payments: T[],
  days: number,
  from: Date,
): UpcomingCharge<T>[] {
  const fromDay = startOfDay(from);
  const limit = new Date(fromDay);
  limit.setDate(limit.getDate() + days);

  const out: UpcomingCharge<T>[] = [];
  for (const payment of payments) {
    let date = nextChargeDate(payment, fromDay);
    while (date <= limit && chargesOn(payment, date)) {
      out.push({ payment, date });
      date = nextChargeDate(payment, new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
    }
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}
