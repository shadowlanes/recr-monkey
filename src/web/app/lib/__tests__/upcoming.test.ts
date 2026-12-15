import { hasEnded, nextCharge, nextChargeDate, upcomingCharges, parseDateOnly, formatDateOnly } from '../upcoming';
import { Frequency } from '../money';

const payment = (start_date: string, frequency: Frequency) => ({ start_date, frequency });

describe('parseDateOnly', () => {
  it('parses as a local date without timezone shift', () => {
    const date = parseDateOnly('2026-11-13');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(10);
    expect(date.getDate()).toBe(13);
  });
});

describe('nextChargeDate', () => {
  const from = new Date(2026, 10, 13); // 13 Nov 2026

  it('returns a future start date as-is', () => {
    const next = nextChargeDate(payment('2026-12-01', 'monthly'), from);
    expect(next).toEqual(new Date(2026, 11, 1));
  });

  it('returns today when a charge lands today', () => {
    const next = nextChargeDate(payment('2026-10-13', 'monthly'), from);
    expect(next).toEqual(new Date(2026, 10, 13));
  });

  it('advances weekly payments by 7-day steps from the start date', () => {
    // Started Mon 2 Nov 2026; from Fri 13 Nov the next is Mon 16 Nov
    const next = nextChargeDate(payment('2026-11-02', 'weekly'), from);
    expect(next).toEqual(new Date(2026, 10, 16));
  });

  it('advances 4weeks payments by 28-day steps', () => {
    // Started 1 Nov 2026; next after 13 Nov is 29 Nov
    const next = nextChargeDate(payment('2026-11-01', '4weeks'), from);
    expect(next).toEqual(new Date(2026, 10, 29));
  });

  it('keeps the day-of-month for monthly payments', () => {
    const next = nextChargeDate(payment('2025-01-20', 'monthly'), from);
    expect(next).toEqual(new Date(2026, 10, 20));
  });

  it('clamps monthly day 31 to shorter months without drifting', () => {
    // Started 31 Jan; from 13 Feb 2026 the next charge is 28 Feb
    const next = nextChargeDate(payment('2026-01-31', 'monthly'), new Date(2026, 1, 13));
    expect(next).toEqual(new Date(2026, 1, 28));
    // ...and the month after, it returns to the 31st
    const after = nextChargeDate(payment('2026-01-31', 'monthly'), new Date(2026, 2, 1));
    expect(after).toEqual(new Date(2026, 2, 31));
  });

  it('advances quarterly payments by 3-month steps', () => {
    // Started 20 Jan 2025; quarters fall on 20 Jan/Apr/Jul/Oct
    expect(nextChargeDate(payment('2025-01-20', 'quarterly'), from)).toEqual(new Date(2027, 0, 20));
    expect(nextChargeDate(payment('2025-02-13', 'quarterly'), from)).toEqual(new Date(2026, 10, 13));
    expect(nextChargeDate(payment('2025-02-12', 'quarterly'), from)).toEqual(new Date(2027, 1, 12));
  });

  it('clamps quarterly day 31 without drifting', () => {
    const p = payment('2026-05-31', 'quarterly');
    expect(nextChargeDate(p, new Date(2026, 6, 1))).toEqual(new Date(2026, 7, 31));
    expect(nextChargeDate(p, new Date(2026, 9, 1))).toEqual(new Date(2026, 10, 30));
    expect(nextChargeDate(p, new Date(2026, 11, 1))).toEqual(new Date(2027, 1, 28));
    expect(nextChargeDate(p, new Date(2027, 2, 1))).toEqual(new Date(2027, 4, 31));
  });

  it('handles yearly payments across year boundaries', () => {
    const next = nextChargeDate(payment('2024-03-12', 'yearly'), from);
    expect(next).toEqual(new Date(2027, 2, 12));
  });

  it('handles yearly Feb 29 start dates in non-leap years', () => {
    const next = nextChargeDate(payment('2024-02-29', 'yearly'), new Date(2026, 0, 1));
    expect(next).toEqual(new Date(2026, 1, 28));
  });
});

describe('a payment with an end date', () => {
  const from = new Date(2026, 10, 13); // 13 Nov 2026
  const ending = (end_date: string | null) => ({ ...payment('2026-01-20', 'monthly'), end_date });

  it('is charged up to, but not on, its end date', () => {
    expect(nextCharge(ending('2026-11-21'), from)).toEqual(new Date(2026, 10, 20));
    expect(nextCharge(ending('2026-11-20'), from)).toEqual(null);
    expect(nextCharge(ending(null), from)).toEqual(new Date(2026, 10, 20));
  });

  it('has ended once that day comes', () => {
    expect(hasEnded(ending('2026-11-14'), from)).toEqual(false);
    expect(hasEnded(ending('2026-11-13'), from)).toEqual(true);
    expect(hasEnded(ending(null), from)).toEqual(false);
  });

  it('drops out of the upcoming charges from then on', () => {
    const dates = upcomingCharges([ending('2027-01-20')], 120, from).map(({ date }) => formatDateOnly(date));
    expect(dates).toEqual(['2026-11-20', '2026-12-20']);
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
    expect(charges.map(c => c.date.getDate())).toEqual([15, 20]);
  });

  it('includes a weekly payment multiple times in a 30-day window', () => {
    const charges = upcomingCharges([payment('2026-11-02', 'weekly')], 30, from);
    expect(charges.length).toBeGreaterThanOrEqual(4);
  });

  it('excludes payments whose next charge is beyond the window', () => {
    const charges = upcomingCharges([payment('2027-03-01', 'yearly')], 30, from);
    expect(charges).toHaveLength(0);
  });

  it('includes charges on the window boundary day', () => {
    const charges = upcomingCharges([payment('2026-12-13', 'monthly')], 30, from);
    expect(charges).toHaveLength(1);
  });
});

describe('formatDateOnly', () => {
  it('formats local calendar parts with zero padding', () => {
    expect(formatDateOnly(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('round-trips with parseDateOnly', () => {
    expect(formatDateOnly(parseDateOnly('2028-02-29'))).toBe('2028-02-29');
  });
});
