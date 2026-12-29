import { RecurringPayment } from '../types';
import { formatNearDay } from './dates';
import { parseDateOnly, startOfDay, trialLength, trialState, type TrialLength } from './upcoming';

/** "30 days" */
const lengthLabel = ({ count, unit }: TrialLength) => `${count} ${unit}${count === 1 ? '' : 's'}`;

/** The user is asked to decide from this many days before the trial ends. */
const REMIND_DAYS = 2;

const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));

export interface Trial {
  /** "30 days"; empty when there is no trial. */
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
  const length = trialLength(payment);
  const total = Math.max(1, daysBetween(start, end));
  const daysLeft = Math.max(0, daysBetween(startOfDay(today), end));
  return {
    length: length ? lengthLabel(length) : '',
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
