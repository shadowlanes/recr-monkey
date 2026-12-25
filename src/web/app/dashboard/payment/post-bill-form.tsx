'use client';

import { useState } from 'react';
import { useData } from '../../contexts/data-context';
import { BillAmount, RecurringPayment } from '../../types';
import { formatNearDay } from '../../lib/dates';
import { nextUnposted } from '../../lib/bills';
import { formatDateOnly, parseDateOnly, startOfDay } from '../../lib/upcoming';
import Button from '../../components/ui/button';
import { useNotice } from '../../components/ui/notice';
import { Field, Input } from '../../components/ui/field';
import ErrorBanner from '../../components/ui/error-banner';

interface PostBillFormProps {
  payment: RecurringPayment;
  history: BillAmount[];
}

/** Amount + due date for a bill that varies, on its page. One paid by hand has DueSection instead. */
export default function PostBillForm({ payment, history }: PostBillFormProps) {
  const { postBill } = useData();
  const { notify } = useNotice();
  const [amount, setAmount] = useState('');
  // A bill usually arrives before it is due: default to the next charge without one.
  const [due, setDue] = useState(() =>
    formatDateOnly(nextUnposted(payment, history, startOfDay(new Date())) ?? new Date()),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await postBill({ payment_id: payment.id, amount: parseFloat(amount), due_date: due });
      notify(`Bill posted for ${formatNearDay(parseDateOnly(due))}`);
      setAmount('');
    } catch (err) {
      setError(`Posting failed: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <ErrorBanner message={error} />
      <div className="flex flex-wrap items-end gap-x-3">
        <div className="flex-[1_1_160px] min-w-0">
          <Field label={`Amount on this bill (${payment.currency})`} htmlFor="post-bill-amount">
            <Input
              id="post-bill-amount"
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={String(payment.amount)}
              className="font-mono tnum bg-surface"
              required
            />
          </Field>
        </div>
        <div className="flex-[0_1_170px] min-w-[150px]">
          <Field label="Due on" htmlFor="post-bill-due">
            <Input
              id="post-bill-due"
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="bg-surface"
              required
            />
          </Field>
        </div>
        <div className="flex gap-2 mb-4">
          <Button type="submit" disabled={saving}>
            Post bill
          </Button>
        </div>
      </div>
    </form>
  );
}
