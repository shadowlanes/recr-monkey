'use client';

import { useEffect, useRef, useState } from 'react';
import { brandLogo } from '../lib/brands';
import { DISPLAY_CURRENCIES, formatMoney } from '../lib/money';
import { CHARGES, totalIn } from './sample';
import { REDUCED_MOTION, useMediaQuery } from './use-media-query';
import styles from './landing.module.css';

// The logo's two arrows as a month: they fill in day by day, and each charge
// adds to the total as its day comes.

const DAYS = 30;
const SWEEP_SECONDS = 11;
const HOLD_SECONDS = 4;
const RADIUS = 222;
const ARROWS = [
  { from: 14, to: 166 },
  { from: 194, to: 346 },
];

type Point = [number, number];

// Rounded, so the server and the browser print the same numbers.
const round = (value: number) => Math.round(value * 100) / 100;

/** A point on the 600-unit drawing; degrees run clockwise from the top. */
function pointAt(degrees: number, radius = RADIUS): Point {
  const angle = (degrees * Math.PI) / 180;
  return [round(300 + radius * Math.sin(angle)), round(300 - radius * Math.cos(angle))];
}

const dayAngle = (day: number) => (day <= 15 ? 14 + ((day - 0.5) / 15) * 150 : 194 + ((day - 15.5) / 15) * 150);
const arcPath = (from: number, to: number) => `M${pointAt(from)}A${RADIUS} ${RADIUS} 0 0 1 ${pointAt(to)}`;
const headPath = (at: number) =>
  `M${pointAt(at - 10, RADIUS + 31)}L${pointAt(at)}L${pointAt(at - 11, RADIUS - 27)}`;

interface Frame {
  day: number;
  /** Dollars counted so far; runs up to the real sum */
  spent: number;
}

const FULL_MONTH: Frame = { day: DAYS, spent: totalIn('USD') };

function nextFrame(frame: Frame, day: number, seconds: number): Frame {
  const target = totalIn('USD', CHARGES.filter((charge) => charge.day <= day));
  const step = frame.spent + (target - frame.spent) * Math.min(1, seconds * 9);
  const spent = target < frame.spent || target - step < 0.1 ? target : step;
  return day === frame.day && spent === frame.spent ? frame : { day, spent };
}

export default function MonthLoop() {
  const calm = useMediaQuery(REDUCED_MOTION);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [currency, setCurrency] = useState<string>('AED');
  const [animated, setAnimated] = useState(FULL_MONTH);
  const clock = useRef(SWEEP_SECONDS); // opens on the full month
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const playing = !calm && !paused && visible;
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let request = requestAnimationFrame(function tick(now) {
      const seconds = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      clock.current = (clock.current + seconds) % (SWEEP_SECONDS + HOLD_SECONDS);
      const day = Math.min(DAYS, (clock.current / SWEEP_SECONDS) * DAYS);
      setAnimated((frame) => nextFrame(frame, day, seconds));
      request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [playing]);

  const { day, spent } = calm ? FULL_MONTH : animated;
  const full = day >= DAYS;
  const isNow = (chargeDay: number) => !full && day >= chargeDay && day - chargeDay < 2;
  const current = CHARGES.find((charge) => isNow(charge.day));
  const total = (spent / FULL_MONTH.spent) * totalIn(currency);

  return (
    <section ref={box} aria-label="A sample month" className={styles.loop}>
      <svg viewBox="0 0 600 600" aria-hidden className={styles.ring}>
        {ARROWS.map(({ from, to }, index) => {
          const filled = Math.max(0, Math.min(1, (day - index * 15) / 15));
          return (
            <g key={from}>
              <path d={arcPath(from, to)} />
              <path d={headPath(to)} />
              <path
                className={styles.filled}
                pathLength={100}
                d={arcPath(from, to)}
                strokeDasharray={`${filled * 100} 200`}
                opacity={filled > 0 ? 1 : 0}
              />
              <path className={styles.filled} d={headPath(to)} opacity={filled === 1 ? 1 : 0} />
            </g>
          );
        })}
      </svg>

      {CHARGES.map((charge) => {
        const [x, y] = pointAt(dayAngle(charge.day));
        return (
          <div
            key={charge.name}
            className={styles.stop}
            data-waiting={day < charge.day || undefined}
            data-now={isNow(charge.day) || undefined}
            style={{ left: `${round(x / 6)}%`, top: `${round(y / 6)}%` }}
          >
            <span className={styles.tile}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a small local SVG */}
              <img src={brandLogo(charge.name) ?? ''} alt={charge.name} />
            </span>
            <span className={`${styles.price} font-mono tnum font-medium`}>
              {formatMoney(charge.amount, charge.currency)}
            </span>
          </div>
        );
      })}

      <div className={styles.core}>
        <p className="font-semibold">In one month</p>
        <p className={`${styles.sum} font-display font-extrabold tnum text-ink`}>
          {formatMoney(Math.round(total), currency)}
        </p>
        <p>
          {full
            ? '9 charges, 3 currencies'
            : current
              ? `${current.name}, ${formatMoney(current.amount, current.currency)}`
              : `Day ${Math.max(1, Math.ceil(day))}`}
        </p>
        <div role="group" aria-label="Show the total in" className="flex rounded-full bg-hero-chip p-[3px] mt-2">
          {DISPLAY_CURRENCIES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === currency}
              onClick={() => setCurrency(option)}
              className={`relative before:absolute before:-inset-y-1.5 before:inset-x-0 min-h-[34px] rounded-full px-3 font-mono text-[13px] font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 ${
                option === currency ? 'bg-accent text-on-accent' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      {!calm && (
        <button
          type="button"
          aria-label={paused ? 'Play animation' : 'Pause animation'}
          onClick={() => setPaused(!paused)}
          className="absolute right-0 bottom-0 w-11 h-11 rounded-full bg-hero-chip text-accent-deep flex items-center justify-center cursor-pointer hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent"
        >
          <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d={paused ? 'M4 2l10 6-10 6z' : 'M3 2h3.5v12H3zM9.5 2H13v12H9.5z'} />
          </svg>
        </button>
      )}
    </section>
  );
}
