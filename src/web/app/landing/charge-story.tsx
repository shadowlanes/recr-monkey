'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { brandLogo } from '../lib/brands';
import { categoryColor } from '../lib/categories';
import { formatMoney } from '../lib/money';
import { ACCOUNTS, CHARGES, DEWA_BILLS, inCurrency, LATE_LABEL, LATE_PAYMENT, totalIn } from './sample';
import { placeCharges, STEPS } from './story-layout';
import { useMediaQuery } from './use-media-query';
import styles from './landing.module.css';

const STORY = [
  {
    title: 'The problem: every charge looks small',
    text: '₹139 here, $11.99 there. They land on nine different days under names you barely recognise, and none is big enough to make you stop and look.',
  },
  {
    title: 'No statement shows them all',
    text: 'Some go to one card, some to another, the rest straight from the bank. Each account knows its own share, in its own mix of currencies. Nobody adds it up.',
  },
  {
    title: 'And the ones you pay yourself slip',
    text: 'The electricity bill is a different amount every month. The internet bill waits for you to remember it, until you don’t.',
  },
  {
    title: 'The solution: one list, in order',
    text: 'recr lines up the next 30 days, late ones first. Each charge keeps its real price in its own currency, with the amount in yours beside it.',
  },
  {
    title: 'And one number you can trust',
    text: 'Everything you pay, worked out per month in the currency you think in. When a price changes or you cancel something, the number follows.',
  },
];

const FIRST_SOLUTION = STEPS.indexOf('agenda');
const HIGHEST_BILL = Math.max(...DEWA_BILLS.map((bill) => bill.amount));

const CATEGORY_TOTALS = [...new Set(CHARGES.map((charge) => charge.category))]
  .map((category) => ({
    category,
    amount: totalIn('AED', CHARGES.filter((charge) => charge.category === category)),
  }))
  .sort((a, b) => b.amount - a.amount);

const aed = (amount: number) => formatMoney(Math.round(amount), 'AED');

/** Lets CSS stagger items by their index. */
const nth = (index: number) => ({ '--i': index }) as CSSProperties;

/** The same nine charges, rearranged as the reader scrolls through the steps. */
export default function ChargeStory() {
  const compact = useMediaQuery('(max-width: 820px)');
  const [active, setActive] = useState(0);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const steps = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  // The active step is the one crossing a thin line: mid-screen, or below the
  // stage on small screens, where the stage covers the top.
  useEffect(() => {
    const sections = [...(steps.current?.children ?? [])];
    const observer = new IntersectionObserver(
      (entries) => {
        const entered = entries.find((entry) => entry.isIntersecting);
        if (entered) setActive(sections.indexOf(entered.target));
      },
      { rootMargin: compact ? '-78% 0px -21% 0px' : '-55% 0px -44% 0px' },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [compact]);

  const step = STEPS[active];
  const placements = size && placeCharges(step, size.width, size.height);
  const late = placements?.[CHARGES.findIndex((charge) => charge.name === LATE_PAYMENT)];

  return (
    <div id="how" className={styles.story} data-solved={active >= FIRST_SOLUTION || undefined}>
      <div className={styles.storyGrid}>
        <div className={styles.stageBox}>
          {/* A picture of what the steps say in words */}
          <div ref={stage} aria-hidden className={styles.stage} data-step={step}>
            <div className={styles.scene} data-for="accounts">
              {ACCOUNTS.map((account, index) => (
                <div key={account.name} className={styles.account} style={{ left: `${index * 34}%` }}>
                  {account.name}
                  <span className="block text-[13px] font-normal text-ink-soft">{account.detail}</span>
                </div>
              ))}
              <div className={styles.unknown}>
                Monthly total
                <span className="font-display font-extrabold text-[32px] sm:text-[44px]">?</span>
              </div>
            </div>

            <div className={styles.scene} data-for="byHand">
              <div className={styles.bars}>
                {DEWA_BILLS.map((bill, index) => (
                  <div key={bill.month} style={{ ...nth(index), height: `${(bill.amount / HIGHEST_BILL) * 100}%` }}>
                    {bill.month}
                    <span className="font-mono tnum font-medium">{bill.amount}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`${styles.scene} card`} data-for="agenda">
              <p className={`${styles.agendaTitle} font-display font-extrabold`}>Coming up</p>
            </div>

            <div className={`${styles.scene} card`} data-for="total">
              <div className={styles.total}>
                <p>You spend about</p>
                <p className={`${styles.totalSum} font-display font-extrabold text-ink`}>{aed(totalIn('AED'))}</p>
                <p>a month, on nine payments</p>
                <div className="flex gap-1 h-6 mt-5 mb-3.5">
                  {CATEGORY_TOTALS.map(({ category, amount }) => (
                    <span
                      key={category}
                      className="rounded-[7px] min-w-2"
                      style={{ flex: `${amount} 0 0`, background: categoryColor(category) }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
                  {CATEGORY_TOTALS.map(({ category, amount }) => (
                    <span key={category} className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: categoryColor(category) }} />
                      {category} <span className="font-mono tnum font-medium">{aed(amount)}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {placements?.map(({ mode, x, y, width, height, rotate = 0, faded }, index) => {
              const charge = CHARGES[index];
              const native = formatMoney(charge.amount, charge.currency);
              const isLate = charge.name === LATE_PAYMENT;
              return (
                <div
                  key={charge.name}
                  className={styles.charge}
                  data-mode={mode}
                  data-late={isLate || undefined}
                  style={{
                    ...nth(index),
                    width,
                    height,
                    opacity: faded ? 0.4 : 1,
                    transform: `translate(${x}px, ${y}px) rotate(${rotate}deg)`,
                  }}
                >
                  {mode === 'row' && <span className={`${styles.day} font-mono tnum`}>{charge.day}</span>}
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small local SVG */}
                  <img src={brandLogo(charge.name) ?? ''} alt="" />
                  {mode === 'statement' && (
                    <span className={styles.label}>
                      <span className="block truncate font-mono text-[13px] text-muted">{charge.statement}</span>
                      <span className="block font-mono tnum font-medium text-[15px]">{native}</span>
                    </span>
                  )}
                  {mode === 'price' && (
                    <span className={`${styles.price} font-mono tnum font-medium`}>{native}</span>
                  )}
                  {mode === 'row' && (
                    <>
                      <span className={`${styles.label} truncate font-semibold`}>
                        {charge.name}
                        <span className={styles.note}>
                          {isLate ? LATE_LABEL : charge.currency !== 'AED' && native}
                        </span>
                      </span>
                      <span className="font-mono tnum font-medium text-sm">
                        {formatMoney(inCurrency(charge, 'AED'), 'AED')}
                      </span>
                    </>
                  )}
                </div>
              );
            })}

            {step === 'byHand' && late && (
              <span className={styles.lateTag} style={{ top: late.y + late.height / 2 }}>
                {LATE_LABEL}
              </span>
            )}
          </div>
        </div>

        <div ref={steps}>
          {STORY.map(({ title, text }) => (
            <section key={title} className={styles.step}>
              <h2 className="font-display font-extrabold tracking-tight leading-[1.06] text-balance text-[clamp(30px,3.7vw,48px)]">
                {title}
              </h2>
              <p className="text-ink-soft text-[17px] leading-relaxed max-w-[34em]">{text}</p>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
