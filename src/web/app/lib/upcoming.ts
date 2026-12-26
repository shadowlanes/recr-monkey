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

// The first charge after a trial of `cycles` billing cycles.
export function trialEnd(trialStart: string, frequency: Frequency, cycles: number): Date {
  const start = parseDateOnly(trialStart);
  const stepDays = { weekly: 7, '4weeks': 28, monthly: 0, quarterly: 0, yearly: 0 }[frequency];
  if (stepDays) return new Date(start.getFullYear(), start.getMonth(), start.getDate() + cycles * stepDays);
  const stepMonths = { weekly: 0, '4weeks': 0, monthly: 1, quarterly: 3, yearly: 12 }[frequency];
  return addMonthsClamped(start, cycles * stepMonths);
}

// How many billing cycles a trial lasts, or null when there is none or its
// first charge is not a whole number of cycles after it began.
export function trialCycles(payment: TrialLike): number | null {
  if (!payment.trial_start) return null;
  for (let cycles = 1; ; cycles++) {
    const end = formatDateOnly(trialEnd(payment.trial_start, payment.frequency, cycles));
    if (end >= payment.start_date) return end === payment.start_date ? cycles : null;
  }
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
