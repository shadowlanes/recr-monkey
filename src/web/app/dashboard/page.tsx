'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useData } from '../contexts/data-context';
import { useSettings } from '../contexts/settings-context';
import { newPaymentHref, paymentHref } from './routes';
import PostBillForm from './post-bill-form';
import { convert, formatMoney, FREQUENCY_LABEL } from '../lib/money';
import { billOn, isVariable, monthlyEquivalent, paymentYear } from '../lib/bills';
import { groupBills } from '../lib/bill-groups';
import { hasEnded, upcomingCharges, startOfDay } from '../lib/upcoming';
import { categoryColor, categoryInk, categoryLabel, categorySoft } from '../lib/categories';
import BrandIcon from '../components/ui/brand-icon';
import DateTile from '../components/ui/date-tile';
import EmptyState from '../components/ui/empty-state';
import Button, { buttonClass } from '../components/ui/button';
import InlinePanel from '../components/ui/inline-panel';
import { FLASH_CLASS, useNotice } from '../components/ui/notice';
import LoadingAnimation from '../components/loading-animation';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export default function Overview() {
  const { recurringPayments, bills, isLoading, error } = useData();
  const { rates, displayCurrency } = useSettings();
  const { highlightedId } = useNotice();
  // The agenda row whose "Post bill" form is open (payment id + date)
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
  const charges = useMemo(
    () =>
      upcomingCharges(recurringPayments, 30, today).map(({ payment, date }) => {
        const variable = payment.kind === 'bill' && isVariable(payment);
        const posted = variable ? billOn(billsByPayment.get(payment.id) ?? [], date) : undefined;
        return { payment, date, amount: posted?.amount ?? payment.amount, variable, estimated: variable && !posted };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recurringPayments, billsByPayment],
  );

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
  const nativeAmount = (charge: (typeof charges)[number]) =>
    `${charge.estimated ? '~' : ''}${formatMoney(charge.amount, charge.payment.currency)}`;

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
              <span className="font-mono tnum font-medium">{nativeAmount(charges[0])}</span>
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
            <div className="card p-2">
              {charges.map((charge) => {
                const isToday = charge.date.getTime() === today.getTime();
                const converted =
                  rates && charge.payment.currency !== displayCurrency
                    ? convert(charge.amount, charge.payment.currency, displayCurrency, rates)
                    : null;
                const note = [
                  charge.estimated ? 'last bill' : charge.variable ? 'posted' : null,
                  converted !== null ? `≈ ${formatMoney(converted, displayCurrency)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const rowKey = `${charge.payment.id}-${charge.date.toISOString()}`;
                const open = posting === rowKey;
                return (
                  <div
                    key={rowKey}
                    className={`rounded-[22px] ${open ? 'bg-hover' : ''} ${
                      highlightedId === charge.payment.id ? FLASH_CLASS : ''
                    }`}
                  >
                    <div className="flex items-center rounded-[20px] hover:bg-hover transition-colors">
                      <Link
                        href={paymentHref(charge.payment.id, '/dashboard')}
                        className="flex-1 min-w-0 grid grid-cols-[auto_1fr_auto] items-center gap-4 px-3.5 py-2.5 rounded-[20px] text-left max-sm:gap-3"
                      >
                        {/* On phones the logo is a badge on the date, leaving the width to the name. */}
                        <span className="relative flex items-center gap-4">
                          <DateTile date={charge.date} highlight={isToday} category={charge.payment.category} />
                          <BrandIcon
                            name={charge.payment.name}
                            category={charge.payment.category}
                            className="max-sm:absolute max-sm:-top-2 max-sm:-right-2.5 max-sm:w-6 max-sm:h-6 max-sm:rounded-[8px] max-sm:text-xs max-sm:ring-2 max-sm:ring-surface"
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block font-bold text-[15.5px] truncate">{charge.payment.name}</span>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[12.5px] text-muted">
                            <span>
                              {isToday
                                ? 'today'
                                : charge.date.toLocaleDateString('en-IN', { weekday: 'short' }).toLowerCase()}
                            </span>
                            <span
                              className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                              style={{
                                background: categorySoft(charge.payment.category),
                                color: categoryInk(charge.payment.category),
                              }}
                            >
                              {categoryLabel(charge.payment.category)}
                            </span>
                            {charge.payment.kind === 'bill' && (
                              <span className="rounded-full border-[1.5px] border-line px-2 py-px text-[11.5px] font-semibold text-ink-soft">
                                bill · {charge.variable ? 'varies' : 'fixed'}
                              </span>
                            )}
                            <span>{FREQUENCY_LABEL[charge.payment.frequency].toLowerCase()}</span>
                          </span>
                        </span>
                        <span className="text-right font-mono tnum">
                          <span className="block font-medium text-[15.5px]">{nativeAmount(charge)}</span>
                          {note && <span className="block text-xs text-muted mt-0.5">{note}</span>}
                        </span>
                      </Link>
                      {charge.estimated && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mr-3 shrink-0"
                          onClick={() => setPosting(open ? null : rowKey)}
                          aria-expanded={open}
                          aria-label={
                            open ? `Cancel posting a bill for ${charge.payment.name}` : `Post a bill for ${charge.payment.name}`
                          }
                        >
                          {open ? 'Cancel' : 'Post bill'}
                        </Button>
                      )}
                    </div>
                    {open && (
                      <InlinePanel
                        label={`Post a bill: ${charge.payment.name}`}
                        onClose={() => setPosting(null)}
                        onTint
                        className="mx-3.5 mb-3 mt-1 sm:ml-[86px]"
                      >
                        <PostBillForm
                          payment={charge.payment}
                          dueDate={charge.date}
                          idPrefix={`post-${rowKey}`}
                          onPosted={() => setPosting(null)}
                        />
                        <Link
                          href={paymentHref(charge.payment.id, '/dashboard')}
                          className="inline-block -mt-1 text-[13px] font-semibold text-accent hover:text-accent-deep"
                        >
                          All bills and history →
                        </Link>
                      </InlinePanel>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {charges.some((charge) => charge.estimated) && (
            <p className="text-xs text-muted mt-2.5 mx-1.5">
              Bills that vary show <b className="text-ink">~</b> and use your last bill until the new one is posted.
            </p>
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
                  <b className="font-mono font-medium tnum">{nativeAmount(bigRenewal.charge)}</b>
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
