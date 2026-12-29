'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useData } from '../../contexts/data-context';
import { RecurringPayment } from '../../types';
import { useSettings } from '../../contexts/settings-context';
import { newPaymentHref, paymentHref } from '../routes';
import { convert, formatMoney, FREQUENCY_SHORT } from '../../lib/money';
import { isPaidByHand, isSpending, isVariable, monthlyEquivalent, nextDue } from '../../lib/bills';
import { groupBills } from '../../lib/bill-groups';
import { hasEnded, isFree, parseDateOnly, startOfDay, trialState } from '../../lib/upcoming';
import { formatTrialDay, trialOf } from '../../lib/trials';
import BrandIcon from '../../components/ui/brand-icon';
import PayIcon, { payLabel } from '../../components/ui/pay-icon';
import { categoryInk, categoryOf, categorySoft } from '../../lib/categories';
import EmptyState from '../../components/ui/empty-state';
import { buttonClass } from '../../components/ui/button';
import { FLASH_CLASS, useNotice } from '../../components/ui/notice';
import LoadingAnimation from '../../components/loading-animation';
import { formatDay, formatNearDay } from '../../lib/dates';

type SortKey = 'name' | 'monthly' | 'next';

const FROM = '/dashboard/subscriptions';

const endOf = (payment: RecurringPayment) => parseDateOnly(payment.end_date ?? '9999-12-31');

export default function Subscriptions() {
  const { recurringPayments, bills, isLoading } = useData();
  const { rates, displayCurrency } = useSettings();
  const router = useRouter();
  const { highlightedId } = useNotice();

  const [sortKey, setSortKey] = useState<SortKey>('next');
  const [sortDir, setSortDir] = useState<1 | -1>(1);

  const today = startOfDay(new Date());
  // Charges up to here are "coming soon" (the overview's 30-day window).
  const soon = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);

  const billsByPayment = groupBills(bills);
  const running = recurringPayments.filter((payment) => !hasEnded(payment, today));
  // Not kept yet, or cancelled and still free; soonest to end first.
  const trials = running
    .filter((payment) => isFree(payment, today))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const rows = running.filter((payment) => !isFree(payment, today)).map((payment) => {
    const own = billsByPayment.get(payment.id) ?? [];
    const native = monthlyEquivalent(payment, own, today.getFullYear());
    const due = nextDue(payment, own, today);
    return {
      payment,
      monthly: rates ? convert(native, payment.currency, displayCurrency, rates) : native,
      // null: it ends before its next charge.
      next: due?.date ?? null,
      late: due?.late ?? false,
    };
  });
  rows.sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return a.payment.name.localeCompare(b.payment.name) * sortDir;
      case 'next':
        return ((a.next ?? endOf(a.payment)).getTime() - (b.next ?? endOf(b.payment)).getTime()) * sortDir;
      case 'monthly':
      default:
        return (a.monthly - b.monthly) * sortDir;
    }
  });

  // Latest to end first.
  const ended = recurringPayments
    .filter((payment) => hasEnded(payment, today))
    .sort((a, b) => endOf(b).getTime() - endOf(a).getTime());

  const spending = rows.filter((row) => isSpending(row.payment));
  const transfers = rows.filter((row) => !isSpending(row.payment));
  const total = rates
    ? spending.reduce((sum, row) => sum + row.monthly, 0)
    : null;

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((dir) => (dir === 1 ? -1 : 1));
    } else {
      setSortKey(key);
      setSortDir(key === 'monthly' ? -1 : 1);
    }
  };

  const arrow = (key: SortKey) => (key === sortKey ? (sortDir < 0 ? ' ▾' : ' ▴') : '');
  const ariaSort = (key: SortKey) =>
    key === sortKey ? (sortDir < 0 ? 'descending' : 'ascending') : undefined;

  if (isLoading) {
    return <LoadingAnimation size="large" />;
  }

  if (recurringPayments.length === 0) {
    return (
      <EmptyState
        title="Nothing tracked yet"
        message="Add your first subscription — a name and an amount is all it takes."
        action={
          <Link href={newPaymentHref(FROM)} className={buttonClass()}>
            Add your first subscription
          </Link>
        }
      />
    );
  }

  const headerClass =
    'text-left px-4 py-3 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted whitespace-nowrap border-b border-line';
  const sortButtonClass =
    'uppercase cursor-pointer select-none hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 rounded';

  const sortHeader = (key: SortKey, label: string, align = '') => (
    <th className={`${headerClass} ${align}`} aria-sort={ariaSort(key)}>
      <button type="button" className={sortButtonClass} onClick={() => toggleSort(key)}>
        {label}
        {arrow(key)}
      </button>
    </th>
  );

  const table = (shown: typeof rows, foot: React.ReactNode = null) => (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse">
        <thead>
          <tr>
            {sortHeader('name', 'Name')}
            <th className={headerClass}>Category</th>
            <th className={headerClass}>Payment</th>
            <th className={`${headerClass} text-right`}>Billed</th>
            {sortHeader('monthly', '/ month', 'text-right')}
            {sortHeader('next', 'Next charge')}
          </tr>
        </thead>
        <tbody>
          {shown.map(({ payment, monthly, next, late }) => {
            const category = categoryOf(payment);
            const comingSoon = next !== null && next <= soon;
            return (
              <tr
                key={payment.id}
                // The whole row opens the payment; its name is the real link for keyboards.
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('a')) router.push(paymentHref(payment.id, FROM));
                }}
                className={`border-b border-line cursor-pointer hover:bg-hover transition-colors ${
                  highlightedId === payment.id ? FLASH_CLASS : ''
                }`}
              >
                <td className="px-4 py-3 text-sm font-semibold">
                  <Link
                    href={paymentHref(payment.id, FROM)}
                    className="inline-flex align-middle items-center gap-2.5 hover:text-accent"
                  >
                    <BrandIcon name={payment.name} category={category} size="sm" />
                    {payment.name}
                  </Link>
                  {payment.kind !== 'subscription' && (
                    <span className="ml-2 align-middle rounded-full border-[1.5px] border-line px-2 py-px text-[11px] font-semibold text-ink-soft whitespace-nowrap">
                      {payment.kind} · {isVariable(payment) ? 'varies' : 'fixed'}
                    </span>
                  )}
                  {payment.end_date && (
                    <span className="ml-2 align-middle rounded-full bg-note px-2 py-0.5 text-[11px] font-semibold text-note-ink whitespace-nowrap">
                      ends {formatNearDay(endOf(payment))}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span
                    className="inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap"
                    style={{ color: categoryInk(category), background: categorySoft(category) }}
                  >
                    {category}
                  </span>
                </td>
                <td className="px-4 py-3 text-sm whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <PayIcon byHand={isPaidByHand(payment)} decorative /> {payLabel(payment)}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-mono tnum whitespace-nowrap">
                  <span className="font-medium text-sm">
                    {isVariable(payment) ? '~' : ''}
                    {formatMoney(payment.amount, payment.currency)}
                  </span>{' '}
                  <span className="text-[11px] font-sans font-medium text-muted">
                    /{FREQUENCY_SHORT[payment.frequency]}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-mono tnum text-sm font-medium text-muted whitespace-nowrap">
                  {isSpending(payment) ? (
                    rates ? formatMoney(monthly, displayCurrency) : '…'
                  ) : (
                    <span className="font-sans text-[13px]">not counted</span>
                  )}
                </td>
                <td
                  className={`px-4 py-3 font-mono tnum text-[13px] whitespace-nowrap ${
                    late ? 'text-danger font-medium' : comingSoon ? 'text-accent font-medium' : 'text-muted'
                  }`}
                >
                  {next ? formatDay(next) : '—'}
                  {late && ' · late'}
                </td>
              </tr>
            );
          })}
        </tbody>
        {foot}
      </table>
    </div>
  );

  return (
    <section>
      {trials.length > 0 && (
        <section aria-labelledby="trials-heading" className="mb-8">
          <h2 id="trials-heading" className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
            Free trials
          </h2>
          {/* From md up the rows share the list's columns, so they line up whatever the amounts' widths. */}
          <ul className="card px-4 py-1.5 md:grid md:grid-cols-[repeat(3,minmax(0,1fr))_auto] md:gap-x-6">
            {trials.map((payment) => {
              const { length, daysLeft, progress, end } = trialOf(payment, today);
              const cancelled = trialState(payment, today) === 'cancelled';
              return (
                <li
                  key={payment.id}
                  className={`border-b border-line last:border-b-0 md:col-span-full md:grid md:grid-cols-subgrid ${highlightedId === payment.id ? FLASH_CLASS : ''}`}
                >
                  <Link
                    href={paymentHref(payment.id, FROM)}
                    className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 text-sm hover:text-accent md:col-span-full md:grid md:grid-cols-subgrid"
                  >
                    <span className="flex-[1_1_160px] min-w-0 flex items-center gap-2.5 font-semibold">
                      <BrandIcon name={payment.name} category={payment.category} size="sm" />
                      {payment.name}
                      {cancelled && (
                        <span className="rounded-full bg-note px-2 py-0.5 text-[11px] font-semibold text-note-ink whitespace-nowrap">
                          cancelled
                        </span>
                      )}
                    </span>
                    <span className="flex-[1_1_170px]">
                      <span className="block text-[13px] text-ink-soft">
                        {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left{length && ` of ${length}`}
                      </span>
                      <span aria-hidden className="block h-1.5 rounded-full bg-accent-soft overflow-hidden mt-1">
                        <span className="block h-full bg-accent" style={{ width: `${progress}%` }} />
                      </span>
                    </span>
                    <span className="flex-[1_1_150px] text-[13px] text-muted">
                      {cancelled ? 'ends' : 'first charge'} <span className="font-mono tnum">{formatTrialDay(end)}</span>
                    </span>
                    <span className="font-mono tnum text-muted md:text-right">
                      {formatMoney(payment.amount, payment.currency)}
                      <span className="text-[11px] font-sans font-medium"> /{FREQUENCY_SHORT[payment.frequency]}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted mt-2.5">Free for now, so not in the total below.</p>
        </section>
      )}

      <h2 className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
        All subscriptions
      </h2>

      {table(
        spending,
        <tfoot>
          <tr>
            <td colSpan={4} className="px-4 py-3 text-sm font-bold">
              Total
            </td>
            <td className="px-4 py-3 text-right font-mono tnum text-sm font-medium whitespace-nowrap">
              {total === null ? '…' : `${formatMoney(total, displayCurrency)} /mo`}
            </td>
            <td />
          </tr>
        </tfoot>,
      )}
      <p className="text-xs text-muted mt-2.5">
        “Billed” is each subscription in its own currency; “/ month” normalizes the billing cycle
        and converts to {displayCurrency}. A bill that varies shows its last bill (~), and its / month
        is this year&apos;s bills averaged. Charges in the next 30 days are highlighted. Click a row to open it.
      </p>

      {transfers.length > 0 && (
        <section aria-labelledby="transfers-heading" className="mt-8">
          <h2 id="transfers-heading" className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
            Transfers
          </h2>
          {table(transfers)}
          <p className="text-xs text-muted mt-2.5">Your own money moving. Not in the total above, or in any spend.</p>
        </section>
      )}

      {ended.length > 0 && (
        <section aria-labelledby="ended-heading" className="mt-8">
          <h2 id="ended-heading" className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
            Ended
          </h2>
          <ul className="card px-4 py-1.5">
            {ended.map((payment) => (
              <li key={payment.id} className="border-b border-line last:border-b-0">
                <Link
                  href={paymentHref(payment.id, FROM)}
                  className="flex flex-wrap items-center gap-x-4 gap-y-0.5 py-3 text-sm hover:text-accent"
                >
                  <span className="flex-1 min-w-[140px] flex items-center gap-2.5 font-semibold">
                    <BrandIcon name={payment.name} category={payment.category} size="sm" />
                    {payment.name}
                  </span>
                  <span className="font-mono tnum text-muted">
                    {formatMoney(payment.amount, payment.currency)}
                    <span className="text-[11px] font-sans font-medium"> /{FREQUENCY_SHORT[payment.frequency]}</span>
                  </span>
                  <span className="text-[13px] text-muted">
                    ended <span className="font-mono tnum">{formatDay(endOf(payment))}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted mt-2.5">
            These no longer count in your monthly numbers. What you paid this year stays in the yearly total.
          </p>
        </section>
      )}
    </section>
  );
}
