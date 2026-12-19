'use client';

import React, { useState } from 'react';
import { useData } from '../contexts/data-context';
import { RecurringPayment } from '../types';
import { nextUnposted } from '../lib/bills';
import { formatDateOnly, parseDateOnly, startOfDay } from '../lib/upcoming';
import Button from '../components/ui/button';
import { useNotice } from '../components/ui/notice';
import { Field, Input } from '../components/ui/field';

interface PostBillFormProps {
  payment: RecurringPayment;
  /** The charge this bill is for; defaults to the next one without a bill. */
  dueDate?: Date;
  /** Prefix for field ids, unique on the page. */
  idPrefix: string;
  onPosted?: () => void;
  /** Shows a Cancel button. */
  onCancel?: () => void;
  autoFocus?: boolean;
}

/** Amount + due date for a variable bill. The agenda row and the bill's page both use it. */
export default function PostBillForm({ payment, dueDate, idPrefix, onPosted, onCancel, autoFocus }: PostBillFormProps) {
  const { postBill, bills } = useData();
  const { notify } = useNotice();
  const [amount, setAmount] = useState('');
  // A bill usually arrives before it is due: default to the next charge without one.
  const [due, setDue] = useState(() =>
    formatDateOnly(
      dueDate ??
        nextUnposted(
          payment,
          bills.filter((bill) => bill.payment_id === payment.id),
          startOfDay(new Date()),
        ) ??
        new Date(),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0 || !due) {
      setError('A positive amount and a due date are required.');
      return;
    }
    setSaving(true);
    try {
      await postBill({ payment_id: payment.id, amount: value, due_date: due });
      notify(
        `Bill posted for ${parseDateOnly(due).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
      );
      setAmount('');
      onPosted?.();
    } catch (err) {
      setError(`Posting failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {error && (
        <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-x-3">
        <div className="flex-[1_1_160px] min-w-0">
          <Field label={`Amount on this bill (${payment.currency})`} htmlFor={`${idPrefix}-amount`}>
            <Input
              id={`${idPrefix}-amount`}
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={String(payment.amount)}
              className="font-mono tnum bg-surface"
              required
              autoFocus={autoFocus}
            />
          </Field>
        </div>
        <div className="flex-[0_1_170px] min-w-[150px]">
          <Field label="Due on" htmlFor={`${idPrefix}-due`}>
            <Input
              id={`${idPrefix}-due`}
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="bg-surface"
              required
            />
          </Field>
        </div>
        <div className="flex gap-2 mb-4">
          {onCancel && (
            <Button variant="ghost" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            Post bill
          </Button>
        </div>
      </div>
    </form>
  );
}
