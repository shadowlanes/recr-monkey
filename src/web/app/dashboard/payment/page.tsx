'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useData } from '../../contexts/data-context';
import { RecurringPayment } from '../../types';
import { formatNearDay } from '../../lib/dates';
import { formatMoney, FREQUENCY_LABEL } from '../../lib/money';
import { isPaidByHand, isVariable, nextDue } from '../../lib/bills';
import BrandIcon from '../../components/ui/brand-icon';
import PayIcon, { payLabel } from '../../components/ui/pay-icon';
import { categoryInk, categoryOf, categorySoft } from '../../lib/categories';
import { formatDateOnly, hasEnded, isFree, parseDateOnly, startOfDay, trialState } from '../../lib/upcoming';
import Button, { buttonClass } from '../../components/ui/button';
import EmptyState from '../../components/ui/empty-state';
import LoadingAnimation from '../../components/loading-animation';
import { useNotice } from '../../components/ui/notice';
import PostBillForm from './post-bill-form';
import DueSection from './due-section';
import { backLabel, safeFrom } from '../routes';
import PaymentForm from './payment-form';
import { BillHistory, BillStats, cardHeading } from './bill-sections';
import EndSection from './end-section';
import TrialSection from './trial-section';
import BackLink from './back-link';
import ErrorBanner from '../../components/ui/error-banner';

const dateLabel = 'text-[13px] font-semibold text-muted';

const formatDay = (date: Date) => formatNearDay(date, { weekday: 'short' });

function PaymentPage() {
  const params = useSearchParams();
  const id = params.get('id');
  const from = safeFrom(params.get('from'));
  const { recurringPayments, paymentSources, bills, isLoading } = useData();
  const { notify } = useNotice();
  // Set while deleting, so the page doesn't flash "not found" on its way out.
  const [leaving, setLeaving] = useState(false);

  const payment = recurringPayments.find((row) => row.id === id) ?? null;
  const history = bills.filter((bill) => bill.payment_id === id);

  if (isLoading || leaving) {
    return <LoadingAnimation size="large" />;
  }

  if (!payment) {
    return (
      <EmptyState
        title="Not found"
        message="This subscription doesn't exist any more, or the link is wrong."
        action={
          <Link href={from} className={buttonClass()}>
            Back to {backLabel(from)}
          </Link>
        }
      />
    );
  }

  const variable = isVariable(payment);
  const byHand = isPaidByHand(payment);
  const category = categoryOf(payment);
  const source = paymentSources.find((row) => row.id === payment.payment_source_id);
  const today = startOfDay(new Date());
  const next = nextDue(payment, history, today);
  const ended = hasEnded(payment, today);
  const trial = trialState(payment, today);
  // Free until its first charge, unless it was never answered.
  const beforeCharge = trial !== null && trial !== 'unanswered';
  // Newest first; one due today is still the next charge until it is paid.
  const todayDate = formatDateOnly(today);
  const last = history.find((bill) => bill.due_date < todayDate || (bill.due_date === todayDate && bill.paid));
  // Its suggested date follows the schedule.
  const endSection = (
    <EndSection key={`${payment.end_date}-${payment.start_date}-${payment.frequency}`} payment={payment} />
  );

  const details = (
    <section aria-labelledby="details-heading" className="card px-6 py-5.5">
      <h2 id="details-heading" className={`${cardHeading} mb-4`}>
        Details
      </h2>
      <PaymentForm payment={payment} formId="payment-details" label="Details" onSaved={() => notify('Saved')} />
    </section>
  );

  return (
    <div className="pb-20">
      <BackLink from={from} />

      <header className="flex flex-wrap items-end gap-x-8 gap-y-4 mt-2 mb-6">
        <div className="flex-[1_1_320px] min-w-0">
          <div className="flex flex-wrap gap-1.5 mb-2.5 text-xs font-semibold">
            <span
              className="rounded-full px-2.5 py-0.5"
              style={{ background: categorySoft(category), color: categoryInk(category) }}
            >
              {category}
            </span>
            {payment.kind !== 'subscription' && (
              <span className="rounded-full border-[1.5px] border-line px-2 py-px text-ink-soft">
                {payment.kind} · {variable ? 'varies' : 'fixed'}
              </span>
            )}
            <span className="rounded-full border-[1.5px] border-line px-2 py-px text-ink-soft">
              {FREQUENCY_LABEL[payment.frequency].toLowerCase()}
            </span>
            {beforeCharge && (
              <span className="rounded-full bg-note px-2.5 py-0.5 text-note-ink">
                {trial === 'cancelled' ? 'trial cancelled, ends' : 'free trial, ends'} {formatDay(parseDateOnly(payment.start_date))}
              </span>
            )}
            {payment.end_date && trial !== 'cancelled' && (
              <span className="rounded-full bg-note px-2.5 py-0.5 text-note-ink">
                {ended ? 'ended' : 'ends'} {formatDay(parseDateOnly(payment.end_date))}
              </span>
            )}
          </div>
          <div className="flex items-center gap-4">
            <BrandIcon name={payment.name} category={category} size="lg" />
            <h1 className="min-w-0 font-display font-extrabold text-[clamp(32px,5vw,44px)] leading-[1.05] tracking-[-0.03em] break-words">
              {payment.name}
            </h1>
          </div>
          <p className="flex items-center gap-2 text-sm text-ink-soft mt-2.5">
            <PayIcon byHand={byHand} decorative /> {payLabel(payment)}
            {payment.kind === 'transfer' && ' · not counted as spending'}
          </p>
          {source && (
            <p className="text-sm text-muted mt-1">
              Paid from {source.name} <span className="font-mono tnum">···{source.identifier}</span>
            </p>
          )}
        </div>
        <dl className="flex flex-wrap gap-x-10 gap-y-4 sm:text-right">
          <div>
            <dt className={dateLabel}>Last charge{last ? ` · ${formatDay(parseDateOnly(last.due_date))}` : ''}</dt>
            <dd className="font-mono tnum font-medium text-[32px] leading-tight mt-1 text-ink-soft">
              {last ? formatMoney(last.amount, payment.currency) : '—'}
            </dd>
            {!last && <dd className="text-xs text-muted mt-0.5">{beforeCharge ? 'free so far' : 'none recorded'}</dd>}
          </div>
          <div>
            <dt className={next?.late ? 'text-[13px] font-semibold text-danger' : dateLabel}>{next?.late ? 'Late' : beforeCharge ? 'First charge' : 'Next charge'}{next ? ` · ${formatDay(next.date)}` : ''}</dt>
            <dd className="font-mono tnum font-medium text-[32px] leading-tight mt-1">
              {next ? `${next.estimated ? '~' : ''}${formatMoney(next.amount, payment.currency)}` : '—'}
            </dd>
            {!next && <dd className="text-xs text-muted mt-0.5">{ended ? 'it has ended' : trial === 'cancelled' ? 'cancelled' : 'it ends first'}</dd>}
            {next?.estimated && <dd className="text-xs text-muted mt-0.5">estimate from your last bill</dd>}
          </div>
        </dl>
      </header>

      {variable ? (
        <div className="flex flex-wrap gap-6 items-start">
          <div className="flex-[999_1_520px] min-w-0 flex flex-col gap-6">
            {byHand ? (
              <DueSection payment={payment} due={next} />
            ) : (
              <section aria-labelledby="post-bill-heading" className="bg-hero rounded-[28px] px-6 pt-5.5 pb-1.5">
                <h2 id="post-bill-heading" className={cardHeading}>
                  Post a bill
                </h2>
                <p className="text-sm text-ink-soft mt-1 mb-4">
                  Got the bill? Once posted, that charge is off your upcoming list.
                </p>
                <PostBillForm key={history.length} payment={payment} history={history} />
              </section>
            )}
            <BillStats payment={payment} history={history} />
            <BillHistory payment={payment} history={history} />
          </div>
          <div className="flex-[1_1_320px] min-w-0 flex flex-col gap-6">
            {details}
            {endSection}
            <DeleteSection payment={payment} billCount={history.length} from={from} onLeaving={() => setLeaving(true)} />
          </div>
        </div>
      ) : (
        <div className="max-w-2xl flex flex-col gap-6">
          <TrialSection payment={payment} />
          {byHand && trial !== 'undecided' && <DueSection payment={payment} due={next} />}
          {details}
          {!beforeCharge && <BillHistory payment={payment} history={history} />}
          {/* Until it is kept, the trial's own section ends it. */}
          {trial !== 'undecided' && trial !== 'cancelled' && endSection}
          <DeleteSection payment={payment} billCount={history.length} from={from} onLeaving={() => setLeaving(true)} />
        </div>
      )}
    </div>
  );
}

function DeleteSection({
  payment,
  billCount,
  from,
  onLeaving,
}: {
  payment: RecurringPayment;
  billCount: number;
  from: string;
  onLeaving: () => void;
}) {
  const { deleteRecurringPayment } = useData();
  const { notify } = useNotice();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noun = payment.kind;

  const handleDelete = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await deleteRecurringPayment(payment.id);
      onLeaving();
      notify(`Deleted ${payment.name}`);
      router.push(from);
    } catch {
      setError('Deleting failed. Try again.');
      setDeleting(false);
    }
  };

  return (
    <section
      aria-labelledby="delete-heading"
      className="border-[1.5px] border-dashed border-line rounded-[28px] px-6 py-5"
    >
      <h2 id="delete-heading" className="font-bold text-[15px]">
        Delete this {noun}
      </h2>
      <p className="text-[13px] text-muted mt-1 mb-3.5">
        Removes {payment.name}
        {billCount > 0 ? ` and its ${billCount} ${
              payment.amount_type === 'variable' ? 'posted bill' : 'recorded charge'
            }${billCount === 1 ? '' : 's'}` : ''}. This
        can&apos;t be undone.{' '}
        {isFree(payment, startOfDay(new Date()))
          ? 'Cancelled the trial? Say so above instead, so recr remembers you tried it.'
          : 'Cancelled it? End it instead, so what you paid still counts.'}
      </p>
      <ErrorBanner message={error} className="mb-3" />
      <Button variant="danger" onClick={handleDelete} disabled={deleting}>
        {confirming ? 'Confirm delete' : 'Delete'}
      </Button>
    </section>
  );
}

export default function Page() {
  return (
    <Suspense>
      <PaymentPage />
    </Suspense>
  );
}
