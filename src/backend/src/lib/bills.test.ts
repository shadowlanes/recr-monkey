import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { billOn, billYear, chargeDatesBetween, chargeDatesInYear, monthlyEquivalent } from './bills.ts';
import type { AmountType } from './bills.ts';
import type { Frequency } from './money.ts';
import { formatDateOnly } from './upcoming.ts';

const days = (dates: Date[]) => dates.map(formatDateOnly);

const payment = (
  start_date: string,
  frequency: Frequency,
  amount = 100,
  amount_type: AmountType = 'variable',
) => ({ start_date, frequency, amount, amount_type });

describe('chargeDatesBetween', () => {
  it('includes both ends and is empty for an empty range', () => {
    assert.deepEqual(days(chargeDatesBetween(payment('2027-05-31', 'monthly'), new Date(2027, 1, 28), new Date(2027, 3, 29))), ['2027-02-28', '2027-03-31']);
    assert.deepEqual(days(chargeDatesBetween(payment('2027-05-31', 'monthly'), new Date(2027, 1, 2), new Date(2027, 1, 1))), []);
  });
});

describe('chargeDatesInYear', () => {
  it('lists a monthly payment once a month', () => {
    const dates = days(chargeDatesInYear(payment('2027-01-09', 'monthly'), 2027));
    assert.equal(dates.length, 12);
    assert.equal(dates[0], '2027-01-09');
    assert.equal(dates[11], '2027-12-09');
  });

  it('projects a payment that starts mid-year back to January, keeping month-end clamping', () => {
    const dates = days(chargeDatesInYear(payment('2027-05-31', 'monthly'), 2027));
    assert.equal(dates.length, 12);
    assert.deepEqual(dates.slice(0, 4), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('projects a payment that starts in a later year', () => {
    assert.equal(chargeDatesInYear(payment('2028-03-15', 'monthly'), 2027).length, 12);
  });

  it('counts weekly charges on the right weekday (52 or 53)', () => {
    // 2027 starts on a Friday, so it has 53 Fridays and 52 Thursdays.
    const thursdays = days(chargeDatesInYear(payment('2027-02-11', 'weekly'), 2027));
    assert.equal(thursdays.length, 52);
    assert.equal(thursdays[0], '2027-01-07');
    assert.equal(thursdays[51], '2027-12-30');
    assert.equal(chargeDatesInYear(payment('2027-01-01', 'weekly'), 2027).length, 53);
  });

  it('steps 4-weekly charges back from a later start', () => {
    const dates = days(chargeDatesInYear(payment('2027-03-05', '4weeks'), 2027));
    assert.equal(dates.length, 13);
    assert.equal(dates[0], '2027-01-08');
    assert.equal(dates[12], '2027-12-10');
  });

  it('projects quarterly charges back from a later start, keeping day 31', () => {
    assert.deepEqual(days(chargeDatesInYear(payment('2027-05-31', 'quarterly'), 2027)), [
      '2027-02-28', '2027-05-31', '2027-08-31', '2027-11-30',
    ]);
    assert.deepEqual(days(chargeDatesInYear(payment('2025-01-15', 'quarterly'), 2027)), [
      '2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15',
    ]);
    assert.deepEqual(days(chargeDatesInYear(payment('2028-03-31', 'quarterly'), 2027)), [
      '2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31',
    ]);
  });

  it('puts a yearly charge on its day, clamping Feb 29 in a common year', () => {
    assert.deepEqual(days(chargeDatesInYear(payment('2025-06-01', 'yearly'), 2027)), ['2027-06-01']);
    assert.deepEqual(days(chargeDatesInYear(payment('2028-02-29', 'yearly'), 2027)), ['2027-02-28']);
    assert.deepEqual(days(chargeDatesInYear(payment('2028-02-29', 'yearly'), 2028)), ['2028-02-29']);
  });
});

describe('billYear', () => {
  const gas = payment('2027-01-09', 'monthly', 100);

  it('counts posted bills as they are and the rest at this year’s average', () => {
    const year = billYear(
      gas,
      [
        { due_date: '2026-12-09', amount: 500 }, // last year: ignored
        { due_date: '2027-01-09', amount: 120 },
        { due_date: '2027-02-09', amount: 100 },
      ],
      2027,
    );
    assert.deepEqual(year, {
      year: 2027,
      expected: 12,
      posted: 2,
      actual: 220,
      average: 110,
      estimated: 1100,
      total: 1320,
    });
  });

  it('falls back to the latest bill when nothing is posted this year', () => {
    const year = billYear(gas, [{ due_date: '2026-12-09', amount: 90 }], 2027);
    assert.equal(year.posted, 0);
    assert.equal(year.actual, 0);
    assert.equal(year.average, 100);
    assert.equal(year.total, 1200);
  });

  it('never estimates below zero when more bills are posted than charges', () => {
    const water = payment('2027-03-01', 'yearly', 400);
    const year = billYear(
      water,
      [
        { due_date: '2027-03-01', amount: 400 },
        { due_date: '2027-09-01', amount: 250 },
      ],
      2027,
    );
    assert.equal(year.estimated, 0);
    assert.equal(year.total, 650);
  });

  it('treats fixed amounts as their monthly amount × 12, ignoring any bills', () => {
    const du = payment('2027-01-03', 'monthly', 300, 'fixed');
    assert.deepEqual(billYear(du, [{ due_date: '2027-01-03', amount: 999 }], 2027), {
      year: 2027,
      expected: 12,
      posted: 0,
      actual: 3600,
      average: 300,
      estimated: 0,
      total: 3600,
    });
    assert.equal(billYear(payment('2027-01-01', 'weekly', 50, 'fixed'), [], 2027).total, 2600);
  });
});

describe('monthlyEquivalent', () => {
  it("spreads a variable bill's year over twelve months", () => {
    const gas = payment('2027-01-09', 'monthly', 100);
    const bills = [
      { due_date: '2027-01-09', amount: 120 },
      { due_date: '2027-02-09', amount: 100 },
    ];
    assert.equal(monthlyEquivalent(gas, bills, 2027), 110);
  });

  it('normalizes anything fixed by its frequency', () => {
    assert.equal(monthlyEquivalent(payment('2027-01-01', 'yearly', 1200, 'fixed'), [], 2027), 100);
  });
});

describe('billOn', () => {
  it('finds the bill posted for a charge date', () => {
    const bills = [
      { due_date: '2027-01-09', amount: 120 },
      { due_date: '2027-02-09', amount: 100 },
    ];
    assert.equal(billOn(bills, new Date(2027, 1, 9))?.amount, 100);
    assert.equal(billOn(bills, new Date(2027, 2, 9)), undefined);
  });
});
