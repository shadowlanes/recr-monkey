'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useData } from '../../contexts/data-context';
import { useGoogleTasks } from '../../contexts/google-tasks-context';
import type { PaymentInput } from '../../lib/api-client';
import { RecurringPayment } from '../../types';
import { Frequency, SUPPORTED_CURRENCIES, FREQUENCY_LABEL } from '../../lib/money';
import { AmountType, PaymentKind, isPaidByHand } from '../../lib/bills';
import { CATEGORIES, DEFAULT_CATEGORY, categoryColor } from '../../lib/categories';
import { suggestCategory } from '../../lib/autoCategory';
import { formatDateOnly, trialEnd, trialLength, type TrialLength } from '../../lib/upcoming';
import Button, { buttonClass } from '../../components/ui/button';
import ChipGroup from '../../components/ui/chip-group';
import SaveBar from '../../components/ui/save-bar';
import { Field, Input, Select, optionDot } from '../../components/ui/field';
import SourceForm from '../source-form';
import TrialFields, { isTrialCount } from './trial-fields';
import ErrorBanner from '../../components/ui/error-banner';

const NAME_SUGGESTIONS = [
  'Netflix',
  'Spotify',
  'YouTube Premium',
  'iCloud+',
  'Amazon Prime',
  'Disney+ Hotstar',
  'Claude Pro',
  'Gym membership',
  'Rent',
];

const NEW_SOURCE = '__new__';

interface FormState {
  name: string;
  amount: string;
  currency: string;
  frequency: Frequency;
  category: string;
  sourceId: string;
  startDate: string;
  kind: PaymentKind;
  amountType: AmountType;
  autopay: boolean;
  /** It starts with a free trial: startDate then follows from the three below. */
  trial: boolean;
  trialStart: string;
  /** As typed: how many `trialUnit`s it lasts. */
  trialCount: string;
  trialUnit: TrialLength['unit'];
}

/** Its free trial can still be changed: the first charge has not come. */
const onTrial = (payment: RecurringPayment) =>
  Boolean(payment.trial_start) && payment.start_date > formatDateOnly(new Date());

function toForm(payment: RecurringPayment): FormState {
  const length = trialLength(payment);
  return {
    name: payment.name,
    amount: String(payment.amount),
    currency: payment.currency,
    frequency: payment.frequency,
    category: payment.category || DEFAULT_CATEGORY,
    sourceId: payment.payment_source_id || '',
    startDate: payment.start_date,
    kind: payment.kind,
    amountType: payment.amount_type,
    autopay: !isPaidByHand(payment),
    trial: onTrial(payment),
    trialStart: payment.trial_start ?? formatDateOnly(new Date()),
    trialCount: String(length?.count ?? 1),
    trialUnit: length?.unit ?? 'month',
  };
}

function emptyForm(): FormState {
  const lastCurrency = typeof window !== 'undefined' ? localStorage.getItem('lastBillingCurrency') : null;
  return {
    name: '',
    amount: '',
    currency: lastCurrency || 'INR',
    frequency: 'monthly',
    category: DEFAULT_CATEGORY,
    sourceId: '',
    startDate: '',
    kind: 'subscription',
    amountType: 'fixed',
    autopay: false,
    trial: false,
    trialStart: formatDateOnly(new Date()),
    trialCount: '1',
    trialUnit: 'month',
  };
}

const sameForm = (a: FormState, b: FormState) =>
  (Object.keys(a) as (keyof FormState)[]).every((key) => a[key] === b[key]);

/** `current` with what the user left as it was in `from` moved on to `to`. */
const rebase = (current: FormState, from: FormState, to: FormState): FormState =>
  Object.fromEntries(
    (Object.keys(to) as (keyof FormState)[]).map((key) => [key, current[key] === from[key] ? to[key] : current[key]]),
  ) as unknown as FormState;

function toInput(form: FormState): PaymentInput {
  const trial = form.trial && form.kind === 'subscription';
  return {
    name: form.name.trim(),
    amount: parseFloat(form.amount),
    currency: form.currency,
    frequency: form.frequency,
    payment_source_id: form.sourceId || null,
    start_date: trial
      ? formatDateOnly(trialEnd(form.trialStart, { count: Number(form.trialCount), unit: form.trialUnit }))
      : form.startDate,
    trial_start: trial ? form.trialStart : null,
    category: form.kind === 'transfer' ? null : form.category,
    kind: form.kind,
    // A subscription never varies.
    amount_type: form.kind === 'subscription' ? 'fixed' : form.amountType,
    autopay: form.autopay,
  };
}

/** Until a category is picked: what the name suggests, or for a bill, utilities. */
const defaultCategory = (name: string, kind: PaymentKind) =>
  suggestCategory(name) ?? (kind === 'bill' ? 'Utilities' : DEFAULT_CATEGORY);

const KIND_OPTIONS: { value: PaymentKind; label: string }[] = [
  { value: 'subscription', label: 'Subscription' },
  { value: 'bill', label: 'Bill' },
  { value: 'transfer', label: 'Transfer' },
];

const KIND_HINT: Partial<Record<PaymentKind, string>> = {
  transfer: 'A credit card repayment, or moving money to savings. It is listed when due, but never counted as spending.',
};

const PAYERS: { value: 'me' | 'auto'; label: string; description: string }[] = [
  { value: 'me', label: 'I pay it', description: 'It stays on your list until you mark it paid.' },
  { value: 'auto', label: 'Autopay', description: 'It charges itself. Listed only so you know.' },
];

const TRIAL_OPTIONS: { value: 'no' | 'yes'; label: string; description: string }[] = [
  { value: 'no', label: 'No', description: 'It charges from the start.' },
  { value: 'yes', label: 'Yes, it’s free at first', description: 'recr asks you to decide before the first charge.' },
];

const AMOUNT_TYPES: { value: AmountType; label: string; description: string }[] = [
  { value: 'fixed', label: 'Fixed', description: 'Same amount each time, like a phone plan or rent.' },
  { value: 'variable', label: 'Varies', description: 'Changes each time, like electricity or a card balance.' },
];

/** A question answered by picking one of a few described cards. */
function RadioCards<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: { value: T; label: string; description: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="mb-4">
      <legend className="block text-[13px] font-semibold text-ink-soft mb-1.5">{legend}</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <label
              key={option.value}
              className={`flex gap-2.5 items-start rounded-[18px] border-[1.5px] px-3.5 py-3 cursor-pointer transition-colors ${
                selected ? 'border-accent bg-hover' : 'border-line bg-surface hover:bg-hover'
              }`}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="mt-0.5 w-4.5 h-4.5 accent-accent shrink-0"
              />
              <span>
                <span className="block font-bold text-sm">{option.label}</span>
                <span className="block text-xs text-muted mt-0.5 leading-snug">{option.description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

interface PaymentFormProps {
  /** Edit this payment (changes go through the save bar); omit to add one. */
  payment?: RecurringPayment;
  formId: string;
  /** The form's accessible name. */
  label: string;
  /** Where Cancel goes when adding. */
  cancelHref?: string;
  /** Lets the add page retitle itself as the kind changes. */
  onKindChange?: (kind: PaymentKind) => void;
  onSaved: (saved: RecurringPayment) => void;
}

/** Every field of a subscription, bill or transfer, all on the page: the add page and a payment's page share it. */
export default function PaymentForm({ payment, formId, label, cancelHref, onKindChange, onSaved }: PaymentFormProps) {
  const { paymentSources, addRecurringPayment, updateRecurringPayment } = useData();
  const inGoogleTasks = useGoogleTasks().status?.connection?.status === 'connected';
  const editing = Boolean(payment);

  const [baseline, setBaseline] = useState<FormState>(() => (payment ? toForm(payment) : emptyForm()));
  const [form, setForm] = useState<FormState>(baseline);
  // True once the category was chosen by hand (or already set on an edited
  // payment); until then, typing a name auto-fills it.
  const [categoryTouched, setCategoryTouched] = useState(Boolean(payment?.category));
  const [payerTouched, setPayerTouched] = useState(editing);
  const [addingSource, setAddingSource] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The payment can change under the form (posting a bill moves its amount).
  // Follow it, keeping what the user has edited.
  const [syncedWith, setSyncedWith] = useState(payment);
  if (payment && payment !== syncedWith) {
    const next = toForm(payment);
    setSyncedWith(payment);
    setBaseline(next);
    setForm((current) => rebase(current, baseline, next));
  }

  const dirty = editing && !sameForm(form, baseline);

  const set = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));

  const handleNameChange = (name: string) => {
    set(categoryTouched ? { name } : { name, category: defaultCategory(name, form.kind) });
  };

  const handleKindChange = (kind: PaymentKind) => {
    set(categoryTouched ? { kind } : { kind, category: defaultCategory(form.name, kind) });
    onKindChange?.(kind);
  };

  const isBill = form.kind === 'bill';
  const isTransfer = form.kind === 'transfer';
  // A payment that already charges has no trial to set up.
  const canTrial = form.kind === 'subscription' && (!payment || onTrial(payment));
  const hasTrial = canTrial && form.trial;
  const canVary = form.kind !== 'subscription';
  const isVariable = canVary && form.amountType === 'variable';
  // Only a new bill starts at its latest bill; an existing one keeps its own history.
  const datedByLatestBill = isVariable && !editing;
  // What an empty date means when adding.
  const today = new Date();
  const defaultStart = datedByLatestBill ? formatDateOnly(today) : `${today.getFullYear()}-01-01`;
  let dateHint = `Not sure? Any past charge date works. Leave it empty to use 1 January ${today.getFullYear()}.`;
  if (datedByLatestBill) {
    dateHint = 'Leave it empty if it is due today. Future charges are projected from this date.';
  } else if (editing) {
    dateHint = isVariable
      ? 'Future charges are projected from this date. Your posted bills stay as they are.'
      : 'If you change this, charges before the new date are removed and this year’s are redone from it.';
  }
  const editingVariable = payment?.amount_type === 'variable';
  const fromName = !categoryTouched && suggestCategory(form.name) === form.category;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const amount = parseFloat(form.amount);
    if (!form.name.trim() || isNaN(amount) || amount <= 0) {
      setError('A name and a positive amount are required.');
      return;
    }

    if (hasTrial && !form.trialStart) {
      setError('The day the trial started is required.');
      return;
    }

    if (hasTrial && !isTrialCount(form.trialCount)) {
      setError('How long the trial is free for is required, as a whole number.');
      return;
    }

    const input = toInput({ ...form, startDate: form.startDate || defaultStart });
    // A trial that is over stays on record; the form no longer shows it.
    if (payment?.trial_start && !onTrial(payment)) delete input.trial_start;
    // Only what the user changed: the rest may have moved on elsewhere.
    const before = toInput(baseline);
    const changes = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== before[key as keyof PaymentInput]),
    );
    if (payment && Object.keys(changes).length === 0) {
      discard();
      return;
    }

    setSaving(true);
    try {
      const saved = payment
        ? await updateRecurringPayment(payment.id, changes)
        : await addRecurringPayment(input);
      try {
        localStorage.setItem('lastBillingCurrency', form.currency);
      } catch {}
      if (payment) {
        setBaseline(toForm(saved));
        // Keeps what was typed while it was saving.
        setForm((current) => rebase(current, form, toForm(saved)));
      }
      onSaved(saved);
    } catch (err) {
      setError(`Saving failed: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setForm(baseline);
    setCategoryTouched(Boolean(payment?.category));
    setAddingSource(false);
    setError(null);
  };

  // '4weeks' stays selectable only on payments that already use it
  const frequencyOptions = (Object.keys(FREQUENCY_LABEL) as Frequency[])
    .filter((value) => value !== '4weeks' || payment?.frequency === '4weeks' || form.frequency === '4weeks')
    .map((value) => ({ value, label: FREQUENCY_LABEL[value] }));

  return (
    <form id={formId} aria-label={label} onSubmit={handleSubmit}>
      <ErrorBanner message={error} />

      <Field label="What is it?" hint={KIND_HINT[form.kind]}>
        <ChipGroup aria-label="What is it?" options={KIND_OPTIONS} value={form.kind} onChange={handleKindChange} />
      </Field>

      {canVary && (
        <RadioCards
          legend="Is the amount the same every time?"
          name={`${formId}-amount-type`}
          options={AMOUNT_TYPES}
          value={form.amountType}
          onChange={(amountType) => set({ amountType })}
        />
      )}

      <Field
        label="Name"
        htmlFor={`${formId}-name`}
        hint={fromName && !isTransfer ? `Category: ${form.category} (picked from the name)` : undefined}
      >
        <Input
          id={`${formId}-name`}
          list={`${formId}-name-suggestions`}
          value={form.name}
          onChange={(e) => handleNameChange(e.target.value)}
          placeholder={isTransfer ? 'Visa card, savings…' : isBill ? 'Phone, internet, gas…' : 'Netflix, rent, gym…'}
          autoComplete="off"
          required
          autoFocus={!editing}
        />
        <datalist id={`${formId}-name-suggestions`}>
          {NAME_SUGGESTIONS.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </Field>

      <div className="flex gap-3">
        <div className="flex-1 min-w-0">
          <Field label={isVariable ? 'Latest bill amount' : 'Amount'} htmlFor={`${formId}-amount`}>
            <Input
              id={`${formId}-amount`}
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set({ amount: e.target.value })}
              placeholder="649"
              className="font-mono tnum"
              required
            />
          </Field>
        </div>
        <div className="w-28 shrink-0">
          <Field label="Currency" htmlFor={`${formId}-currency`}>
            <Select
              id={`${formId}-currency`}
              value={form.currency}
              onChange={(e) => set({ currency: e.target.value })}
            >
              {SUPPORTED_CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
              {/* An assistant can add others. */}
              {!SUPPORTED_CURRENCIES.includes(form.currency as never) && (
                <option value={form.currency}>{form.currency}</option>
              )}
            </Select>
          </Field>
        </div>
      </div>

      {isVariable && (
        <p className="-mt-2 mb-4 text-xs text-muted">
          {editingVariable
            ? `Changing this corrects your latest bill. To add a new bill, use ${isPaidByHand(payment ?? {}) ? 'the box for what is due' : 'Post a bill'} on this page.`
            : 'Enter your most recent bill. Upcoming charges use it until you post the next one.'}
        </p>
      )}

      <Field label="Billed">
        <ChipGroup
          aria-label="Billing frequency"
          options={frequencyOptions}
          value={form.frequency}
          onChange={(frequency) => set({ frequency })}
        />
      </Field>

      {canTrial && (
        <RadioCards
          legend="Does it start with a free trial?"
          name={`${formId}-trial`}
          options={TRIAL_OPTIONS}
          value={form.trial ? 'yes' : 'no'}
          // Trials nearly always charge the card by themselves.
          onChange={(value) => set({ trial: value === 'yes', ...(!payerTouched && { autopay: value === 'yes' }) })}
        />
      )}

      {hasTrial ? (
        <TrialFields
          idPrefix={formId}
          count={form.trialCount}
          unit={form.trialUnit}
          start={form.trialStart}
          onChange={set}
        />
      ) : (
        <Field
          label={datedByLatestBill ? 'Latest bill due on' : 'First charge date'}
          htmlFor={`${formId}-date`}
          hint={dateHint}
        >
          <Input
            id={`${formId}-date`}
            type="date"
            value={form.startDate}
            onChange={(e) => set({ startDate: e.target.value })}
            required={editing}
          />
        </Field>
      )}

      <RadioCards
        legend="Who makes the payment?"
        name={`${formId}-payer`}
        options={PAYERS.map((payer) =>
          payer.value === 'me' && inGoogleTasks
            ? { ...payer, description: 'It stays on your list, and in your Google Tasks, until you mark it paid.' }
            : payer,
        )}
        value={form.autopay ? 'auto' : 'me'}
        onChange={(payer) => {
          setPayerTouched(true);
          set({ autopay: payer === 'auto' });
        }}
      />

      {!isTransfer && (
        <Field label="Category" htmlFor={`${formId}-category`}>
          <Select
            id={`${formId}-category`}
            value={form.category}
            onChange={(e) => {
              setCategoryTouched(true);
              set({ category: e.target.value });
            }}
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category} style={optionDot(categoryColor(category))}>
                {category}
              </option>
            ))}
            {!CATEGORIES.includes(form.category as never) && (
              <option value={form.category} style={optionDot(categoryColor(form.category))}>
                {form.category}
              </option>
            )}
          </Select>
        </Field>
      )}

      <Field label="Payment source" htmlFor={`${formId}-source`}>
        <Select
          id={`${formId}-source`}
          value={addingSource ? NEW_SOURCE : form.sourceId}
          onChange={(e) => {
            if (e.target.value === NEW_SOURCE) {
              setAddingSource(true);
            } else {
              setAddingSource(false);
              set({ sourceId: e.target.value });
            }
          }}
        >
          <option value="">None</option>
          {paymentSources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name} ···{source.identifier}
            </option>
          ))}
          <hr />
          <option value={NEW_SOURCE} className="font-semibold text-accent">
            + New payment source…
          </option>
        </Select>
        {addingSource && (
          <div className="mt-2.5">
            <SourceForm
              nested
              idPrefix={`${formId}-new-source`}
              onSaved={(created) => {
                set({ sourceId: created.id });
                setAddingSource(false);
              }}
              onCancel={() => setAddingSource(false)}
            />
          </div>
        )}
      </Field>

      {dirty && <SaveBar formId={formId} saving={saving} onDiscard={discard} />}
      {!editing && (
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t-[1.5px] border-line mt-2 pt-5">
          <span className="flex-[1_1_220px] text-[13px] text-muted">
            {isVariable
              ? 'Next, its page opens so you can post earlier bills.'
              : 'You’ll go back where you started, with the new row highlighted.'}
          </span>
          {cancelHref && (
            <Link href={cancelHref} className={buttonClass('ghost')}>
              Cancel
            </Link>
          )}
          <Button type="submit" disabled={saving}>
            Add {hasTrial ? 'free trial' : form.kind}
          </Button>
        </div>
      )}
    </form>
  );
}
