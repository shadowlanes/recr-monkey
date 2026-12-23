// The made-up month the landing page plays with: nine payments, one of them
// late. Amounts are monthly, so the month's charges are also the monthly number.
import { convert, type Rates } from '../lib/money';

export interface SampleCharge {
  /** Day of the month it is charged */
  day: number;
  name: string;
  amount: number;
  currency: string;
  category: string;
  /** Index into ACCOUNTS */
  account: number;
  /** What a bank statement calls it */
  statement: string;
}

export const ACCOUNTS = [
  { name: 'Visa', detail: 'ends 4021' },
  { name: 'Mastercard', detail: 'ends 8830' },
  { name: 'Bank', detail: 'direct' },
];

export const CHARGES: SampleCharge[] = [
  { day: 1, name: 'Spotify', amount: 139, currency: 'INR', category: 'Entertainment', account: 1, statement: 'PYU*SPOTIFY SI' },
  { day: 4, name: 'Claude', amount: 20, currency: 'USD', category: 'Subscription', account: 0, statement: 'ANTHROPIC, PBC' },
  { day: 7, name: 'du', amount: 389, currency: 'AED', category: 'Utilities', account: 2, statement: 'DU ONLINE PMT' },
  { day: 10, name: 'Netflix', amount: 56, currency: 'AED', category: 'Entertainment', account: 0, statement: 'NETFLIX.COM' },
  { day: 13, name: 'iCloud', amount: 2.99, currency: 'USD', category: 'Tech', account: 1, statement: 'APPLE.COM/BILL' },
  { day: 18, name: 'DEWA', amount: 412, currency: 'AED', category: 'Utilities', account: 2, statement: 'DEWA EPAY' },
  { day: 21, name: 'Figma', amount: 16, currency: 'USD', category: 'Tech', account: 0, statement: 'FIGMA INC' },
  { day: 24, name: 'YouTube', amount: 149, currency: 'INR', category: 'Entertainment', account: 1, statement: 'GOOGLE*YT PREM' },
  { day: 28, name: 'Strava', amount: 11.99, currency: 'USD', category: 'Health', account: 0, statement: 'STRAVA INC' },
];

/** The electricity bill's last months, the latest being this month's. */
export const DEWA_BILLS = [
  { month: 'Aug', amount: 398 },
  { month: 'Sep', amount: 441 },
  { month: 'Oct', amount: 365 },
  { month: 'Nov', amount: 318 },
  { month: 'Dec', amount: 412 },
];

export const LATE_PAYMENT = 'du';
export const LATE_LABEL = '5 days late';

// Fixed on purpose: the page must not wait for, or change with, live rates.
const RATES: Rates = { base: 'USD', rates: { USD: 1, AED: 3.67, INR: 90 }, fetched_at: '' };

export const inCurrency = (charge: SampleCharge, currency: string) =>
  convert(charge.amount, charge.currency, currency, RATES);

export const totalIn = (currency: string, charges = CHARGES) =>
  charges.reduce((sum, charge) => sum + inCurrency(charge, currency), 0);
