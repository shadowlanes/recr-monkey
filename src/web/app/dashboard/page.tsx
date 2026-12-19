'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useData } from '../contexts/data-context';
import { RecurringPayment } from '../types';
import { useSettings } from '../contexts/settings-context';
import { newPaymentHref, paymentHref } from './routes';
import PostBillForm from './post-bill-form';
import { convert, formatMoney, FREQUENCY_LABEL } from '../lib/money';
import { billOn, isVariable, monthlyEquivalent, paymentYear } from '../lib/bills';
import { groupBills } from '../lib/bill-groups';
import { hasEnded, upcomingCharges, startOfDay } from '../lib/upcoming';
import { categoryColor, categoryLabel, categorySoft } from '../lib/categories';
import BrandIcon from '../components/ui/brand-icon';
import DateTile from '../components/ui/date-tile';
import EmptyState from '../components/ui/empty-state';
import { buttonClass } from '../components/ui/button';
import InlinePanel from '../components/ui/inline-panel';
import { FLASH_CLASS, useNotice } from '../components/ui/notice';
import LoadingAnimation from '../components/loading-animation';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

interface Charge {
  payment: RecurringPayment;
  date: Date;
  /** In the payment's own currency */
  amount: number;
  variable: boolean;
  /** A bill that varies and isn't posted yet: the amount is its last bill's. */
  estimated: boolean;
}

export default function Overview() {
  const { recurringPayments, bills, isLoading, error } = useData();
  const { rates, displayCurrency } = useSettings();
  const { highlightedId } = useNotice();
  // The agenda row whose bill form is open (payment id + date)
  const [posting, setPosting] = useState<string | null>(null);

  const today = startOfDay(new Date());
  const year = new Date().getFullYear();
  const billsByPayment = useMemo(() => groupBills(bills), [bills]);

  // Once ended, a payment only counts in the year, not the monthly numbers.
  const running = useMemo(
    () => recurringPayments.filter((payment) => !hasEnded(payment, today)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recurringPayments],
  );

  // Native monthly cost of each payment: a variable bill counts its year / 12.
  const monthlyNative = useMemo(
    () =>
      new Map(
        recurringPayments.map((payment) => [
          payment.id,
          monthlyEquivalent(payment, billsByPayment.get(payment.id) ?? [], year),
        ]),
      ),
    [recurringPayments, billsByPayment, year],
  );

  // Monthly total in the display currency
  const monthlyTotal = useMemo(() => {
    if (!rates) return null;
    return running.reduce(
      (total, payment) =>
        total + convert(monthlyNative.get(payment.id) ?? 0, payment.currency, displayCurrency, rates),
      0,
    );
  }, [running, monthlyNative, rates, displayCurrency]);

  // Native monthly subtotals per billing currency, largest first
  const perCurrency = useMemo(() => {
    const totals = new Map<string, number>();
    for (const payment of running) {
      const monthly = monthlyNative.get(payment.id) ?? 0;
      totals.set(payment.currency, (totals.get(payment.currency) || 0) + monthly);
    }
    const entries = [...totals.entries()];
    if (rates) {
      entries.sort(
        (a, b) => convert(b[1], b[0], 'USD', rates) - convert(a[1], a[0], 'USD', rates),
      );
    }
    return entries;
  }, [running, monthlyNative, rates]);

  // Each charge in the next 30 days. A variable bill uses the bill posted for
  // that date, else its last bill (an estimate).
  const charges = useMemo<Charge[]>(
    () =>
      upcomingCharges(recurringPayments, 30, today).map(({ payment, date }) => {
        const variable = payment.kind === 'bill' && isVariable(payment);
        const posted = variable ? billOn(billsByPayment.get(payment.id) ?? [], date) : undefined;
        return { payment, date, amount: posted?.amount ?? payment.amount, variable, estimated: variable && !posted };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recurringPayments, billsByPayment],
  );

  // The agenda, one card per calendar month
  const months = useMemo(() => {
    const groups = new Map<string, Charge[]>();
    for (const charge of charges) {
      const month = charge.date.toLocaleDateString('en-IN', { month: 'long' });
      groups.set(month, [...(groups.get(month) ?? []), charge]);
    }
    return [...groups.entries()];
  }, [charges]);

  const chargesTotal = useMemo(() => {
    if (!rates) return null;
    return charges.reduce(
      (total, charge) => total + convert(charge.amount, charge.payment.currency, displayCurrency, rates),
      0,
    );
  }, [charges, rates, displayCurrency]);

  // Category breakdown of the monthly total
  const categories = useMemo(() => {
    if (!rates) return [];
    const totals = new Map<string, number>();
    for (const payment of running) {
      const monthly = convert(monthlyNative.get(payment.id) ?? 0, payment.currency, displayCurrency, rates);
      const key = categoryLabel(payment.category);
      totals.set(key, (totals.get(key) || 0) + monthly);
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [running, monthlyNative, rates, displayCurrency]);
  const categoriesSum = categories.reduce((sum, [, amount]) => sum + amount, 0);

  // Each payment over this calendar year (charges so far + still to come), in
  // the display currency, largest first
  const yearRows = useMemo(() => {
    if (!rates) return [];
    return recurringPayments
      .map((payment) => {
        const stats = paymentYear(payment, billsByPayment.get(payment.id) ?? [], today);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recurringPayments, billsByPayment, rates, displayCurrency]);
  const yearCharged = yearRows.reduce((sum, row) => sum + row.soFar, 0);
  const yearToCome = yearRows.reduce((sum, row) => sum + row.toCome, 0);
  const billRows = yearRows.filter((row) => row.payment.kind === 'bill');
  const billsTotal = billRows.reduce((sum, row) => sum + row.total, 0);
  const billsEstimated = billRows.reduce((sum, row) => sum + row.estimated, 0);
  const counted = rates ? yearRows.map((row) => row.payment) : running;
  const billCount = counted.filter((payment) => payment.kind === 'bill').length;
  const subscriptionCount = counted.length - billCount;

  // The biggest yearly or quarterly renewal in the window: easy to forget, worth a heads-up
  const bigRenewal = useMemo(() => {
    if (!rates || chargesTotal === null || chargesTotal <= 0) return null;
    let best: { charge: (typeof charges)[number]; converted: number } | null = null;
    for (const charge of charges) {
      if (charge.payment.frequency !== 'yearly' && charge.payment.frequency !== 'quarterly') continue;
      const converted = convert(charge.amount, charge.payment.currency, displayCurrency, rates);
      if (!best || converted > best.converted) best = { charge, converted };
    }
    return best ? { ...best, share: Math.round((best.converted / chargesTotal) * 100) } : null;
  }, [charges, chargesTotal, rates, displayCurrency]);

  if (isLoading) {
    return (
      <div className="text-center py-16">
        <LoadingAnimation size="large" />
      </div>
    );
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

  // Outside the agenda, nothing else marks an estimate.
  const roughAmount = (charge: Charge) => `${charge.estimated ? '≈ ' : ''}${chargeAmount(charge)}`;

  return (
    <div>
      {error && (
        <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium">
          {error}
        </p>
      )}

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

        {charges.length > 0 && (
          <div className="relative flex-[1_1_240px] flex flex-col gap-2.5">
            <Link
              href={paymentHref(charges[0].payment.id, '/dashboard')}
              className="bg-surface rounded-[22px] px-4.5 py-4 flex items-center gap-3.5 shadow-float text-left"
            >
              <DateTile
                date={charges[0].date}
                highlight={charges[0].date.getTime() === today.getTime()}
                category={charges[0].payment.category}
                size="sm"
              />
              <span className="flex-1 min-w-0">
                <span className="block text-[12.5px] text-muted font-medium">Next up</span>
                <span className="block font-bold truncate">{charges[0].payment.name}</span>
              </span>
              <span className="font-mono tnum font-medium">{roughAmount(charges[0])}</span>
            </Link>
            <div className="bg-hero-chip rounded-[22px] px-4.5 py-3.5 flex justify-between gap-3 text-[13.5px] text-ink-soft whitespace-nowrap">
              <span>
                Next 30 days · {charges.length} charge{charges.length === 1 ? '' : 's'}
              </span>
              <b className="font-mono font-medium tnum text-ink">
                {charges.some((charge) => charge.estimated) ? '≈ ' : ''}
                {money(chargesTotal)}
              </b>
            </div>
          </div>
        )}
      </section>

      <div className="flex flex-wrap gap-7 items-start">
        {/* Coming up */}
        <section aria-labelledby="coming-up-heading" className="flex-[999_1_540px] min-w-0">
          <h2 id="coming-up-heading" className="font-display font-extrabold text-2xl tracking-tight mb-3.5">
            Coming up
          </h2>
          {charges.length === 0 ? (
            <p className="card text-muted text-sm px-6 py-6">No charges in the next 30 days.</p>
          ) : (
            <div className="flex flex-col gap-3.5">
              {months.map(([month, monthCharges]) => (
                <div key={month} className="card p-2">
                  <div className="flex items-baseline justify-between gap-3 px-3.5 pt-2.5 pb-1.5 text-sm text-muted max-sm:px-2.5">
                    <h3 className="font-bold">{month}</h3>
                    {rates && (
                      <span className="font-mono tnum">
                        {money(monthCharges.reduce((sum, charge) => sum + (inDisplay(charge) ?? 0), 0))}
                      </span>
                    )}
                  </div>
                  <ul>
                    {monthCharges.map((charge) => {
                      const rowKey = `${charge.payment.id}-${charge.date.toISOString()}`;
                      const open = posting === rowKey;
                      return (
                        <li
                          key={rowKey}
                          className={`rounded-[20px] ${open ? 'bg-hover' : ''} ${
                            highlightedId === charge.payment.id ? FLASH_CLASS : ''
                          }`}
                        >
                          <AgendaRow
                            charge={charge}
                            amount={chargeAmount(charge)}
                            billed={
                              rates && charge.payment.currency !== displayCurrency
                                ? formatMoney(charge.amount, charge.payment.currency)
                                : null
                            }
                            isToday={charge.date.getTime() === today.getTime()}
                            open={open}
                            onToggle={() => setPosting(open ? null : rowKey)}
                          />
                          {open && (
                            <InlinePanel
                              label={`Post a bill: ${charge.payment.name}`}
                              onClose={() => setPosting(null)}
                              onTint
                              className="mx-3.5 mb-3 mt-1 max-sm:mx-2"
                            >
                              <PostBillForm
                                payment={charge.payment}
                                dueDate={charge.date}
                                idPrefix={`post-${rowKey}`}
                                onPosted={() => setPosting(null)}
                                onCancel={() => setPosting(null)}
                              />
                              <Link
                                href={paymentHref(charge.payment.id, '/dashboard')}
                                className="inline-block -mt-1 text-[13px] font-semibold text-accent hover:text-accent-deep"
                              >
                                All bills and history →
                              </Link>
                            </InlinePanel>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Side column */}
        <aside className="flex-[1_1_300px] min-w-0 flex flex-col gap-7">
          {categories.length > 0 && categoriesSum > 0 && (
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
                        width: `${(amount / categoriesSum) * 100}%`,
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
                          {Math.round((amount / categoriesSum) * 100)}%
                        </span>
                      </span>
                      <span className="font-mono tnum text-sm">{formatMoney(amount, displayCurrency)}</span>
                    </li>
                  ))}
                </ul>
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
                  . That&apos;s {bigRenewal.share}% of the next 30 days.
                </p>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

interface AgendaRowProps {
  charge: Charge;
  /** In the display currency */
  amount: string;
  /** What is really billed, when that is another currency */
  billed: string | null;
  isToday: boolean;
  /** The row's bill form is open */
  open: boolean;
  onToggle: () => void;
}

/** One upcoming charge. An estimated amount is a button that opens the bill form. */
function AgendaRow({ charge, amount, billed, isToday, open, onToggle }: AgendaRowProps) {
  const { payment, date, estimated, variable } = charge;
  const details = [
    payment.frequency === 'monthly' ? null : FREQUENCY_LABEL[payment.frequency].toLowerCase(),
    estimated ? 'last bill' : variable ? 'posted' : null,
  ].filter(Boolean);
  const amountClass = 'shrink-0 font-mono tnum font-medium text-[15.5px] text-right sm:min-w-[104px]';

  return (
    <div className="flex items-center rounded-[20px] hover:bg-hover transition-colors">
      <Link
        href={paymentHref(payment.id, '/dashboard')}
        className={`flex-1 min-w-0 flex items-center gap-3.5 min-h-13 py-2 pl-3.5 rounded-[20px] max-sm:gap-2.5 max-sm:pl-2.5 ${
          estimated ? '' : 'pr-3.5 max-sm:pr-2.5'
        }`}
      >
        <span
          className={`shrink-0 w-[74px] flex items-baseline gap-2 max-sm:w-9 max-sm:flex-col max-sm:gap-0 ${
            isToday ? 'text-accent' : ''
          }`}
        >
          <span className="font-mono tnum font-medium sm:w-5 sm:text-right">{date.getDate()}</span>{' '}
          <span className={`text-[13px] max-sm:text-xs ${isToday ? 'font-semibold' : 'text-muted'}`}>
            {isToday ? 'Today' : date.toLocaleDateString('en-IN', { weekday: 'short' })}
          </span>
        </span>
        <BrandIcon name={payment.name} category={payment.category} />
        <span className="flex-1 min-w-0 flex items-center gap-3.5 max-sm:flex-col max-sm:items-start max-sm:gap-1">
          {/* On phones a long name wraps, and the dot (no width of its own) stays by its last word. */}
          <span className="sm:flex-1 min-w-0 max-w-full sm:flex sm:items-center sm:gap-0.5 max-sm:pr-3.5 max-sm:leading-tight">
            <span className="font-semibold text-[15.5px] leading-tight sm:truncate">{payment.name}</span>
            <CategoryDot category={payment.category} />
          </span>
          {(details.length > 0 || billed) && (
            <span className="shrink-0 flex items-center gap-1.5 text-[13px] text-muted whitespace-nowrap">
              {details.length > 0 && <span>{details.join(' · ')}</span>}{' '}
              {billed && (
                <span className="rounded-[7px] bg-bg text-ink-soft px-1.5 py-0.5 font-mono tnum text-[12.5px]">{billed}</span>
              )}
            </span>
          )}
        </span>{' '}
        {!estimated && <span className={amountClass}>{amount}</span>}
      </Link>
      {estimated && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={
            open ? `Cancel posting a bill for ${payment.name}` : `Post a bill for ${payment.name}, estimated at ${amount}`
          }
          title="Enter this bill"
          className="group/amount shrink-0 min-h-11 pl-3.5 pr-3.5 rounded-[20px] cursor-pointer max-sm:pl-2.5 max-sm:pr-2.5"
        >
          <span className={`${amountClass} flex items-center justify-end gap-1.5 text-muted group-hover/amount:text-accent-deep`}>
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              className="w-3.5 h-3.5 text-accent"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19z" />
            </svg>
            <span className="border-b-[1.5px] border-dashed border-accent">{amount}</span>
          </span>
        </button>
      )}
    </div>
  );
}

/** The category as a dot; hovering names it. Screen readers always get the name. */
function CategoryDot({ category }: { category: string | null }) {
  return (
    <span className="group/dot relative shrink-0 w-6 h-6 max-sm:w-4 max-sm:h-4 max-sm:-mr-4 inline-flex align-middle items-center justify-center">
      <span aria-hidden className="w-2 h-2 rounded-full" style={{ background: categoryColor(category) }} />
      <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 z-10 rounded-lg bg-ink text-surface px-2 py-1 text-xs font-semibold whitespace-nowrap opacity-0 group-hover/dot:opacity-100 transition-opacity">
        {categoryLabel(category)}
      </span>
    </span>
  );
}
