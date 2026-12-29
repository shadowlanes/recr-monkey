'use client';

import { Field, Input, Select } from '../../components/ui/field';
import { formatTrialDay } from '../../lib/trials';
import { trialEnd, type TrialLength } from '../../lib/upcoming';

const MAX_COUNT = 365;
const UNITS: { value: TrialLength['unit']; label: string }[] = [
  { value: 'day', label: 'days' },
  { value: 'week', label: 'weeks' },
  { value: 'month', label: 'months' },
  { value: 'year', label: 'years' },
];

/** Whether what was typed is a length a trial can have. */
export const isTrialCount = (typed: string) => /^\d+$/.test(typed) && Number(typed) >= 1 && Number(typed) <= MAX_COUNT;

interface TrialFieldsProps {
  idPrefix: string;
  /** As typed. */
  count: string;
  unit: TrialLength['unit'];
  /** YYYY-MM-DD */
  start: string;
  onChange: (change: { trialCount?: string; trialUnit?: TrialLength['unit']; trialStart?: string }) => void;
}

/** How long a free trial lasts, whatever the billing cycle, and the dates that follow from it. */
export default function TrialFields({ idPrefix, count, unit, start, onChange }: TrialFieldsProps) {
  const end = start && isTrialCount(count) ? trialEnd(start, { count: Number(count), unit }) : null;
  const before = (days: number) => end && new Date(end.getFullYear(), end.getMonth(), end.getDate() - days);
  const dates: [string, Date | null][] = [
    ['Reminder', before(2)],
    ['Last day to cancel', before(1)],
    ['First charge', end],
  ];

  return (
    <div role="group" aria-label="Free trial" className="bg-hover border-[1.5px] border-accent-soft rounded-[20px] p-4 mb-4">
      <div className="flex flex-wrap gap-x-6">
        <div className="flex-[1_1_200px]">
          <Field label="Free for" htmlFor={`${idPrefix}-trial-count`}>
            <div className="flex gap-2.5">
              <div className="w-20 shrink-0">
                <Input
                  id={`${idPrefix}-trial-count`}
                  type="number"
                  min="1"
                  max={MAX_COUNT}
                  step="1"
                  inputMode="numeric"
                  value={count}
                  onChange={(e) => onChange({ trialCount: e.target.value })}
                  className="bg-surface font-mono tnum"
                  required
                />
              </div>
              <div className="flex-1 min-w-0">
                <Select
                  aria-label="Trial length unit"
                  value={unit}
                  onChange={(e) => onChange({ trialUnit: e.target.value as TrialLength['unit'] })}
                  className="bg-surface"
                >
                  {UNITS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {count === '1' ? option.value : option.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </Field>
        </div>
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
