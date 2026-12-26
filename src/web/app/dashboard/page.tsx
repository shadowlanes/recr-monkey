'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useGoogleTasks } from '../contexts/google-tasks-context';
import { useData } from '../contexts/data-context';
import { RecurringPayment } from '../types';
import { useSettings } from '../contexts/settings-context';
import { newPaymentHref, paymentHref } from './routes';
import { convert, formatMoney, FREQUENCY_LABEL } from '../lib/money';
import { DueCharge, dueCharges, isPaidByHand, isSpending, isVariable, monthlyEquivalent, paymentYear } from '../lib/bills';
import { groupBills } from '../lib/bill-groups';
import { formatDateOnly, hasEnded, isFree, startOfDay, trialState } from '../lib/upcoming';
import { needsDecision } from '../lib/trials';
import { categoryColor, categoryLabel, categoryOf, categorySoft } from '../lib/categories';
import BrandIcon from '../components/ui/brand-icon';
import DateTile from '../components/ui/date-tile';
import EmptyState from '../components/ui/empty-state';
import { buttonClass } from '../components/ui/button';
import PayIcon from '../components/ui/pay-icon';
import { FLASH_CLASS, useNotice } from '../components/ui/notice';
import LoadingAnimation from '../components/loading-animation';
import TrialSection from './payment/trial-section';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

type Charge = DueCharge & { payment: RecurringPayment };

type Show = 'all' | 'me' | 'auto';

export default function Overview() {
  const { recurringPayments, bills, isLoading } = useData();
  const { rates, displayCurrency } = useSettings();
  const { highlightedId } = useNotice();
  const [show, setShow] = useState<Show>('all');
  // Trials answered on this visit: their card stays, so the answer can be undone.
  const [answered, setAnswered] = useState<string[]>([]);

  const today = startOfDay(new Date());
  const year = new Date().getFullYear();
  const billsByPayment = groupBills(bills);
  const billsOf = (payment: RecurringPayment) => billsByPayment.get(payment.id) ?? [];

  // Once ended, a payment only counts in the year, not the monthly numbers.
  // Transfers count in no spend at all.
  const current = recurringPayments.filter((payment) => !hasEnded(payment, today));
  // Nor do free trials, until the user keeps them.
  const running = current.filter((payment) => isSpending(payment) && !isFree(payment, today));
  const trials = current.filter((payment) => trialState(payment, today) === 'undecided');
  const toDecide = current.filter((payment) => needsDecision(payment, today) || answered.includes(payment.id));
  const transfers = current.filter((payment) => !isSpending(payment));

  // Native monthly cost of a payment: a variable bill counts its year / 12.
  const monthlyOf = (payment: RecurringPayment) => monthlyEquivalent(payment, billsOf(payment), year);

  // Monthly totals in the display currency: spending, and transfers apart
  const monthlySum = (payments: RecurringPayment[]) =>
    rates &&
    payments.reduce((sum, payment) => sum + convert(monthlyOf(payment), payment.currency, displayCurrency, rates), 0);
  const monthlyTotal = monthlySum(running);
  const monthlyTransfers = monthlySum(transfers);
  const monthlyTrials = monthlySum(trials);

  // Native monthly subtotals per billing currency, largest first
  const currencyTotals = new Map<string, number>();
  for (const payment of running) {
    currencyTotals.set(payment.currency, (currencyTotals.get(payment.currency) ?? 0) + monthlyOf(payment));
  }
  const perCurrency = [...currencyTotals.entries()];
  if (rates) {
    perCurrency.sort((a, b) => convert(b[1], b[0], 'USD', rates) - convert(a[1], a[0], 'USD', rates));
  }

  // Each charge in the next 30 days, after any late one the user still has to
  // pay. A variable bill shows its last bill until its own is posted.
  const charges: Charge[] = dueCharges(recurringPayments, billsOf, 30, today);
  const certain = charges.filter((charge) => !isFree(charge.payment, today));
  const toPay = certain.filter((charge) => isPaidByHand(charge.payment));
  const onAutopay = certain.filter((charge) => !isPaidByHand(charge.payment));
  const mixed = toPay.length > 0 && onAutopay.length > 0;
  // With one kind only there is no filter, so nothing to be stuck behind.
  const shown = !mixed || show === 'all' ? charges : show === 'me' ? toPay : onAutopay;

  // The agenda, one card per calendar month
  const months = new Map<string, Charge[]>();
  for (const charge of shown) {
    const month = charge.date.toLocaleDateString('en-IN', {
      month: 'long',
      // A late one can be from last year.
      year: charge.date < new Date(year, today.getMonth() - 6, 1) ? 'numeric' : undefined,
    });
    months.set(month, [...(months.get(month) ?? []), charge]);
  }

  // Category breakdown of the monthly total
  const categoryTotals = new Map<string, number>();
  if (rates) {
    for (const payment of running) {
      const key = categoryLabel(payment.category);
      const monthly = convert(monthlyOf(payment), payment.currency, displayCurrency, rates);
      categoryTotals.set(key, (categoryTotals.get(key) ?? 0) + monthly);
    }
  }
  const categories = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]);

  // Each payment over this calendar year (charges so far + still to come), in
  // the display currency, largest first
  const yearRows = !rates
    ? []
    : recurringPayments
        .filter((payment) => isSpending(payment) && !isFree(payment, today))
        .map((payment) => {
          const stats = paymentYear(payment, billsOf(payment), today);
          const toDisplay = (amount: number) => convert(amount, payment.currency, displayCurrency, rates);
          return {
            payment,
            stats,
            soFar: toDisplay(stats.soFar),
            toCome: toDisplay(stats.toCome),
            estimated: toDisplay(stats.estimated),
            total: toDisplay(stats.total),
          };
        })
        // Ended in an earlier year: nothing to show this year.
        .filter((row) => row.total > 0 || !hasEnded(row.payment, today))
        .sort((a, b) => b.total - a.total);
  const yearCharged = yearRows.reduce((sum, row) => sum + row.soFar, 0);
  const yearToCome = yearRows.reduce((sum, row) => sum + row.toCome, 0);
  const billRows = yearRows.filter((row) => row.payment.kind === 'bill');
  const billsTotal = billRows.reduce((sum, row) => sum + row.total, 0);
  const billsEstimated = billRows.reduce((sum, row) => sum + row.estimated, 0);
  const counted = rates ? yearRows.map((row) => row.payment) : running;
  const billCount = counted.filter((payment) => payment.kind === 'bill').length;
  const subscriptionCount = counted.length - billCount;

  // The biggest yearly or quarterly renewal in the window: easy to forget, worth a heads-up
  const coming = rates
    ? certain
        .filter((charge) => isSpending(charge.payment) && !charge.late)
        .map((charge) => ({
          charge,
          converted: convert(charge.amount, charge.payment.currency, displayCurrency, rates),
        }))
    : [];
  const comingTotal = coming.reduce((sum, { converted }) => sum + converted, 0);
  const [bigRenewal] = coming
    .filter(({ charge }) => ['yearly', 'quarterly'].includes(charge.payment.frequency))
    .sort((a, b) => b.converted - a.converted);

  if (isLoading) {
    return <LoadingAnimation size="large" />;
  }

  if (recurringPayments.length === 0) {
    return (
      <EmptyState
        title="Nothing tracked yet"
        message="Add your first subscription — a name and an amount is all it takes. Rent, Netflix, insurance: anything that charges you on a schedule."
        action={
          <Link href={newPaymentHref('/dashboard')} className={buttonClass()}>
            Add your first subscription
          </Link>
        }
      />
    );
  }

  const money = (amount: number | null) => (amount === null ? '…' : formatMoney(amount, displayCurrency));
  const inDisplay = (charge: Charge) =>
    rates ? convert(charge.amount, charge.payment.currency, displayCurrency, rates) : null;
  // One currency for every charge; the billed amount only until rates load.
  const chargeAmount = (charge: Charge) => {
    const converted = inDisplay(charge);
    return converted === null ? formatMoney(charge.amount, charge.payment.currency) : money(converted);
  };

  const sumOf = (list: Charge[]) => money(rates ? list.reduce((sum, charge) => sum + (inDisplay(charge) ?? 0), 0) : null);
  const roughly = (list: Charge[]) => (list.some((charge) => charge.estimated) ? '≈ ' : '');
  // The next thing to do, or failing that the next charge.
  const nextUp = toPay[0] ?? certain[0];
  // Amounts share one width, so the icons before them line up.
  const amountWidth = `${Math.max(0, ...charges.map((charge) => chargeAmount(charge).length))}ch`;

  // Outside the agenda, nothing else marks an estimate.
  const roughAmount = (charge: Charge) => `${charge.estimated ? '≈ ' : ''}${chargeAmount(charge)}`;

  return (
    <div>
      {/* Hero */}
      <section aria-label="Monthly spend" className="relative overflow-hidden rounded-[32px] bg-hero px-11 py-10 mb-7 flex flex-wrap items-end gap-7 max-sm:px-6 max-sm:py-7">
        <span aria-hidden className="pointer-events-none absolute w-[260px] h-[260px] rounded-full bg-blob-1 -right-[60px] -top-[90px]" />
        <span aria-hidden className="pointer-events-none absolute w-[150px] h-[150px] rounded-full bg-blob-2 right-[150px] -bottom-[70px]" />
        <span aria-hidden className="pointer-events-none absolute w-[70px] h-[70px] rounded-full bg-blob-3 right-[120px] top-10 max-sm:hidden" />

        <div className="relative flex-[999_1_420px] min-w-0">
          <p className="font-semibold text-[15px] text-ink-soft mb-2.5">Hey! You spend about</p>
          <p className="font-display font-extrabold tnum leading-[0.95] tracking-[-0.035em] text-[clamp(44px,8vw,84px)]">
            {money(monthlyTotal)}
            <span className="font-sans font-semibold text-[clamp(15px,2vw,20px)] tracking-normal text-ink-soft ml-2.5">
              a month
            </span>
          </p>
          <p className="text-[15px] text-ink-soft mt-4">
            In {year} you&apos;ll spend{' '}
            <b className="font-mono font-medium tnum text-ink">{money(rates ? yearCharged + yearToCome : null)}</b> across{' '}
            {[
              subscriptionCount > 0 || billCount === 0 ? plural(subscriptionCount, 'subscription') : null,
              billCount > 0 ? plural(billCount, 'bill') : null,
            ]
              .filter(Boolean)
              .join(' and ')}
            : <b className="font-mono font-medium tnum text-ink">{money(rates ? yearCharged : null)}</b> so far,{' '}
            <b className="font-mono font-medium tnum text-ink">{money(rates ? yearToCome : null)}</b> still to come.
          </p>
          {billCount > 0 && rates && (
            <div className="flex flex-wrap gap-2 mt-4.5 text-[13px]">
              {subscriptionCount > 0 && (
                <span className="rounded-full bg-hero-chip px-3.5 py-1.5">
                  Subscriptions{' '}
                  <b className="font-mono font-medium tnum">
                    {money(yearCharged + yearToCome - billsTotal)}
                  </b>
                </span>
              )}
              <span className="rounded-full bg-hero-chip px-3.5 py-1.5">
                Bills <b className="font-mono font-medium tnum">{money(billsTotal - billsEstimated)}</b>
              </span>
              {billsEstimated > 0 && (
                <span className="rounded-full border-[1.5px] border-dashed border-accent px-3.5 py-1">
                  Bills still to come, est.{' '}
                  <b className="font-mono font-medium tnum">{money(billsEstimated)}</b>
                </span>
              )}
            </div>
          )}
          {transfers.length > 0 && (
            <p className="mt-4.5">
              <span className="inline-block rounded-2xl border-[1.5px] border-dashed border-accent px-3.5 py-1 text-[13px] text-ink-soft">
                Not counted: <b className="font-mono font-medium tnum text-ink">{money(monthlyTransfers)}</b> a month in
                transfers
              </span>
            </p>
          )}
          {trials.length > 0 && (
            <p className="mt-2.5">
              <span className="inline-block rounded-2xl border-[1.5px] border-dashed border-accent px-3.5 py-1 text-[13px] text-ink-soft">
                Not counted: {plural(trials.length, 'free trial')},{' '}
                <b className="font-mono font-medium tnum text-ink">{money(monthlyTrials)}</b> a month if you keep{' '}
                {trials.length === 1 ? 'it' : 'them'}
              </span>
            </p>
          )}
          {perCurrency.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 mt-5">
              <span className="text-[13px] text-ink-soft font-medium">billed as</span>
              {perCurrency.map(([currency, amount]) => (
                <span
                  key={currency}
                  className="rounded-full bg-hero-chip px-3.5 py-1.5 font-mono tnum text-[13px]"
                >
                  {formatMoney(amount, currency)}/mo
                </span>
              ))}
            </div>
          )}
        </div>

        {certain.length > 0 && (
          <div className="relative flex-[1_1_240px] flex flex-col gap-2.5">
            <Link
              href={paymentHref(nextUp.payment.id, '/dashboard')}
              className="bg-surface rounded-[22px] px-4.5 py-4 flex items-center gap-3.5 shadow-float text-left"
            >
              <DateTile
                date={nextUp.date}
                highlight={nextUp.date.getTime() === today.getTime()}
                category={categoryOf(nextUp.payment)}
              />
              <span className="flex-1 min-w-0">
                <span className="block text-[12.5px] text-muted font-medium">
                  {toPay.length > 0 ? 'Next for you to pay' : 'Next up'}
                </span>
                <span className="block font-bold truncate">{nextUp.payment.name}</span>
                {nextUp.late && (
                  <span className="block text-[12.5px] font-semibold text-danger">{daysLate(nextUp.date, today)}</span>
                )}
              </span>
              <span className="font-mono tnum font-medium">{roughAmount(nextUp)}</span>
            </Link>
            <dl aria-label="Next 30 days" className="bg-hero-chip rounded-[22px] px-4.5 py-3.5 flex flex-col gap-1 text-[13.5px] text-ink-soft">
              {(
                [
                  ['You pay in 30 days', toPay],
                  ['Autopay in 30 days', onAutopay],
                ] as const
              )
                .filter(([, list]) => list.length > 0)
                .map(([label, list]) => (
                  <div key={label} className="flex justify-between gap-3 whitespace-nowrap">
                    <dt>{label}</dt>
                    <dd className="font-mono font-medium tnum text-ink">
                      {roughly(list)}
                      {sumOf(list)}
                    </dd>
                  </div>
                ))}
            </dl>
          </div>
        )}
      </section>

      {toDecide.length > 0 && (
        <div className="flex flex-col gap-3.5 mb-7">
          {toDecide.map((payment) => (
            <TrialSection
              key={payment.id}
              payment={payment}
              compact
              onDecided={() => setAnswered((ids) => [...ids, payment.id])}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-7 items-start">
        <section aria-labelledby="coming-up-heading" className="flex-[999_1_540px] min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 mb-3.5">
            <h2 id="coming-up-heading" className="font-display font-extrabold text-2xl tracking-tight">
              Coming up
            </h2>
            {mixed && (
              <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['me', `You pay ${toPay.length}`],
                    ['auto', 'Autopay'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={show === value}
                    onClick={() => setShow(value)}
                    className={`inline-flex items-center gap-2 min-h-11 sm:min-h-10 rounded-full border-[1.5px] px-3.5 text-[13.5px] font-semibold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 ${
                      show === value ? 'bg-accent-soft border-accent' : 'bg-surface border-line hover:bg-hover'
                    }`}
                  >
                    {value !== 'all' && <PayIcon byHand={value === 'me'} decorative />}
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <TasksNote />
          {charges.length === 0 ? (
            <p className="card text-muted text-sm px-6 py-6">No charges in the next 30 days.</p>
          ) : (
            <div className="flex flex-col gap-3.5">
              {[...months.entries()].map(([month, monthCharges]) => (
                <div key={month} className="card p-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-3.5 pt-2.5 pb-1.5 text-sm text-muted max-sm:px-2.5">
                    <h3 className="font-bold">{month}</h3>
                    {rates && (
                      <MonthTotals charges={monthCharges.filter((charge) => !isFree(charge.payment, today))} sumOf={sumOf} />
                    )}
                  </div>
                  <ul>
                    {monthCharges.map((charge) => (
                      <li
                        key={`${charge.payment.id}-${charge.date.toISOString()}`}
                        className={`rounded-[20px] ${highlightedId === charge.payment.id ? FLASH_CLASS : ''}`}
                      >
                        <AgendaRow
                          charge={charge}
                          amount={chargeAmount(charge)}
                          amountWidth={amountWidth}
                          billed={
                            rates && charge.payment.currency !== displayCurrency
                              ? formatMoney(charge.amount, charge.payment.currency)
                              : null
                          }
                          today={today}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="flex-[1_1_300px] min-w-0 flex flex-col gap-7">
          {monthlyTotal !== null && monthlyTotal > 0 && (
            <section aria-labelledby="where-it-goes-heading">
              <h2 id="where-it-goes-heading" className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
                Where it goes
              </h2>
              <div className="card p-5.5">
                <div className="flex h-[18px] gap-1 mb-4.5">
                  {categories.map(([category, amount]) => (
                    <span
                      key={category}
                      title={`${category}: ${formatMoney(amount, displayCurrency)}`}
                      className="block min-w-2 rounded-full"
                      style={{
                        width: `${(amount / monthlyTotal) * 100}%`,
                        background: categoryColor(category),
                      }}
                    />
                  ))}
                </div>
                <ul className="flex flex-col gap-1.5">
                  {categories.map(([category, amount]) => (
                    <li key={category} className="grid grid-cols-[34px_1fr_auto] items-center gap-3 py-1.5">
                      <span
                        aria-hidden
                        className="w-[34px] h-[34px] rounded-xl flex items-center justify-center"
                        style={{ background: categorySoft(category) }}
                      >
                        <span className="w-3 h-3 rounded-full" style={{ background: categoryColor(category) }} />
                      </span>
                      <span className="font-semibold text-[14.5px] min-w-0 truncate">
                        {category}
                        <span className="tnum font-medium text-muted text-[12.5px] ml-1.5">
                          {Math.round((amount / monthlyTotal) * 100)}%
                        </span>
                      </span>
                      <span className="font-mono tnum text-sm">{formatMoney(amount, displayCurrency)}</span>
                    </li>
                  ))}
                </ul>
                {transfers.length > 0 && (
                  <p className="mt-2 pt-3 border-t border-line flex justify-between gap-3 text-sm">
                    <span>
                      <span className="block font-semibold">Transfers</span>
                      <span className="block text-[12.5px] text-muted">Not spending, so not in the bar</span>
                    </span>
                    <span className="font-mono tnum text-muted">{money(monthlyTransfers)}</span>
                  </p>
                )}
              </div>
            </section>
          )}

          {billRows.length > 0 && (
            <section aria-labelledby="bills-year-heading">
              <h2 id="bills-year-heading" className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
                Bills in {year}
              </h2>
              <div className="card px-5.5 py-4">
                <ul>
                  {billRows.map(({ payment, stats, total, estimated }) => {
                    const native = (amount: number) => formatMoney(amount, payment.currency);
                    const detail = isVariable(payment)
                      ? [
                          `Varies · ${stats.charged} posted`,
                          stats.pending > 0
                            ? `${stats.pending} est. at ${stats.charged > 0 ? 'avg' : 'last bill'} ${native(stats.price)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(', ')
                      : `Fixed · ${native(payment.amount)} ${FREQUENCY_LABEL[payment.frequency].toLowerCase()}`;
                    return (
                      <li
                        key={payment.id}
                        className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-0.5 py-2.5 border-b border-line"
                      >
                        <span className="row-span-2 self-center flex">
                          <BrandIcon name={payment.name} category={payment.category} />
                        </span>
                        <span className="font-bold text-[14.5px] min-w-0 truncate">{payment.name}</span>
                        <span className="font-mono tnum text-sm text-right">{formatMoney(total, displayCurrency)}</span>
                        <span className="text-[12.5px] text-muted">{detail}</span>
                        <span className="font-mono tnum text-xs text-muted text-right">
                          {estimated > 0 ? `${formatMoney(estimated, displayCurrency)} est.` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="flex justify-between pt-3 font-bold">
                  <span>All bills</span>
                  <span className="font-mono font-medium tnum">{money(billsTotal)}</span>
                </p>
                <p className="text-[12.5px] leading-snug text-muted mt-2.5">
                  Posted bills count as they are. Charges without one are estimated from this year&apos;s
                  average for that bill.
                </p>
              </div>
            </section>
          )}

          {bigRenewal && (
            <section aria-labelledby="big-one-heading" className="bg-note rounded-[28px] p-5.5 flex gap-3.5 items-start">
              <span aria-hidden className="shrink-0 w-10 h-10 rounded-[14px] bg-surface text-note-ink flex items-center justify-center">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
              </span>
              <div>
                <h3 id="big-one-heading" className="font-display font-bold text-[17px] text-note-ink mb-1">Big one ahead</h3>
                <p className="text-sm leading-snug text-note-ink-soft">
                  {bigRenewal.charge.payment.name} renews on{' '}
                  <b>
                    {bigRenewal.charge.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </b>{' '}
                  —{' '}
                  <b className="font-mono font-medium tnum">{roughAmount(bigRenewal.charge)}</b>
                  . That&apos;s {Math.round((bigRenewal.converted / comingTotal) * 100)}% of the next 30 days.
                </p>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** What Google Tasks needs from the user, if anything. */
function TasksNote() {
  const { status } = useGoogleTasks();
  const { recurringPayments, bills } = useData();
  const unconfirmed = recurringPayments.filter((payment) =>
    bills.some((bill) => bill.payment_id === payment.id && bill.amount_confirmed === false),
  );
  const notes = unconfirmed.map((payment) => ({
    text: `${payment.name} was marked paid with your last bill's amount.`,
    action: 'Check it',
    href: paymentHref(payment.id, '/dashboard'),
  }));
  if (status?.connection?.status === 'lost') {
    notes.push({ text: 'Google Tasks is disconnected.', action: 'Reconnect', href: '/dashboard/settings' });
  }
  if (notes.length === 0) return null;
  return (
    <ul aria-label="Google Tasks" className="bg-note text-note-ink rounded-[22px] px-5 py-3 mb-3.5 text-sm">
      {notes.map(({ text, action, href }) => (
        <li key={text} className="py-1">
          {text}{' '}
          <Link href={href} className="font-semibold underline">
            {action}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function daysLate(date: Date, today: Date): string {
  return `${plural(Math.round((today.getTime() - date.getTime()) / (24 * 60 * 60 * 1000)), 'day')} late`;
}

/** What a month takes: by the user's hand, and by itself. */
function MonthTotals({ charges, sumOf }: { charges: Charge[]; sumOf: (list: Charge[]) => string }) {
  const totals = [
    ['you pay', charges.filter((charge) => isPaidByHand(charge.payment))],
    ['autopay', charges.filter((charge) => !isPaidByHand(charge.payment))],
  ] as const;
  return (
    <span>
      {totals
        .filter(([, list]) => list.length > 0)
        .map(([label, list], index) => (
          <span key={label} className="whitespace-nowrap">
            {index > 0 && ' · '}
            {label} <span className="font-mono tnum">{sumOf(list)}</span>
          </span>
        ))}
    </span>
  );
}

interface AgendaRowProps {
  charge: Charge;
  /** In the display currency */
  amount: string;
  /** The widest amount of the list, as a CSS width in the mono font */
  amountWidth: string;
  /** What is really billed, when that is another currency */
  billed: string | null;
  today: Date;
}

/** One charge to come, or late; the row opens the payment's page. */
function AgendaRow({ charge, amount, amountWidth, billed, today }: AgendaRowProps) {
  const { payment, date, estimated, late } = charge;
  const isToday = date.getTime() === today.getTime();
  const category = categoryOf(payment);
  const trial = isFree(payment, today);
  const details = [
    late ? daysLate(date, today) : null,
    trial ? (formatDateOnly(date) === payment.start_date ? 'trial ends, first charge if you keep it' : 'if you keep it') : null,
    payment.frequency === 'monthly' ? null : FREQUENCY_LABEL[payment.frequency].toLowerCase(),
    isSpending(payment) ? null : 'not spending',
    estimated ? 'last bill' : null,
    billed,
  ].filter(Boolean);
  const when = late ? 'Late' : isToday ? 'Today' : date.toLocaleDateString('en-IN', { weekday: 'short' });

  return (
    <Link
      href={paymentHref(payment.id, '/dashboard')}
      className="flex items-center gap-3.5 min-h-13 py-2 px-3.5 rounded-[20px] hover:bg-hover transition-colors max-sm:gap-2.5 max-sm:px-2.5"
    >
      <span
        className={`shrink-0 w-[74px] flex items-baseline gap-2 max-sm:w-9 max-sm:flex-col max-sm:gap-0 ${
          late ? 'text-danger' : isToday ? 'text-accent' : ''
        }`}
      >
        <span className="font-mono tnum font-medium sm:w-5 sm:text-right">{date.getDate()}</span>{' '}
        <span className={`text-[13px] max-sm:text-xs ${late || isToday ? 'font-semibold' : 'text-muted'}`}>{when}</span>
      </span>
      <BrandIcon name={payment.name} category={category} />
      <span className="flex-1 min-w-0 leading-tight">
        {/* A long name wraps on phones, and the dot (no width of its own) stays by its last word. */}
        <span className="block sm:flex sm:items-center sm:gap-0.5 max-sm:pr-3.5">
          <span className="font-semibold text-[15.5px] sm:truncate">{payment.name}</span>
          <CategoryDot category={category} />
          {trial && (
            <span className="shrink-0 ml-1 rounded-full bg-note px-2 py-0.5 text-[11px] font-semibold text-note-ink whitespace-nowrap">
              free trial
            </span>
          )}
        </span>
        {details.length > 0 && (
          <span className={`block text-[13px] tnum ${late ? 'text-danger' : 'text-muted'}`}>{details.join(' · ')}</span>
        )}
      </span>{' '}
      <PayIcon byHand={isPaidByHand(payment)} />{' '}
      <span
        className={`shrink-0 font-mono tnum font-medium text-[15.5px] text-right ${estimated || trial ? 'text-muted' : ''}`}
        style={{ minWidth: amountWidth }}
      >
        <span className={estimated ? 'border-b-[1.5px] border-dashed border-accent' : ''}>{amount}</span>
      </span>
    </Link>
  );
}

/** The category as a dot; hovering names it. Screen readers always get the name. */
function CategoryDot({ category }: { category: string }) {
  return (
    <span className="group/dot relative shrink-0 w-6 h-6 max-sm:w-4 max-sm:h-4 max-sm:-mr-4 inline-flex align-middle items-center justify-center">
      <span aria-hidden className="w-2 h-2 rounded-full" style={{ background: categoryColor(category) }} />
      <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 z-10 rounded-lg bg-ink text-surface px-2 py-1 text-xs font-semibold whitespace-nowrap opacity-0 group-hover/dot:opacity-100 transition-opacity">
        {category}
      </span>
    </span>
  );
}
