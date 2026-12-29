import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasEnded, nextCharge, nextChargeDate, upcomingCharges, parseDateOnly, formatDateOnly, trialEnd, trialLength, trialState, isFree } from './upcoming.ts';
import type { Frequency } from './money.ts';
const payment = (start_date: string, frequency: Frequency) => ({ start_date, frequency });

describe('parseDateOnly', () => {
  it('parses as a local date without timezone shift', () => {
    const date = parseDateOnly('2026-11-13');
    assert.equal(date.getFullYear(), 2026);
    assert.equal(date.getMonth(), 10);
    assert.equal(date.getDate(), 13);
  });
});

describe('nextChargeDate', () => {
  const from = new Date(2026, 10, 13); // 13 Nov 2026

  it('returns a future start date as-is', () => {
    const next = nextChargeDate(payment('2026-12-01', 'monthly'), from);
    assert.deepEqual(next, new Date(2026, 11, 1));
  });

  it('returns today when a charge lands today', () => {
    const next = nextChargeDate(payment('2026-10-13', 'monthly'), from);
    assert.deepEqual(next, new Date(2026, 10, 13));
  });

  it('advances weekly payments by 7-day steps from the start date', () => {
    // Started Mon 2 Nov 2026; from Fri 13 Nov the next is Mon 16 Nov
    const next = nextChargeDate(payment('2026-11-02', 'weekly'), from);
    assert.deepEqual(next, new Date(2026, 10, 16));
  });

  it('advances 4weeks payments by 28-day steps', () => {
    // Started 1 Nov 2026; next after 13 Nov is 29 Nov
    const next = nextChargeDate(payment('2026-11-01', '4weeks'), from);
    assert.deepEqual(next, new Date(2026, 10, 29));
  });

  it('keeps the day-of-month for monthly payments', () => {
    const next = nextChargeDate(payment('2025-01-20', 'monthly'), from);
    assert.deepEqual(next, new Date(2026, 10, 20));
  });

  it('clamps monthly day 31 to shorter months without drifting', () => {
    // Started 31 Jan; from 13 Feb 2026 the next charge is 28 Feb
    const next = nextChargeDate(payment('2026-01-31', 'monthly'), new Date(2026, 1, 13));
    assert.deepEqual(next, new Date(2026, 1, 28));
    // ...and the month after, it returns to the 31st
    const after = nextChargeDate(payment('2026-01-31', 'monthly'), new Date(2026, 2, 1));
    assert.deepEqual(after, new Date(2026, 2, 31));
  });

  it('advances quarterly payments by 3-month steps', () => {
    // Started 20 Jan 2025; quarters fall on 20 Jan/Apr/Jul/Oct
    assert.deepEqual(nextChargeDate(payment('2025-01-20', 'quarterly'), from), new Date(2027, 0, 20));
    assert.deepEqual(nextChargeDate(payment('2025-02-13', 'quarterly'), from), new Date(2026, 10, 13));
    assert.deepEqual(nextChargeDate(payment('2025-02-12', 'quarterly'), from), new Date(2027, 1, 12));
  });

  it('clamps quarterly day 31 without drifting', () => {
    const p = payment('2026-05-31', 'quarterly');
    assert.deepEqual(nextChargeDate(p, new Date(2026, 6, 1)), new Date(2026, 7, 31));
    assert.deepEqual(nextChargeDate(p, new Date(2026, 9, 1)), new Date(2026, 10, 30));
    assert.deepEqual(nextChargeDate(p, new Date(2026, 11, 1)), new Date(2027, 1, 28));
    assert.deepEqual(nextChargeDate(p, new Date(2027, 2, 1)), new Date(2027, 4, 31));
  });

  it('handles yearly payments across year boundaries', () => {
    const next = nextChargeDate(payment('2024-03-12', 'yearly'), from);
    assert.deepEqual(next, new Date(2027, 2, 12));
  });

  it('handles yearly Feb 29 start dates in non-leap years', () => {
    const next = nextChargeDate(payment('2024-02-29', 'yearly'), new Date(2026, 0, 1));
    assert.deepEqual(next, new Date(2026, 1, 28));
  });
});

describe('a payment with an end date', () => {
  const from = new Date(2026, 10, 13); // 13 Nov 2026
  const ending = (end_date: string | null) => ({ ...payment('2026-01-20', 'monthly'), end_date });

  it('is charged up to, but not on, its end date', () => {
    assert.deepEqual(nextCharge(ending('2026-11-21'), from), new Date(2026, 10, 20));
    assert.deepEqual(nextCharge(ending('2026-11-20'), from), null);
    assert.deepEqual(nextCharge(ending(null), from), new Date(2026, 10, 20));
  });

  it('has ended once that day comes', () => {
    assert.deepEqual(hasEnded(ending('2026-11-14'), from), false);
    assert.deepEqual(hasEnded(ending('2026-11-13'), from), true);
    assert.deepEqual(hasEnded(ending(null), from), false);
  });

  it('drops out of the upcoming charges from then on', () => {
    const dates = upcomingCharges([ending('2027-01-20')], 120, from).map(({ date }) => formatDateOnly(date));
    assert.deepEqual(dates, ['2026-11-20', '2026-12-20']);
  });
});

describe('upcomingCharges', () => {
  const from = new Date(2026, 10, 13);

  it('collects charges inside the window, sorted by date', () => {
    const charges = upcomingCharges(
      [payment('2026-11-20', 'monthly'), payment('2026-11-15', 'monthly')],
      30,
      from,
    );
    assert.deepEqual(charges.map(c => c.date.getDate()), [15, 20]);
  });

  it('includes a weekly payment multiple times in a 30-day window', () => {
    const charges = upcomingCharges([payment('2026-11-02', 'weekly')], 30, from);
    assert.deepEqual(charges.map((charge) => formatDateOnly(charge.date)), ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']);
  });

  it('excludes payments whose next charge is beyond the window', () => {
    const charges = upcomingCharges([payment('2027-03-01', 'yearly')], 30, from);
    assert.equal(charges.length, 0);
  });

  it('includes charges on the window boundary day', () => {
    const charges = upcomingCharges([payment('2026-12-13', 'monthly')], 30, from);
    assert.equal(charges.length, 1);
  });
});

describe('where the clocks change', () => {
  const zone = process.env.TZ;
  after(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  // A day of 23 hours once made the schedule repeat a date for ever.
  for (const place of ['America/New_York', 'Europe/London', 'Australia/Sydney']) {
    it(`keeps weekly charges a week apart in ${place}`, () => {
      process.env.TZ = place;
      const charges = upcomingCharges([payment('2026-12-28', 'weekly')], 365, new Date(2027, 0, 1));
      const dates = charges.map(({ date }) => formatDateOnly(date));
      assert.equal(dates.length, 52);
      assert.equal(new Set(dates).size, 52);
      assert.deepEqual([dates[0], dates[11], dates.at(-1)], ['2027-01-04', '2027-03-22', '2027-12-27']);
    });
  }
});

describe('formatDateOnly', () => {
  it('formats local calendar parts with zero padding', () => {
    assert.equal(formatDateOnly(new Date(2026, 0, 5)), '2026-01-05');
  });

  it('round-trips with parseDateOnly', () => {
    assert.equal(formatDateOnly(parseDateOnly('2028-02-29')), '2028-02-29');
  });
});

describe('free trials', () => {
  const end = (...args: Parameters<typeof trialEnd>) => formatDateOnly(trialEnd(...args));
  const trial = { trial_start: '2026-11-15', start_date: '2027-02-15', frequency: 'monthly' as const };

  it('ends its length after it began, clamped to the month', () => {
    assert.equal(end('2026-12-29', { count: 30, unit: 'day' }), '2027-01-28');
    assert.equal(end('2027-02-10', { count: 2, unit: 'week' }), '2027-02-24');
    assert.equal(end('2026-11-30', { count: 3, unit: 'month' }), '2027-02-28');
    assert.equal(end('2028-02-29', { count: 1, unit: 'year' }), '2029-02-28');
  });

  it('tells its length in the largest unit that fits its dates', () => {
    const length = (trial_start: string | null, start_date: string) =>
      trialLength({ trial_start, start_date, frequency: 'yearly' });
    assert.deepEqual(length('2026-12-29', '2027-01-28'), { count: 30, unit: 'day' });
    assert.deepEqual(length('2027-02-10', '2027-02-24'), { count: 2, unit: 'week' });
    assert.deepEqual(length('2026-11-30', '2027-02-28'), { count: 3, unit: 'month' });
    assert.deepEqual(length('2027-02-10', '2028-02-10'), { count: 1, unit: 'year' });
    assert.equal(length(null, '2027-02-10'), null);
    assert.equal(length('2027-02-10', '2027-02-10'), null);
  });

  it('is undecided until kept, cancelled, or its first charge date', () => {
    const before = new Date(2027, 1, 14, 23);
    const after = new Date(2027, 1, 15, 1);
    const kept = { ...trial, trial_kept: true };
    const cancelled = { ...trial, end_date: '2027-02-15' };
    assert.deepEqual([trial, kept, cancelled].map((row) => trialState(row, before)), ['undecided', 'kept', 'cancelled']);
    assert.deepEqual([trial, kept, cancelled].map((row) => trialState(row, after)), ['unanswered', null, null]);
    assert.deepEqual([trial, kept, cancelled].map((row) => isFree(row, before)), [true, false, true]);
    assert.equal(isFree(trial, after), false);
    assert.equal(trialState({ ...trial, trial_start: null }, before), null);
  });
});
