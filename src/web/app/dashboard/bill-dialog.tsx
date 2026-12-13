'use client';

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useData } from '../contexts/data-context';
import { RecurringPayment } from '../types';
import { billYear } from '../lib/bills';
import { formatMoney } from '../lib/money';
import { categoryColor } from '../lib/categories';
import { formatDateOnly, nextChargeDate, parseDateOnly, startOfDay } from '../lib/upcoming';
import Dialog from '../components/ui/dialog';
import Button from '../components/ui/button';
import { Field, Input } from '../components/ui/field';

interface BillDialogContextType {
  /** Opens "Post a bill" for a variable bill, due on its next charge unless given. */
  openPost: (payment: RecurringPayment, dueDate?: Date) => void;
}

const BillDialogContext = createContext<BillDialogContextType | undefined>(undefined);

export function useBillDialog() {
  const context = useContext(BillDialogContext);
  if (context === undefined) {
    throw new Error('useBillDialog must be used within a BillDialogProvider');
  }
  return context;
}

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const RECENT_COUNT = 4;

const formatDay = (dateStr: string) =>
  parseDateOnly(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function BillDialogProvider({ children }: { children: React.ReactNode }) {
  const { recurringPayments, bills, postBill, deleteBill } = useData();
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);

  // Always the current row: posting changes the payment's amount.
  const payment = recurringPayments.find((row) => row.id === paymentId) ?? null;
  const history = useMemo(
    () => bills.filter((bill) => bill.payment_id === paymentId),
    [bills, paymentId],
  );

  const openPost = useCallback((target: RecurringPayment, due?: Date) => {
    setPaymentId(target.id);
    setAmount('');
    // A bill usually arrives before it is due: default to the next charge.
    setDueDate(formatDateOnly(due ?? nextChargeDate(target, startOfDay(new Date()))));
    setError(null);
    setConfirmingDelete(null);
  }, []);

  const close = () => {
    setPaymentId(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payment) return;
    setError(null);
    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0 || !dueDate) {
      setError('A positive amount and a due date are required.');
      return;
    }
    setSaving(true);
    try {
      await postBill({ payment_id: payment.id, amount: value, due_date: dueDate });
      close();
    } catch (err) {
      setError(`Posting failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (billId: string) => {
    if (confirmingDelete !== billId) {
      setConfirmingDelete(billId);
      return;
    }
    setError(null);
    try {
      await deleteBill(billId);
      setConfirmingDelete(null);
    } catch {
      setError('Removing the bill failed. Try again.');
    }
  };

  return (
    <BillDialogContext.Provider value={{ openPost }}>
      {children}

      <Dialog open={payment !== null} onClose={close} title={payment ? `Post a bill: ${payment.name}` : ''}>
        {payment && (
          <form onSubmit={handleSubmit}>
            {error && (
              <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
                {error}
              </p>
            )}

            <div className="flex gap-3">
              <div className="flex-1 min-w-0">
                <Field label={`Amount on this bill (${payment.currency})`} htmlFor="bill-amount">
                  <Input
                    id="bill-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={String(payment.amount)}
                    className="font-mono tnum"
                    required
                    autoFocus
                  />
                </Field>
              </div>
              <div className="w-40 shrink-0">
                <Field label="Due on" htmlFor="bill-due">
                  <Input
                    id="bill-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </Field>
              </div>
            </div>
            <p className="text-xs text-muted -mt-2 mb-5">
              Replaces the estimate for that charge. Upcoming charges use your latest bill.
            </p>

            <BillYearPanel payment={payment} history={history} />

            {history.length > 0 && (
              <section aria-labelledby="recent-bills-heading" className="mt-5">
                <h3 id="recent-bills-heading" className="text-[13px] font-semibold text-ink-soft mb-1">
                  Recent bills
                </h3>
                <ul>
                  {history.slice(0, RECENT_COUNT).map((bill) => (
                    <li
                      key={bill.id}
                      className="flex items-center justify-between gap-3 py-2 border-b border-line text-sm"
                    >
                      <span className="font-mono tnum">{formatDay(bill.due_date)}</span>
                      <span className="flex items-center gap-3">
                        <span className="font-mono tnum font-medium">
                          {formatMoney(bill.amount, payment.currency)}
                        </span>
                        <Button
                          variant={confirmingDelete === bill.id ? 'danger' : 'ghost'}
                          size="sm"
                          onClick={() => handleDelete(bill.id)}
                          aria-label={
                            confirmingDelete === bill.id
                              ? `Confirm removing the ${formatDay(bill.due_date)} bill`
                              : `Remove the ${formatDay(bill.due_date)} bill`
                          }
                        >
                          {confirmingDelete === bill.id ? 'Confirm' : 'Remove'}
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="flex justify-end gap-2.5 pt-5">
              <Button variant="ghost" onClick={close} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                Post bill
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </BillDialogContext.Provider>
  );
}

// This year's bills by month, with the average marked, and the year's stats.
function BillYearPanel({
  payment,
  history,
}: {
  payment: RecurringPayment;
  history: { due_date: string; amount: number }[];
}) {
  const year = new Date().getFullYear();
  const stats = billYear(payment, history, year);
  const byMonth = MONTHS.map((_, month) =>
    history
      .filter((bill) => {
        const date = parseDateOnly(bill.due_date);
        return date.getFullYear() === year && date.getMonth() === month;
      })
      .reduce((sum, bill) => sum + bill.amount, 0),
  );
  const max = Math.max(...byMonth, stats.posted > 0 ? stats.average : 0);
  const pct = (value: number) => (max > 0 ? (value / max) * 100 : 0);
  const money = (value: number) => formatMoney(value, payment.currency);

  return (
    <section aria-labelledby="bill-year-heading" className="bg-bg rounded-[22px] px-4.5 pt-4 pb-3.5">
      <h3 id="bill-year-heading" className="font-display font-bold text-[17px] mb-3">
        {year} bills
      </h3>
      {stats.posted === 0 ? (
        <p className="text-sm text-muted mb-1">No bills posted for {year} yet.</p>
      ) : (
        <>
          <div
            role="img"
            aria-label={`${stats.posted} bill${stats.posted === 1 ? '' : 's'} posted in ${year}, averaging ${money(stats.average)}`}
            className="relative h-24 grid grid-cols-12 gap-1.5 items-end"
          >
            <span
              aria-hidden
              className="absolute inset-x-0 border-t-[1.5px] border-dashed border-accent"
              style={{ bottom: `${pct(stats.average)}%` }}
            />
            {byMonth.map((value, month) => (
              <span
                key={month}
                className={`block rounded-t-lg rounded-b-sm ${value > 0 ? '' : 'bg-line'}`}
                style={{
                  height: value > 0 ? `${pct(value)}%` : '4px',
                  background: value > 0 ? categoryColor(payment.category) : undefined,
                }}
              />
            ))}
          </div>
          <div aria-hidden className="grid grid-cols-12 gap-1.5 mt-1.5">
            {MONTHS.map((label, month) => (
              <span key={month} className="text-center text-[11px] font-semibold text-muted">
                {label}
              </span>
            ))}
          </div>
        </>
      )}
      <dl className="grid grid-cols-3 gap-2.5 mt-3.5">
        {[
          ['Last bill', money(payment.amount)],
          [`${year} average`, stats.posted > 0 ? money(stats.average) : '—'],
          [`${year} so far`, stats.posted > 0 ? money(stats.actual) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="bg-surface rounded-2xl px-3 py-2.5">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-mono tnum font-medium text-sm mt-0.5">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
