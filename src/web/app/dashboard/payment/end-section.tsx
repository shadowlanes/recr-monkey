'use client';

import React, { useState } from 'react';
import { useData } from '../../contexts/data-context';
import { RecurringPayment } from '../../types';
import { formatDateOnly, hasEnded, nextCharge, parseDateOnly, startOfDay } from '../../lib/upcoming';
import Button from '../../components/ui/button';
import { Field, Input } from '../../components/ui/field';
import { useNotice } from '../../components/ui/notice';

const formatDay = (day: string) =>
  parseDateOnly(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Ends a payment on a date, moves that date, or resumes it. Its history is kept. */
export default function EndSection({ payment }: { payment: RecurringPayment }) {
  const { updateRecurringPayment } = useData();
  const { notify } = useNotice();
  const today = startOfDay(new Date());
  const current = payment.end_date?.slice(0, 10) ?? null;
  const ended = hasEnded(payment, today);
  // Usually paid up to the next charge: end there unless told otherwise.
  const [endDate, setEndDate] = useState(() => current ?? formatDateOnly(nextCharge(payment, today) ?? today));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noun = payment.kind === 'bill' ? 'bill' : 'subscription';

  const save = async (end_date: string | null, message: string) => {
    setSaving(true);
    setError(null);
    try {
      await updateRecurringPayment(payment.id, { ...payment, end_date });
      notify(message);
    } catch (err) {
      setError(`Saving failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const past = endDate <= formatDateOnly(today);
    void save(endDate, `${payment.name} ${past ? 'ended' : 'ends'} on ${formatDay(endDate)}`);
  };

  let hint = 'Nothing is charged from this day on. What you already paid stays in your totals.';
  if (endDate && endDate < formatDateOnly(today) && payment.amount_type === 'fixed') {
    hint = 'Nothing is charged from this day on. Past charges recorded on or after it are removed.';
  }

  return (
    <section aria-labelledby="end-heading" className="card px-6 py-5">
      <h2 id="end-heading" className="font-bold text-[15px]">
        {current ? `${ended ? 'Ended' : 'Ends'} on ${formatDay(current)}` : `End this ${noun}`}
      </h2>
      <p className="text-[13px] text-muted mt-1 mb-3.5">
        {current
          ? ended
            ? 'It no longer counts in your monthly spend. Resuming it won’t charge for the time it was off.'
            : 'It counts in your monthly spend until then.'
          : 'Cancelled it? Set the date it stops. Its history is kept.'}
      </p>
      {error && (
        <p role="alert" className="mb-3 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit}>
        <Field label="End date" htmlFor="end-date" hint={hint}>
          <Input
            id="end-date"
            type="date"
            value={endDate}
            min={payment.start_date.slice(0, 10)}
            onChange={(e) => setEndDate(e.target.value)}
            required
          />
        </Field>
        <div className="flex flex-wrap gap-2.5">
          <Button type="submit" variant="ghost" disabled={saving || endDate === current}>
            {current ? 'Change end date' : `End ${noun}`}
          </Button>
          {current && (
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => save(null, ended ? `Resumed ${payment.name}` : `${payment.name} keeps running`)}
            >
              {ended ? 'Resume' : 'Keep it running'}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
