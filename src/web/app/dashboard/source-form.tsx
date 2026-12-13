'use client';

import React, { useState } from 'react';
import { useData } from '../contexts/data-context';
import { PaymentSource } from '../types';
import Button from '../components/ui/button';
import InlinePanel from '../components/ui/inline-panel';
import { Field, Input, Select } from '../components/ui/field';

interface SourceFormProps {
  /** Edit this source; omit to add one. */
  source?: PaymentSource;
  /** Prefix for field ids, unique on the page. */
  idPrefix: string;
  onSaved: (source: PaymentSource) => void;
  onCancel: () => void;
  /** Offers Delete (two clicks) when editing. */
  onDeleted?: () => void;
  /**
   * Inside another form (the payment form): render a div, not a nested
   * <form>, and submit on Enter by hand.
   */
  nested?: boolean;
}

/** Add or edit a payment source, in place: Settings rows and the payment form use it. */
export default function SourceForm({ source, idPrefix, onSaved, onCancel, onDeleted, nested = false }: SourceFormProps) {
  const { addPaymentSource, updatePaymentSource, deletePaymentSource } = useData();
  const [form, setForm] = useState({
    name: source?.name ?? '',
    type: source?.type ?? 'credit_card',
    identifier: source?.identifier ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const submit = async () => {
    setError(null);
    if (!form.name.trim() || !/^\d{4}$/.test(form.identifier)) {
      setError('A name and the last 4 digits are required.');
      return;
    }
    const input = {
      name: form.name.trim(),
      type: form.type as PaymentSource['type'],
      identifier: form.identifier,
    };
    setSaving(true);
    try {
      if (source) {
        await updatePaymentSource({ ...source, ...input });
        onSaved({ ...source, ...input });
      } else {
        onSaved(await addPaymentSource(input));
      }
    } catch {
      setError(source ? 'Saving failed. Try again.' : 'Could not add the payment source. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!source || !onDeleted) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setSaving(true);
    try {
      await deletePaymentSource(source.id);
      onDeleted();
    } catch {
      setError('Deleting failed. Try again.');
      setSaving(false);
    }
  };

  const fields = (
    <>
      {error && (
        <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-x-3">
        <div className="flex-[1_1_180px] min-w-0">
          <Field label="Name" htmlFor={`${idPrefix}-name`}>
            <Input
              id={`${idPrefix}-name`}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="HDFC Credit Card"
              autoComplete="off"
              required={!nested}
              className="bg-surface"
            />
          </Field>
        </div>
        <div className="flex-[1_1_140px] min-w-0">
          <Field label="Type" htmlFor={`${idPrefix}-type`}>
            <Select
              id={`${idPrefix}-type`}
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as PaymentSource['type'] })}
              className="bg-surface"
            >
              <option value="credit_card">Credit card</option>
              <option value="debit_card">Debit card</option>
              <option value="bank_account">Bank account</option>
            </Select>
          </Field>
        </div>
        <div className="w-28 shrink-0">
          <Field label="Last 4" htmlFor={`${idPrefix}-identifier`}>
            <Input
              id={`${idPrefix}-identifier`}
              inputMode="numeric"
              pattern={nested ? undefined : '[0-9]{4}'}
              maxLength={4}
              value={form.identifier}
              onChange={(e) => setForm({ ...form, identifier: e.target.value })}
              placeholder="4521"
              required={!nested}
              className="bg-surface font-mono tnum"
            />
          </Field>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {source && onDeleted && (
          <Button variant="danger" size="sm" onClick={handleDelete} disabled={saving}>
            {confirmingDelete ? 'Confirm delete' : 'Delete'}
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button
          type={nested ? 'button' : 'submit'}
          size="sm"
          onClick={nested ? submit : undefined}
          disabled={saving}
        >
          {source ? 'Save' : 'Add source'}
        </Button>
      </div>
    </>
  );

  const label = source ? `Edit ${source.name}` : 'New payment source';

  return (
    <InlinePanel label={label} onClose={onCancel}>
      {nested ? (
        <div
          onKeyDown={(e) => {
            // Enter adds the source instead of submitting the outer form.
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
              e.preventDefault();
              submit();
            }
          }}
        >
          {fields}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {fields}
        </form>
      )}
    </InlinePanel>
  );
}
