'use client';

import { useState } from 'react';
import { useData } from '../../contexts/data-context';
import { BillAmount, RecurringPayment } from '../../types';
import { isVariable, paymentYear } from '../../lib/bills';
import { formatMoney } from '../../lib/money';
import { categoryColor } from '../../lib/categories';
import { parseDateOnly, startOfDay } from '../../lib/upcoming';
import Button from '../../components/ui/button';

const formatDay = (dateStr: string) =>
  parseDateOnly(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const cardHeading = 'font-display font-extrabold text-xl tracking-tight';

/**
 * The last 12 months of bills (up to the latest posted one, which may be
 * ahead of today) and this year's numbers, as the totals count them.
 */
export function BillStats({ payment, history }: { payment: RecurringPayment; history: BillAmount[] }) {
  const today = startOfDay(new Date());
  const year = today.getFullYear();
  const stats = paymentYear(payment, history, today);
  const money = (value: number) => formatMoney(value, payment.currency);

  const latest = history.length > 0 ? parseDateOnly(history[0].due_date) : today;
  const end = latest > today ? latest : today;
  const months = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(end.getFullYear(), end.getMonth() - 11 + index, 1);
    const total = history
      .filter((bill) => {
        const due = parseDateOnly(bill.due_date);
        return due.getFullYear() === date.getFullYear() && due.getMonth() === date.getMonth();
      })
      .reduce((sum, bill) => sum + bill.amount, 0);
    return { date, total };
  });
  const posted = months.filter((month) => month.total > 0);
  const max = Math.max(0, ...months.map((month) => month.total));
  const low = posted.length > 0 ? Math.min(...posted.map((month) => month.total)) : 0;

  return (
    <section aria-labelledby="bill-stats-heading" className="card px-6 py-5.5">
      <h2 id="bill-stats-heading" className={`${cardHeading} mb-4`}>
        Last 12 months
      </h2>
      {posted.length === 0 ? (
        <p className="text-sm text-muted">No bills posted in the last 12 months.</p>
      ) : (
        <>
          <div
            role="img"
            aria-label={`${posted.length} month${posted.length === 1 ? '' : 's'} with bills, from ${money(low)} to ${money(max)}`}
            className="h-32 grid grid-cols-12 gap-1.5 sm:gap-2.5 items-end border-b-[1.5px] border-line"
          >
            {months.map(({ date, total }) => (
              <span
                key={date.getTime()}
                className={`block rounded-t-lg rounded-b-sm ${total > 0 ? '' : 'bg-line'}`}
                style={{
                  height: total > 0 ? `${(total / max) * 100}%` : '4px',
                  background: total > 0 ? categoryColor(payment.category) : undefined,
                }}
              />
            ))}
          </div>
          <div aria-hidden className="grid grid-cols-12 gap-1.5 sm:gap-2.5 mt-1.5">
            {months.map(({ date }) => (
              <span key={date.getTime()} className="text-center text-[11px] font-semibold text-muted">
                {date.toLocaleDateString('en-IN', { month: 'short' }).slice(0, 1)}
              </span>
            ))}
          </div>
        </>
      )}
      <dl aria-label={`${year} bills`} className="grid grid-cols-3 gap-2.5 mt-4">
        {[
          ['Last bill', money(payment.amount)],
          [`${year} average`, stats.charged > 0 ? money(stats.price) : '—'],
          [`${year} so far`, stats.charged > 0 ? money(stats.soFar) : '—'],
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
                <li key={bill.id} className="flex items-center gap-3 py-1.5 border-b border-line text-sm">
                  <span className="flex-1 font-mono tnum">{day}</span>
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
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
