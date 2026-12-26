'use client';

import { Field, Input } from '../../components/ui/field';
import type { Frequency } from '../../lib/money';
import { cyclesLabel, formatTrialDay } from '../../lib/trials';
import { trialEnd } from '../../lib/upcoming';

const MAX_CYCLES = 60;
const STEP_CLASS =
  'w-11.5 h-11.5 inline-flex items-center justify-center rounded-2xl border-[1.5px] border-line bg-surface cursor-pointer hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed';

interface TrialFieldsProps {
  idPrefix: string;
  frequency: Frequency;
  cycles: number;
  /** YYYY-MM-DD */
  start: string;
  onChange: (change: { trialCycles?: number; trialStart?: string }) => void;
}

/** How long a free trial lasts, in billing cycles, and the dates that follow from it. */
export default function TrialFields({ idPrefix, frequency, cycles, start, onChange }: TrialFieldsProps) {
  const end = start ? trialEnd(start, frequency, cycles) : null;
  const before = (days: number) => end && new Date(end.getFullYear(), end.getMonth(), end.getDate() - days);
  const dates: [string, Date | null][] = [
    ['Reminder', before(2)],
    ['Last day to cancel', before(1)],
    ['First charge', end],
  ];
  const step = (by: number, label: string, path: string) => (
    <button
      type="button"
      aria-label={label}
      className={STEP_CLASS}
      disabled={cycles + by < 1 || cycles + by > MAX_CYCLES}
      onClick={() => onChange({ trialCycles: cycles + by })}
    >
      <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d={path} />
      </svg>
    </button>
  );

  return (
    <div role="group" aria-label="Free trial" className="bg-hover border-[1.5px] border-accent-soft rounded-[20px] p-4 mb-4">
      <div className="flex flex-wrap gap-x-6">
        <Field label="Free for">
          <div className="flex items-center gap-2.5">
            {step(-1, 'Shorter trial', 'M5 12h14')}
            <output className="min-w-24 text-center font-bold">{cyclesLabel(cycles, frequency)}</output>
            {step(1, 'Longer trial', 'M12 5v14M5 12h14')}
          </div>
        </Field>
        <div className="flex-[1_1_180px]">
          <Field label="Trial started on" htmlFor={`${idPrefix}-trial-start`}>
            <Input
              id={`${idPrefix}-trial-start`}
              type="date"
              value={start}
              onChange={(e) => onChange({ trialStart: e.target.value })}
              className="bg-surface"
              required
            />
          </Field>
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-7 gap-y-2.5">
        {dates.map(([label, date]) => (
          <div key={label}>
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="font-semibold text-sm">{date ? formatTrialDay(date) : '—'}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
