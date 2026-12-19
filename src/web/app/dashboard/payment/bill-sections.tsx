'use client';

import React, { useState } from 'react';
import { useData } from '../../contexts/data-context';
import { BillAmount, RecurringPayment } from '../../types';
import { billPeriods } from '../../lib/bill-periods';
import { isPaidByHand, isVariable, paymentYear } from '../../lib/bills';
import { formatMoney } from '../../lib/money';
import { categoryColor, categoryOf } from '../../lib/categories';
import { parseDateOnly, startOfDay } from '../../lib/upcoming';
import Button from '../../components/ui/button';
import { Input } from '../../components/ui/field';

const formatDay = (dateStr: string) =>
  parseDateOnly(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const cardHeading = 'font-display font-extrabold text-xl tracking-tight';

/**
 * A chart of the bills so far, over a span that suits how often they come
 * (`billPeriods`), and the numbers that go with it.
 */
export function BillStats({ payment, history }: { payment: RecurringPayment; history: BillAmount[] }) {
  const today = startOfDay(new Date());
  const year = today.getFullYear();
  const stats = paymentYear(payment, history, today);
  const money = (value: number) => formatMoney(value, payment.currency);

  const { title, unit, periods } = billPeriods(payment.frequency, history, today);
  const posted = periods.filter((period) => period.total > 0);
  const max = Math.max(0, ...periods.map((period) => period.total));
  const low = posted.length > 0 ? Math.min(...posted.map((period) => period.total)) : 0;
  const total = posted.reduce((sum, period) => sum + period.total, 0);
  const columns = { gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` };
  // One calendar year says little about a yearly bill: sum up the chart instead.
  const numbers =
    unit === 'year'
      ? [
          ['Average a year', posted.length > 0 ? money(total / posted.length) : '—'],
          [`${periods.length}-year total`, posted.length > 0 ? money(total) : '—'],
        ]
      : [
          [`${year} average`, stats.charged > 0 ? money(stats.price) : '—'],
          [`${year} so far`, stats.charged > 0 ? money(stats.soFar) : '—'],
        ];

  return (
    <section aria-labelledby="bill-stats-heading" className="card px-6 py-5.5">
      <h2 id="bill-stats-heading" className={`${cardHeading} mb-4`}>
        {title}
      </h2>
      {posted.length === 0 ? (
        <p className="text-sm text-muted">No bills posted in this time.</p>
      ) : (
        <>
          <div
            role="img"
            aria-label={`${posted.length} ${unit}${posted.length === 1 ? '' : 's'} with bills, from ${money(low)} to ${money(max)}`}
            className="h-32 grid gap-1.5 sm:gap-2.5 items-end border-b-[1.5px] border-line"
            style={columns}
          >
            {periods.map(({ label, total }, index) => (
              <span
                key={`${index}-${label}`}
                className={`block rounded-t-lg rounded-b-sm ${total > 0 ? '' : 'bg-line'}`}
                style={{
                  height: total > 0 ? `${(total / max) * 100}%` : '4px',
                  background: total > 0 ? categoryColor(categoryOf(payment)) : undefined,
                }}
              />
            ))}
          </div>
          <div aria-hidden className="grid gap-1.5 sm:gap-2.5 mt-1.5" style={columns}>
            {periods.map(({ label }, index) => (
              <span
                key={`${index}-${label}`}
                className="text-center text-[11px] font-semibold text-muted whitespace-nowrap"
              >
                {label}
              </span>
            ))}
          </div>
        </>
      )}
      <dl aria-label="Bill totals" className="grid grid-cols-3 gap-2.5 mt-4">
        {[
          ['Last bill', money(payment.amount)],
          ...numbers,
        ].map(([label, value]) => (
          <div key={label} className="bg-bg rounded-2xl px-3.5 py-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-mono tnum font-medium text-[15px] mt-0.5">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * Every posted bill, or every recorded charge of a fixed payment, newest first,
 * grouped by year; each can be removed with two clicks.
 */
export function BillHistory({ payment, history }: { payment: RecurringPayment; history: BillAmount[] }) {
  const { deleteBill } = useData();
  const variable = isVariable(payment);
  const noun = variable ? 'bill' : 'charge';
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const years = new Map<number, BillAmount[]>();
  for (const bill of history) {
    const year = parseDateOnly(bill.due_date).getFullYear();
    years.set(year, [...(years.get(year) ?? []), bill]);
  }

  const handleRemove = async (billId: string) => {
    if (confirming !== billId) {
      setConfirming(billId);
      return;
    }
    setError(null);
    try {
      await deleteBill(billId);
      setConfirming(null);
    } catch {
      setError(`Removing the ${noun} failed. Try again.`);
    }
  };

  return (
    <section aria-labelledby="all-bills-heading" className="card px-6 py-5.5">
      <h2 id="all-bills-heading" className={`${cardHeading} mb-1`}>
        {variable ? 'All bills' : 'Past charges'}
      </h2>
      {!variable && (
        <p className="text-[13px] text-muted">
          Recorded for you once each charge date passes. Remove any you weren&apos;t charged.
        </p>
      )}
      {error && (
        <p role="alert" className="my-3 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}
      {history.length === 0 && <p className="text-sm text-muted mt-2">{variable ? 'No bills posted yet.' : 'None yet.'}</p>}
      {[...years.entries()].map(([year, rows]) => (
        <section key={year} aria-label={`${variable ? 'Bills' : 'Charges'} in ${year}`}>
          <h3 className="mt-4 mb-1 text-xs font-bold uppercase tracking-[0.08em] text-muted">
            {year} ·{' '}
            <span className="font-mono tnum tracking-normal">
              {formatMoney(
                rows.reduce((sum, bill) => sum + bill.amount, 0),
                payment.currency,
              )}
            </span>
          </h3>
          <ul>
            {rows.map((bill) => {
              const day = formatDay(bill.due_date);
              const armed = confirming === bill.id;
              return (
                <li key={bill.id} className="flex flex-wrap items-center gap-3 py-1.5 border-b border-line text-sm">
                  <span className="flex-1 font-mono tnum">
                    {day}
                    {isPaidByHand(payment) && bill.paid === false && (
                      <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-note px-2 py-0.5 font-sans text-[11px] font-semibold text-note-ink">
                        not paid
                      </span>
                    )}
                    {bill.amount_confirmed === false && (
                      <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-note px-2 py-0.5 font-sans text-[11px] font-semibold text-note-ink">
                        amount not confirmed
                      </span>
                    )}
                  </span>
                  <span className="font-mono tnum font-medium">{formatMoney(bill.amount, payment.currency)}</span>
                  <Button
                    variant={armed ? 'danger' : 'ghost'}
                    size="sm"
                    className="min-w-21"
                    onClick={() => handleRemove(bill.id)}
                    aria-label={armed ? `Confirm removing the ${day} ${noun}` : `Remove the ${day} ${noun}`}
                  >
                    {armed ? 'Confirm' : 'Remove'}
                  </Button>
                  {bill.amount_confirmed === false && <ConfirmAmount bill={bill} day={day} currency={payment.currency} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}

/** A charge ticked in Google Tasks took the last bill's amount: is it right? */
function ConfirmAmount({ bill, day, currency }: { bill: BillAmount; day: string; currency: string }) {
  const { setBillAmount } = useData();
  const [amount, setAmount] = useState(String(bill.amount));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await setBillAmount(bill.id, parseFloat(amount));
    } catch (err) {
      setError(`Saving failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      setSaving(false);
    }
  };

  return (
    <form
      aria-label={`Confirm the ${day} amount`}
      onSubmit={handleSubmit}
      className="basis-full flex flex-wrap items-center gap-2.5 bg-hover rounded-2xl px-3.5 py-3 mb-1.5"
    >
      <span className="flex-[1_1_180px] text-[13px] text-ink-soft">
        You ticked this in Google Tasks, so it has your last bill&apos;s amount. Correct it if it was different.
      </span>
      <Input
        type="number"
        min="0.01"
        step="0.01"
        inputMode="decimal"
        aria-label={`Amount of the ${day} bill (${currency})`}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        className="font-mono tnum bg-surface w-32!"
        required
      />
      <Button type="submit" size="sm" disabled={saving}>
        Confirm
      </Button>
      {error && (
        <p role="alert" className="basis-full text-danger text-[13px] font-medium">
          {error}
        </p>
      )}
    </form>
  );
}
