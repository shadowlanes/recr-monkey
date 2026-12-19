'use client';

import React, { useState } from 'react';
import { useData } from '../../contexts/data-context';
import { useGoogleTasks } from '../../contexts/google-tasks-context';
import { BillAmount, RecurringPayment } from '../../types';
import { DueCharge, isVariable } from '../../lib/bills';
import { formatMoney } from '../../lib/money';
import { formatDateOnly, parseDateOnly } from '../../lib/upcoming';
import Button from '../../components/ui/button';
import { Field, Input } from '../../components/ui/field';

const formatDay = (date: Date) =>
  date.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });

/**
 * The charge the user has to pay next, oldest first, on the page of a payment
 * that is not on autopay. Marking it paid can be undone until the next one is
 * shown.
 */
export default function DueSection({ payment, due }: { payment: RecurringPayment; due: DueCharge | null }) {
  const { undoPaid } = useData();
  const { status } = useGoogleTasks();
  const [paid, setPaid] = useState<BillAmount | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!paid && !due) return null;

  const handleUndo = async () => {
    if (!paid) return;
    setUndoing(true);
    setError(null);
    try {
      await undoPaid(paid.id);
      setPaid(null);
    } catch (err) {
      setError(`Undoing failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setUndoing(false);
    }
  };

  const late = !paid && due?.late;
  const task =
    !paid && due && status?.tasks.find((t) => t.payment_id === payment.id && t.due_date === formatDateOnly(due.date));
  return (
    <section aria-labelledby="due-heading" className="bg-hero rounded-[28px] px-6 py-5.5">
      <h2 id="due-heading" className="font-display font-extrabold text-xl tracking-tight">
        {paid ? `Paid: ${formatMoney(paid.amount, payment.currency)}` : `${late ? 'Late: was due' : 'Due'} ${formatDay(due!.date)}`}
      </h2>
      {error && (
        <p role="alert" className="mt-3 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}
      {paid ? (
        <>
          <p className="text-sm text-ink-soft mt-1 mb-4">
            The charge of {formatDay(parseDateOnly(paid.due_date))} is off your list.
            {due && (due.late ? ' Another one is late.' : ` The next one is due ${formatDay(due.date)}.`)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={handleUndo} disabled={undoing}>
              Undo
            </Button>
            {due && (
              <Button variant="ghost" onClick={() => setPaid(null)} disabled={undoing}>
                Show the next one
              </Button>
            )}
          </div>
        </>
      ) : (
        <PayForm
          key={`${formatDateOnly(due!.date)}-${due!.amount}`}
          payment={payment}
          due={due!}
          onPaid={setPaid}
        />
      )}
      {task && (
        <p className="text-[13px] text-ink-soft mt-3.5">
          In your{' '}
          {task.url ? (
            <a href={task.url} target="_blank" rel="noreferrer" className="font-semibold underline hover:text-accent">
              Google Tasks
            </a>
          ) : (
            'Google Tasks'
          )}
          {isVariable(payment)
            ? ': change the amount there if it is different, and ticking it marks it paid too.'
            : ': ticking it there marks it paid too.'}
        </p>
      )}
    </section>
  );
}

function PayForm({
  payment,
  due,
  onPaid,
}: {
  payment: RecurringPayment;
  due: DueCharge;
  onPaid: (bill: BillAmount) => void;
}) {
  const { markPaid, postBill } = useData();
  const variable = isVariable(payment);
  const [amount, setAmount] = useState(String(due.amount));
  const [dueDate, setDueDate] = useState(() => formatDateOnly(due.date));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (paid: boolean) => {
    setError(null);
    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0 || !dueDate) {
      setError('A positive amount and a due date are required.');
      return;
    }
    const input = { payment_id: payment.id, amount: value, due_date: dueDate };
    setSaving(true);
    try {
      if (paid) onPaid(await markPaid(input));
      else await postBill({ ...input, paid: false });
    } catch (err) {
      setError(`Saving failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      setSaving(false);
    }
  };

  const money = formatMoney(due.amount, payment.currency);
  let hint = `${money}. Pay it, then mark it paid to take it off your list.`;
  if (variable) {
    hint = due.estimated
      ? `${money} is your last bill. Enter this one if it is different.`
      : 'The bill is in. It stays on your list until you mark it paid.';
  }

  return (
    <form
      aria-label="Mark paid"
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        void save(true);
      }}
    >
      <p className="text-sm text-ink-soft mt-1 mb-4">{hint}</p>
      {error && (
        <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}
      {variable && (
        <div className="flex flex-wrap gap-x-3">
          <div className="flex-[1_1_160px] min-w-0">
            <Field label={`Amount on this bill (${payment.currency})`} htmlFor="due-amount">
              <Input
                id="due-amount"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="font-mono tnum bg-surface"
                required
              />
            </Field>
          </div>
          {/* A posted bill keeps its date: another date would be another bill. */}
          {due.estimated && (
            <div className="flex-[0_1_170px] min-w-[150px]">
              <Field label="Due on" htmlFor="due-date">
                <Input
                  id="due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="bg-surface"
                  required
                />
              </Field>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          Mark paid
        </Button>
        {variable && (
          <Button variant="ghost" onClick={() => save(false)} disabled={saving}>
            {due.estimated ? 'Not paid yet, save amount' : 'Save amount'}
          </Button>
        )}
      </div>
    </form>
  );
}
