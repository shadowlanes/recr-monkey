// DUPLICATED between src/web/app/lib and src/backend/src/lib.
// Keep the two copies byte-identical (diff them); both have unit tests.
// Bills: what a year of a payment adds up to when its amount varies.

import { monthlyAmount } from './money.ts';
import type { Frequency } from './money.ts';
import {
  chargesOn,
  formatDateOnly,
  nextCharge,
  nextChargeDate,
  parseDateOnly,
  startOfDay,
  upcomingCharges,
} from './upcoming.ts';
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
// year: a later start is projected back on its own schedule, an end ignored.
export function chargeDatesInYear(payment: RecurringLike, year: number): Date[] {
  const { start_date, frequency } = payment;
  return chargeDatesBetween({ start_date, frequency }, new Date(year, 0, 1), new Date(year, 11, 31));
}

// Every charge date of `payment` from `first` to `last`, inclusive. One that
// starts after `first` is projected back on its own schedule; one that ends
// stops there.
export function chargeDatesBetween(payment: RecurringLike, first: Date, last: Date): Date[] {
  const anchored = { start_date: anchorOnOrBefore(payment, first), frequency: payment.frequency };
  const dates: Date[] = [];
  let date = nextChargeDate(anchored, first);
  while (date <= last && chargesOn(payment, date)) {
    dates.push(date);
    date = nextChargeDate(anchored, new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
  }
  return dates;
}

export interface PaymentYear {
  year: number;
  charged: number; // charges recorded (or bills posted) with a date in the year
  pending: number; // charges of the year not recorded yet
  price: number; // the amount assumed for each pending charge
  soFar: number; // recorded charges dated before today
  toCome: number; // pending × price, plus bills already posted for today or later
  estimated: number; // the part of toCome that is a guess (variable bills)
  total: number; // soFar + toCome
}

// What one payment costs in today's calendar year, in its billing currency:
// the charges on record plus the ones still due by 31 December.
// - Fixed: past charges count only if recorded, so one the user removed stays
//   out; every date from today on is pending at the current price.
// - Variable: every date since its first charge without a bill is pending, at
//   this year's average bill (the latest bill when none is posted this year).
// Nothing is pending from the payment's end date on.
// `charges` are this payment's charges. Other years add no money, but a bill
// dated across New Year can settle a charge of this one.
export function paymentYear(payment: PayableLike, charges: BillLike[], today: Date): PaymentYear {
  const year = today.getFullYear();
  const variable = isVariable(payment);
  const inYear = charges.filter((charge) => parseDateOnly(charge.due_date).getFullYear() === year);
  const sum = (rows: BillLike[]) => rows.reduce((total, row) => total + row.amount, 0);
  const soFar = sum(inYear.filter((charge) => parseDateOnly(charge.due_date) < startOfDay(today)));

  const start = parseDateOnly(payment.start_date);
  const earliest = variable ? new Date(year, 0, 1) : startOfDay(today);
  const from = start > earliest ? start : earliest;
  const scheduled = chargeDatesBetween(payment, from, new Date(year, 11, 31)).length;
  // By count, not date, so extra or uneven bills don't leave gaps to estimate.
  const covered = charges.filter((charge) => {
    const date = variable ? settledCharge(payment, charge) : parseDateOnly(charge.due_date);
    return date >= from && date.getFullYear() === year;
  }).length;
  const pending = Math.max(0, scheduled - covered);

  const price = variable && inYear.length > 0 ? sum(inYear) / inYear.length : payment.amount;
  const unrecorded = pending * price;
  const toCome = sum(inYear) - soFar + unrecorded;
  return {
    year,
    charged: inYear.length,
    pending,
    price,
    soFar,
    toCome,
    estimated: variable ? unrecorded : 0,
    total: soFar + toCome,
  };
}

// What the payment costs per month at its current rate, in its billing
// currency: the normalized amount, or for a variable bill a full year (posted
// bills, every other charge at their average) spread over twelve months.
export function monthlyEquivalent(payment: PayableLike, bills: BillLike[], year: number): number {
  if (!isVariable(payment)) return monthlyAmount(payment.amount, payment.frequency);
  const inYear = bills.filter((bill) => parseDateOnly(bill.due_date).getFullYear() === year);
  const actual = inYear.reduce((sum, bill) => sum + bill.amount, 0);
  const average = inYear.length > 0 ? actual / inYear.length : payment.amount;
  const missing = Math.max(0, chargeDatesInYear(payment, year).length - inYear.length);
  return (actual + missing * average) / 12;
}

// How many days past a charge date a bill still counts as that charge's.
// Dated any later, it is the next charge's bill, posted early. Bills come out
// ahead of their due date, so a monthly one leans towards the next charge.
const LATE_DAYS: Record<Frequency, number> = {
  weekly: 3,
  '4weeks': 7,
  monthly: 7,
  quarterly: 30,
  yearly: 180,
};

// The charge date a posted bill settles. Its own date can be off the schedule:
// with charges on the 25th, a bill dated 10 Dec settles 25 Dec. Bills from
// before the first charge settle the schedule projected back.
export function settledCharge(payment: RecurringLike, bill: BillLike): Date {
  const { start_date, frequency } = payment;
  const due = parseDateOnly(bill.due_date);
  const from = new Date(due.getFullYear(), due.getMonth(), due.getDate() - LATE_DAYS[frequency]);
  return nextChargeDate({ start_date: anchorOnOrBefore({ start_date, frequency }, from), frequency }, from);
}

function settledDays(payment: RecurringLike, bills: BillLike[]): Set<string> {
  return new Set(bills.map((bill) => formatDateOnly(settledCharge(payment, bill))));
}

// The first charge of a variable bill on or after `from` that no posted bill
// settles, or null when the payment ends first.
export function nextUnposted(payment: RecurringLike, bills: BillLike[], from: Date): Date | null {
  const settled = settledDays(payment, bills);
  let date = nextCharge(payment, from);
  while (date && settled.has(formatDateOnly(date))) {
    date = nextCharge(payment, new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
  }
  return date;
}

export interface DueCharge {
  date: Date;
  amount: number; // in the payment's billing currency
  estimated: boolean; // a variable bill not posted yet: amount is its last bill
}

// The next charge on or after `from`: for a variable bill, a bill posted ahead
// (on its own date) or the next charge without one, whichever is first.
export function nextDue(payment: PayableLike, bills: BillLike[], from: Date): DueCharge | null {
  if (!isVariable(payment)) {
    const date = nextCharge(payment, from);
    return date && { date, amount: payment.amount, estimated: false };
  }
  const open = nextUnposted(payment, bills, from);
  const due: DueCharge[] = open ? [{ date: open, amount: payment.amount, estimated: true }] : [];
  return [...due, ...postedAhead(payment, bills, from)].sort(byDate)[0] ?? null;
}

// Every charge in the window [from, from + days], sorted by date. A posted
// bill takes the place of the charge it settles, on the bill's own date; once
// that date has passed, nothing is due for it any more.
export function dueCharges<T extends PayableLike>(
  payments: T[],
  billsOf: (payment: T) => BillLike[],
  days: number,
  from: Date,
): (DueCharge & { payment: T })[] {
  const fromDay = startOfDay(from);
  const limit = new Date(fromDay.getFullYear(), fromDay.getMonth(), fromDay.getDate() + days);
  return payments
    .flatMap((payment) => {
      const variable = isVariable(payment);
      const bills = variable ? billsOf(payment) : [];
      const settled = settledDays(payment, bills);
      const scheduled = upcomingCharges([payment], days, fromDay)
        .filter(({ date }) => !settled.has(formatDateOnly(date)))
        .map(({ date }) => ({ date, amount: payment.amount, estimated: variable }));
      const posted = postedAhead(payment, bills, fromDay).filter(({ date }) => date <= limit);
      return [...scheduled, ...posted].map((charge) => ({ payment, ...charge }));
    })
    .sort(byDate);
}

const byDate = (a: DueCharge, b: DueCharge) => a.date.getTime() - b.date.getTime();

function postedAhead(payment: RecurringLike, bills: BillLike[], from: Date): DueCharge[] {
  return bills
    .map((bill) => ({ date: parseDateOnly(bill.due_date), amount: bill.amount, estimated: false }))
    .filter(({ date }) => date >= startOfDay(from) && chargesOn(payment, date));
}
