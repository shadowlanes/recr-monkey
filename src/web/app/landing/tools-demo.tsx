'use client';

import { useState } from 'react';
import { LATE_LABEL } from './sample';
import styles from './landing.module.css';

const TASKS = [
  { task: 'Pay du', name: 'du', amount: 'AED 389', due: LATE_LABEL, late: true },
  { task: 'Pay DEWA', name: 'DEWA', amount: 'AED 412', due: 'Due 18th', late: false },
  { task: 'Move to savings', name: 'Savings', amount: 'AED 500', due: 'Due 25th', late: false },
];

const CHAT = [
  { me: true, text: 'Which bills do I still have to pay?' },
  {
    me: false,
    text: 'Two bills: du for AED 389, which is 5 days late, and DEWA on the 18th, about AED 412 going by your last bill.',
  },
  { me: true, text: 'I just paid du.' },
  { me: false, text: 'Marked as paid. Only DEWA is left.' },
];

const COLUMN = 'p-4 sm:p-5.5';
const COLUMN_TITLE = 'font-bold text-[15px] mb-2.5';
const ROW = 'flex items-center min-h-14 text-[15px] leading-tight';

function SyncDemo() {
  const [paid, setPaid] = useState<string[]>([]);
  const toggle = (name: string) =>
    setPaid((names) => (names.includes(name) ? names.filter((other) => other !== name) : [...names, name]));

  return (
    <div className="card flex-1 grid grid-cols-[1.1fr_1fr] overflow-hidden">
      <div role="group" aria-label="Google Tasks" className={COLUMN}>
        <p className={COLUMN_TITLE}>Google Tasks</p>
        {TASKS.map(({ task, name, amount }) => (
          <label key={name} className={`${ROW} gap-2.5 cursor-pointer`}>
            <input type="checkbox" checked={paid.includes(name)} onChange={() => toggle(name)} className={styles.tick} />
            <span>
              <span className={`font-semibold ${paid.includes(name) ? 'line-through text-muted' : ''}`}>{task}</span>
              <span className="block font-mono tnum text-[13px] text-muted">{amount}</span>
            </span>
          </label>
        ))}
      </div>
      <div role="group" aria-label="recr" aria-live="polite" className={`${COLUMN} bg-accent-soft`}>
        <p className={COLUMN_TITLE}>recr</p>
        {TASKS.map(({ name, amount, due, late }) => {
          const done = paid.includes(name);
          const tone = done
            ? `bg-cat-health-soft text-cat-health-ink ${styles.pop}`
            : late
              ? 'bg-danger-soft text-danger'
              : 'bg-surface text-accent-deep';
          return (
            <div key={name} className={`${ROW} justify-between gap-1.5`}>
              <span>
                <span className="font-semibold">{name}</span>
                <span className="block font-mono tnum text-[13px] text-muted max-sm:hidden">{amount}</span>
              </span>
              <span
                key={String(done)}
                className={`shrink-0 rounded-full px-2 sm:px-3 py-1 text-xs sm:text-[13px] font-semibold ${tone}`}
              >
                {done ? 'Paid' : due}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function ToolsDemo() {
  return (
    <div className="grid min-[821px]:grid-cols-[1.25fr_1fr] gap-10 lg:gap-16">
      <div className="flex flex-col min-w-0">
        <h3 className="font-display font-extrabold tracking-tight text-2xl mb-2">Tick it off in Google Tasks</h3>
        <p className="text-muted leading-relaxed mb-6">
          Bills you pay by hand become tasks. Mark one done in either place and the other catches up. Try it:
        </p>
        <SyncDemo />
      </div>
      <div className="flex flex-col min-w-0">
        <h3 className="font-display font-extrabold tracking-tight text-2xl mb-2">Ask your AI assistant</h3>
        <p className="text-muted leading-relaxed mb-6">
          Connect Claude or another assistant and ask in your own words. An API key can be read-only, too.
        </p>
        <div className="flex-1 flex flex-col justify-center gap-3 rounded-[28px] bg-hero p-5 sm:p-6 text-[15px] leading-normal">
          {CHAT.map(({ me, text }) => (
            <p
              key={text}
              className={`rounded-[20px] px-4 py-3 max-w-[90%] ${
                me ? 'self-end rounded-br-md bg-accent text-on-accent' : 'self-start rounded-bl-md bg-surface'
              }`}
            >
              {text}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
