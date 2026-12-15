// DUPLICATED between src/web/app/lib and src/backend/src/lib.
// Keep the two copies byte-identical (diff them); both have unit tests.
// Bills: what a year of a payment adds up to when its amount varies.

import { monthlyAmount } from './money.ts';
import { formatDateOnly, nextChargeDate, parseDateOnly } from './upcoming.ts';
import type { RecurringLike } from './upcoming.ts';

export type PaymentKind = 'subscription' | 'bill';
export type AmountType = 'fixed' | 'variable';

// A posted bill: its due date and amount, in the payment's billing currency.
export interface BillLike {
  due_date: string; // YYYY-MM-DD
  amount: number;
}

export interface PayableLike extends RecurringLike {
  amount: number; // for a variable bill: the latest posted bill
  amount_type: AmountType;
}

export function isVariable(payment: { amount_type: AmountType }): boolean {
  return payment.amount_type === 'variable';
}

const pad = (value: number) => String(value).padStart(2, '0');

// A start date on the same schedule as `payment`, on or before `day`.
function anchorOnOrBefore(payment: RecurringLike, day: Date): string {
  const start = parseDateOnly(payment.start_date);
  if (start <= day) return payment.start_date;
  switch (payment.frequency) {
    case 'weekly':
    case '4weeks': {
      const stepDays = payment.frequency === 'weekly' ? 7 : 28;
      const msPerDay = 24 * 60 * 60 * 1000;
      const days = Math.round((start.getTime() - day.getTime()) / msPerDay);
      const anchor = new Date(start);
      anchor.setDate(anchor.getDate() - Math.ceil(days / stepDays) * stepDays);
      return formatDateOnly(anchor);
    }
    case 'monthly':
      // December has 31 days, so the anchor keeps any day of the month.
      return `${day.getFullYear() - 1}-12-${pad(start.getDate())}`;
    case 'quarterly': {
      // A 31-day month of the previous year on the same quarterly cycle
      // (Oct, Aug or Dec), so the anchor keeps any day of the month.
      const month = [10, 8, 12][start.getMonth() % 3];
      return `${day.getFullYear() - 1}-${pad(month)}-${pad(start.getDate())}`;
    }
    case 'yearly': {
      // The same day in an earlier year (Feb 29 needs a leap year).
      let year = day.getFullYear() - 1;
      while (new Date(year, start.getMonth(), start.getDate()).getMonth() !== start.getMonth()) {
        year -= 1;
      }
      return `${year}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
    }
  }
}

// Every charge date of `payment` in calendar `year`, as if it had run all
// year: a payment that starts later is projected back on its own schedule.
export function chargeDatesInYear(payment: RecurringLike, year: number): Date[] {
  return chargeDatesBetween(payment, new Date(year, 0, 1), new Date(year, 11, 31));
}

// Every charge date of `payment` from `first` to `last`, inclusive. One that
// starts after `first` is projected back on its own schedule.
export function chargeDatesBetween(payment: RecurringLike, first: Date, last: Date): Date[] {
  const anchored = { start_date: anchorOnOrBefore(payment, first), frequency: payment.frequency };
  const dates: Date[] = [];
  let date = nextChargeDate(anchored, first);
  while (date <= last) {
    dates.push(date);
    date = nextChargeDate(anchored, new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
  }
  return dates;
}

export interface BillYear {
  year: number;
  expected: number; // charges in the year
  posted: number; // bills posted with a due date in the year
  actual: number; // what the posted bills add up to
  average: number; // the amount assumed for each charge still without a bill
  estimated: number; // charges without a bill × average
  total: number; // actual + estimated
}

// One payment's year, in its billing currency. A variable bill counts its
// posted bills as they are and every other charge at this year's average
// (the latest bill when none is posted this year). Anything else is its
// monthly amount × 12, the same as the spend total.
// `bills` are this payment's bills; other years are ignored.
export function billYear(payment: PayableLike, bills: BillLike[], year: number): BillYear {
  if (!isVariable(payment)) {
    const total = monthlyAmount(payment.amount, payment.frequency) * 12;
    return {
      year,
      expected: chargeDatesInYear(payment, year).length,
      posted: 0,
      actual: total,
      average: payment.amount,
      estimated: 0,
      total,
    };
  }
  const inYear = bills.filter((bill) => parseDateOnly(bill.due_date).getFullYear() === year);
  const actual = inYear.reduce((sum, bill) => sum + bill.amount, 0);
  const average = inYear.length > 0 ? actual / inYear.length : payment.amount;
  const expected = chargeDatesInYear(payment, year).length;
  const estimated = Math.max(0, expected - inYear.length) * average;
  return { year, expected, posted: inYear.length, actual, average, estimated, total: actual + estimated };
}

// What the payment costs per month, in its billing currency: a variable
// bill's year spread over twelve months, otherwise the normalized amount.
export function monthlyEquivalent(payment: PayableLike, bills: BillLike[], year: number): number {
  return isVariable(payment)
    ? billYear(payment, bills, year).total / 12
    : monthlyAmount(payment.amount, payment.frequency);
}

// The bill posted for the charge on `date`, if any.
export function billOn<T extends BillLike>(bills: T[], date: Date): T | undefined {
  const day = formatDateOnly(date);
  return bills.find((bill) => bill.due_date.slice(0, 10) === day);
}
