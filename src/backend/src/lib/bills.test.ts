import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chargeDatesBetween, chargeDatesInYear, dueCharges, monthlyEquivalent, nextDue, nextUnposted, paymentYear, settledCharge } from './bills.ts';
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

describe('paymentYear', () => {
  const today = new Date(2027, 1, 10, 15); // 10 Feb 2027
  const gas = payment('2027-01-09', 'monthly', 100);
  const rent = payment('2022-04-03', 'monthly', 1000, 'fixed');
  const charge = (due_date: string, amount: number) => ({ due_date, amount });

  it('adds the recorded charges of a fixed payment to the ones still due', () => {
    const charges = [charge('2026-12-03', 700), charge('2027-01-03', 900), charge('2027-02-03', 1000)];
    assert.deepEqual(paymentYear(rent, charges, today), { year: 2027, charged: 2, pending: 10, price: 1000, soFar: 1900, toCome: 10000, estimated: 0, total: 11900 });
  });

  it('leaves out past charges that are not recorded (removed by the user)', () => {
    assert.deepEqual(paymentYear(rent, [charge('2027-02-03', 1000)], today).total, 11000);
  });

  it('counts a payment only from its first charge', () => {
    const late = payment('2027-10-15', 'monthly', 500, 'fixed');
    assert.deepEqual(paymentYear(late, [], today), { year: 2027, charged: 0, pending: 3, price: 500, soFar: 0, toCome: 1500, estimated: 0, total: 1500 });
  });

  it('keeps what was charged and drops what was due once it ends', () => {
    const charges = [charge('2027-01-03', 1000), charge('2027-02-03', 1000)];
    assert.deepEqual(paymentYear({ ...rent, end_date: '2027-04-03' }, charges, today).total, 3000);
    assert.deepEqual(paymentYear({ ...rent, end_date: '2027-02-10' }, charges, today).total, 2000);
    // A variable bill is not estimated past its end, but its monthly rate is unchanged.
    const ending = { ...gas, end_date: '2027-04-09' };
    const bills = [charge('2027-01-09', 120), charge('2027-02-09', 100)];
    assert.deepEqual(paymentYear(ending, bills, today).estimated, 110);
    assert.deepEqual(monthlyEquivalent(ending, bills, 2027), 110);
  });

  it('counts a charge due today as still to come, also once recorded', () => {
    const daily = payment('2027-02-10', 'yearly', 1200, 'fixed');
    assert.deepEqual(paymentYear(daily, [], today).toCome, 1200);
    assert.deepEqual(paymentYear(daily, [charge('2027-02-10', 1200)], today), { year: 2027, charged: 1, pending: 0, price: 1200, soFar: 0, toCome: 1200, estimated: 0, total: 1200 });
  });

  it('counts real charge dates, not 12 months: a yearly one already paid is done', () => {
    const domain = payment('2025-01-20', 'yearly', 1200, 'fixed');
    assert.deepEqual(paymentYear(domain, [charge('2027-01-20', 1000)], today).total, 1000);
  });

  it("assumes this year's average for a variable bill's other charges", () => {
    const bills = [charge('2026-12-09', 500), charge('2027-01-09', 120), charge('2027-02-09', 100)];
    assert.deepEqual(paymentYear(gas, bills, today), { year: 2027, charged: 2, pending: 10, price: 110, soFar: 220, toCome: 1100, estimated: 1100, total: 1320 });
  });

  it('a bill posted ahead is still to come, but not an estimate', () => {
    const bills = [charge('2027-01-09', 100), charge('2027-02-09', 100), charge('2027-03-09', 100)];
    const year = paymentYear(gas, bills, today);
    assert.deepEqual([year.soFar, year.toCome, year.estimated], [200, 1000, 900]);
  });

  it('estimates a variable bill at its latest bill when none is posted this year', () => {
    const year = paymentYear(gas, [charge('2026-12-09', 90)], today);
    assert.deepEqual([year.charged, year.price, year.total], [0, 100, 1200]);
  });

  it("matches bills to charges by count, so a due date off the schedule isn't counted twice", () => {
    const year = paymentYear(gas, [charge('2027-01-11', 100), charge('2027-02-12', 100)], today);
    assert.deepEqual(year.pending, 10);
  });

  it('never estimates below zero when more bills are posted than charges', () => {
    const water = payment('2027-03-01', 'yearly', 400);
    const year = paymentYear(water, [charge('2027-03-01', 400), charge('2027-09-01', 250)], today);
    assert.deepEqual([year.estimated, year.total], [0, 650]);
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

  it('counts a bill that came in before New Year in the year of its charge', () => {
    const insurance = payment('2026-01-05', 'yearly', 1200);
    const bills = [
      { due_date: '2026-01-05', amount: 1200 },
      { due_date: '2026-12-28', amount: 1200 },
    ];
    assert.equal(monthlyEquivalent(insurance, bills, 2026), 100);
    assert.equal(monthlyEquivalent(insurance, bills, 2027), 100);
  });

  it('normalizes anything fixed by its frequency', () => {
    assert.equal(monthlyEquivalent(payment('2027-01-01', 'yearly', 1200, 'fixed'), [], 2027), 100);
  });
});

describe('bills dated off the schedule', () => {
  const ista = payment('2026-12-25', 'monthly', 361);
  const bill = (due_date: string, amount = 361) => ({ due_date, amount });
  const today = new Date(2026, 11, 19);
  const settles = (due_date: string, on = ista) => formatDateOnly(settledCharge(on, bill(due_date)));
  const due = (bills: { due_date: string; amount: number }[], days = 40) =>
    dueCharges([ista], () => bills, days, today).map((c) => [formatDateOnly(c.date), c.amount, c.estimated]);

  it('settles the charge it was early for, or up to a week late for', () => {
    assert.deepEqual(settles('2026-12-10'), '2026-12-25');
    assert.deepEqual(settles('2026-12-25'), '2026-12-25');
    assert.deepEqual(settles('2027-01-01'), '2026-12-25');
    assert.deepEqual(settles('2027-01-02'), '2027-01-25');
    assert.deepEqual(settles('2026-12-29', payment('2026-01-01', 'monthly')), '2027-01-01');
  });

  it('leaves the first charge open for bills of earlier months', () => {
    assert.deepEqual(settles('2026-11-25'), '2026-11-25');
    assert.deepEqual(due([bill('2026-11-25')], 10), [['2026-12-25', 361, true]]);
  });

  it('drops a charge whose bill was posted early', () => {
    assert.deepEqual(due([bill('2026-12-10')]), [['2027-01-25', 361, true]]);
    assert.deepEqual(formatDateOnly(nextUnposted(ista, [bill('2026-12-10')], today)!), '2027-01-25');
    assert.deepEqual(formatDateOnly(nextDue(ista, [bill('2026-12-10')], today)!.date), '2027-01-25');
  });

  it('drops a charge whose bill is posted ahead, on its date or off it', () => {
    assert.deepEqual(due([bill('2026-12-25', 400)], 10), []);
    assert.deepEqual(due([bill('2026-12-22', 400)], 10), []);
  });

  it('skips every year paid in advance', () => {
    const vpn = payment('2027-01-12', 'yearly', 60);
    const paid = [bill('2028-01-12', 60), bill('2027-01-12', 60)];
    assert.deepEqual(dueCharges([vpn], () => paid, 365, today), []);
    assert.deepEqual(nextDue(vpn, paid, today), { date: new Date(2029, 0, 12), amount: 60, estimated: true, late: false });
  });

  it('does not estimate the year for a charge already settled', () => {
    const year = paymentYear(ista, [bill('2026-12-10')], today);
    assert.deepEqual([year.soFar, year.toCome, year.total], [361, 0, 361]);
    const january = paymentYear(payment('2026-01-01', 'monthly'), [bill('2026-12-29')], new Date(2027, 0, 5));
    assert.deepEqual([january.charged, january.pending], [0, 11]);
  });
});

describe('payments made by hand', () => {
  const today = new Date(2026, 11, 19);
  const since = { autopay: false, pay_since: '2026-12-01' };
  const rent = { ...payment('2026-01-17', 'monthly', 5500, 'fixed'), ...since };
  const dewa = { ...payment('2026-01-17', 'monthly', 412), ...since };
  const row = (due_date: string, amount: number, paid: boolean) => ({ due_date, amount, paid });
  type Row = ReturnType<typeof row>;
  const list = (on: typeof rent, rows: Row[], days = 30) =>
    dueCharges([on], () => rows, days, today).map((c) => [formatDateOnly(c.date), c.amount, c.estimated, c.late]);

  it('keeps a charge that is not marked paid, however old, as late', () => {
    const rows = [row('2026-12-17', 5500, false), row('2026-10-17', 5000, false), row('2026-11-17', 5500, true)];
    assert.deepEqual(list(rent, rows), [
      ['2026-10-17', 5000, false, true],
      ['2026-12-17', 5500, false, true],
      ['2027-01-17', 5500, false, false],
    ]);
    assert.deepEqual(formatDateOnly(nextDue(rent, rows, today)!.date), '2026-10-17');
  });

  it('asks nothing about a past date of a fixed payment that is not on record: it was removed', () => {
    assert.deepEqual(list(rent, []), [['2027-01-17', 5500, false, false]]);
  });

  it('drops a charge paid early', () => {
    const rows = [row('2027-01-17', 5500, true)];
    assert.deepEqual(list(rent, rows), []);
    assert.deepEqual(formatDateOnly(nextDue(rent, rows, today)!.date), '2027-02-17');
  });

  it('estimates a variable bill whose date passed without a bill, from pay_since on', () => {
    assert.deepEqual(list(dewa, []), [['2026-12-17', 412, true, true], ['2027-01-17', 412, true, false]]);
    assert.deepEqual(list({ ...dewa, pay_since: '2026-12-18' }, []), [['2027-01-17', 412, true, false]]);
    assert.deepEqual(list({ ...dewa, pay_since: '2026-10-18' }, []).length, 3);
  });

  it('keeps a posted bill on its own date and amount until it is paid', () => {
    // Dated 5 January, it is the 17 January bill, posted early.
    assert.deepEqual(list(dewa, [row('2026-12-17', 430, true), row('2027-01-05', 390, false)]), [['2027-01-05', 390, false, false]]);
    assert.deepEqual(list(dewa, [row('2026-12-17', 430, true), row('2027-01-05', 390, true)]), []);
  });

  it('leaves unpaid charges past the window out', () => {
    assert.deepEqual(list(dewa, [row('2026-12-17', 430, true), row('2027-01-17', 390, false)], 10), []);
  });

  it('is never late on autopay, whatever is on record', () => {
    const auto = { ...rent, autopay: true };
    assert.deepEqual(list(auto, [row('2026-12-17', 5500, false)]), [['2027-01-17', 5500, false, false]]);
    assert.deepEqual(list({ ...dewa, autopay: true }, []), [['2027-01-17', 412, true, false]]);
  });

  it('still owes what was due before it ended', () => {
    const ended = { ...rent, end_date: '2026-12-18' };
    assert.deepEqual(list(ended, [row('2026-12-17', 5500, false)]), [['2026-12-17', 5500, false, true]]);
    assert.deepEqual(nextDue(ended, [row('2026-12-17', 5500, true)], today), null);
  });
});
