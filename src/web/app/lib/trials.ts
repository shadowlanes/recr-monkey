import { RecurringPayment } from '../types';
import { formatNearDay } from './dates';
import type { Frequency } from './money';
import { parseDateOnly, startOfDay, trialCycles, trialState } from './upcoming';

const CYCLE: Record<Frequency, [one: string, many: string]> = {
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
  '4weeks': ['4-week cycle', '4-week cycles'],
  quarterly: ['quarter', 'quarters'],
  yearly: ['year', 'years'],
};

/** "3 months", for a trial of three monthly billing cycles. */
export const cyclesLabel = (cycles: number, frequency: Frequency) =>
  `${cycles} ${CYCLE[frequency][cycles === 1 ? 0 : 1]}`;

/** The user is asked to decide from this many days before the trial ends. */
const REMIND_DAYS = 2;

const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));

export interface Trial {
  /** "3 months"; empty when it is not a whole number of cycles any more. */
  length: string;
  daysLeft: number;
  /** How much of it has passed, 0 to 100. */
  progress: number;
  /** When it ends: the first charge. */
  end: Date;
  lastDayToCancel: Date;
}

export function trialOf(payment: RecurringPayment, today: Date): Trial {
  const end = parseDateOnly(payment.start_date);
  const start = parseDateOnly(payment.trial_start ?? payment.start_date);
  const cycles = trialCycles(payment);
  const total = Math.max(1, daysBetween(start, end));
  const daysLeft = Math.max(0, daysBetween(startOfDay(today), end));
  return {
    length: cycles ? cyclesLabel(cycles, payment.frequency) : '',
    daysLeft,
    progress: Math.min(100, Math.max(0, ((total - daysLeft) / total) * 100)),
    end,
    lastDayToCancel: new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1),
  };
}

/** Whether to ask now: the trial is about to end, or ended without an answer. */
export function needsDecision(payment: RecurringPayment, today: Date): boolean {
  const state = trialState(payment, today);
  return state === 'unanswered' || (state === 'undecided' && trialOf(payment, today).daysLeft <= REMIND_DAYS);
}

/** "Mon, 28 Dec" */
export const formatTrialDay = (date: Date) => formatNearDay(date, { weekday: 'short' });
