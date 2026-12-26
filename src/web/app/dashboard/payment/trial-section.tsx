'use client';

import { useState } from 'react';
import { useData } from '../../contexts/data-context';
import { RecurringPayment } from '../../types';
import type { PaymentInput } from '../../lib/api-client';
import { formatMoney, FREQUENCY_LABEL } from '../../lib/money';
import { formatTrialDay, trialOf } from '../../lib/trials';
import { startOfDay, trialState } from '../../lib/upcoming';
import BrandIcon from '../../components/ui/brand-icon';
import Button from '../../components/ui/button';
import ErrorBanner from '../../components/ui/error-banner';
import { useNotice } from '../../components/ui/notice';

interface TrialSectionProps {
  payment: RecurringPayment;
  /** On the overview: names the payment, and leaves out the progress. */
  compact?: boolean;
  /** After an answer that can still be undone here. */
  onDecided?: () => void;
}

/**
 * Whether the user keeps a free trial. recr can't cancel with the provider, so
 * cancelling says so first. Nothing once the trial is settled and over.
 */
export default function TrialSection({ payment, compact = false, onDecided }: TrialSectionProps) {
  const { updateRecurringPayment } = useData();
  const { notify } = useNotice();
  const [cancelling, setCancelling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = startOfDay(new Date());
  const state = trialState(payment, today);
  if (!state) return null;

  const { name } = payment;
  const { daysLeft, progress, end, lastDayToCancel } = trialOf(payment, today);
  const endDay = formatTrialDay(end);
  const price = `${formatMoney(payment.amount, payment.currency)} ${FREQUENCY_LABEL[payment.frequency].toLowerCase()}`;

  const save = async (changes: Partial<PaymentInput>, message?: string) => {
    setSaving(true);
    setError(null);
    try {
      onDecided?.();
      await updateRecurringPayment(payment.id, changes);
      setCancelling(false);
      if (message) notify(message);
    } catch (err) {
      setError(`Saving failed: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };
  const keep = () => save({ trial_kept: true });
  // Nothing is ever charged when it ends on its first charge date.
  const cancel = () => save({ end_date: payment.start_date });

  const view = {
    undecided: {
      title: compact ? `${name}’s free trial ends ${daysLeft === 1 ? 'tomorrow' : endDay}` : 'Keep it after the trial?',
      text: `Keep it and it charges ${price} from ${endDay}. To stop it, cancel by ${
        daysLeft === 1 ? 'today' : formatTrialDay(lastDayToCancel)
      }.`,
      buttons: (
        <>
          <Button onClick={keep} disabled={saving}>Keep it</Button>
          <Button variant="ghost" onClick={() => setCancelling(true)} disabled={saving}>Cancel it</Button>
        </>
      ),
    },
    kept: {
      title: compact ? `You’re keeping ${name}` : 'You’re keeping it',
      text: `It counts as a subscription, ${price}. First charge on ${endDay}.`,
      buttons: (
        <Button variant="ghost" onClick={() => save({ trial_kept: false })} disabled={saving}>Undo</Button>
      ),
    },
    cancelled: {
      title: compact ? `${name} is cancelled` : 'Cancelled: nothing will be charged',
      text: `${compact ? 'Nothing will be charged. ' : ''}It moves to Ended on ${endDay}.`,
      buttons: (
        <Button variant="ghost" onClick={() => save({ end_date: null })} disabled={saving}>Undo</Button>
      ),
    },
    unanswered: {
      title: `Did ${name} charge you?`,
      text: `The free trial ended on ${endDay}, so recr counts ${price} from that day.`,
      buttons: (
        <>
          <Button onClick={() => save({ trial_kept: true }, `${name} is a subscription now`)} disabled={saving}>
            Yes, I kept it
          </Button>
          <Button
            variant="ghost"
            onClick={() => save({ end_date: payment.start_date }, `${name} ended with its free trial`)}
            disabled={saving}
          >
            No, I had cancelled
          </Button>
        </>
      ),
    },
  }[state];

  const shown =
    cancelling && state === 'undecided'
      ? {
          title: `Cancel it with ${name} first`,
          text: 'recr can’t do that part for you. Once it’s done, say so here and the charge comes off your list.',
          buttons: (
            <>
              <Button onClick={cancel} disabled={saving}>I’ve cancelled it</Button>
              <Button variant="ghost" onClick={() => setCancelling(false)} disabled={saving}>Back</Button>
            </>
          ),
        }
      : view;

  if (compact) {
    return (
      <section
        aria-label={`Free trial: ${name}`}
        className="bg-note text-note-ink rounded-[28px] px-6 py-5 flex flex-wrap items-center gap-x-5 gap-y-4"
      >
        <BrandIcon name={name} category={payment.category} size="lg" />
        <div className="flex-[999_1_300px] min-w-0">
          <h2 className="font-display font-extrabold text-xl tracking-tight">{shown.title}</h2>
          <p className="text-sm text-note-ink-soft mt-1">{shown.text}</p>
          <ErrorBanner message={error} className="mt-3" />
        </div>
        <div className="flex flex-wrap gap-2.5">{shown.buttons}</div>
      </section>
    );
  }

  return (
    <section aria-label="Free trial" className="bg-hero rounded-[28px] px-6 py-5.5">
      <h2 className="font-display font-extrabold text-xl tracking-tight">{shown.title}</h2>
      <p className="text-sm text-ink-soft mt-1">{shown.text}</p>
      {state === 'undecided' && !cancelling && (
        <div className="mt-3.5">
          <div aria-hidden className="h-2.5 rounded-full bg-surface overflow-hidden">
            <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
          <p className="text-[13px] text-ink-soft mt-1.5">
            {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
          </p>
        </div>
      )}
      <ErrorBanner message={error} className="mt-3" />
      <div className="flex flex-wrap gap-2.5 mt-4">{shown.buttons}</div>
      {state === 'undecided' && !cancelling && (
        <p className="text-[13px] text-ink-soft mt-3.5">
          If you do nothing, {name} will probably charge you, so recr counts it as a subscription from {endDay}.
        </p>
      )}
    </section>
  );
}
