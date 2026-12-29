import { describe, it, afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import { BillService } from './BillService.ts';
import { RatesService } from './RatesService.ts';
import { SubscriptionService } from './SubscriptionService.ts';
import { expectServiceError, MemoryCharges, MemorySubscriptions } from './testing/MemoryRepositories.ts';

const USER = 'user-1';
const OTHER_USER = 'user-2';
// 1 USD = 80 INR = 4 AED, as in the e2e suite.
const RATES = { USD: 1, INR: 80, AED: 4 };

const netflix = {
  name: 'Netflix',
  amount: 649,
  currency: 'INR',
  frequency: 'monthly',
  start_date: '2027-01-15',
};

describe('SubscriptionService', () => {
  let rows: MemorySubscriptions;
  let bills: MemoryCharges;
  let billService: BillService;
  let service: SubscriptionService;

  beforeEach(() => {
    rows = new MemorySubscriptions();
    bills = new MemoryCharges();
    billService = new BillService(
      bills as unknown as ChargeRepository,
      rows as unknown as SubscriptionRepository,
    );
    const sources = { exists: async (userId: string, id: string) => userId === USER && id === 'src-1' };
    const preferences = { get: async (userId: string) => ({ user_id: userId, display_currency: 'INR' }) };
    const rates = new RatesService(pino({ enabled: false }), async () => Response.json({ result: 'success', rates: RATES }));
    service = new SubscriptionService(
      rows as unknown as SubscriptionRepository,
      sources as unknown as PaymentSourceRepository,
      preferences as unknown as PreferencesRepository,
      rates,
      billService,
    );
  });

  describe('free trials', () => {
    // Three months free from 15 November; today is Wed 10 Feb 2027.
    const audible = { ...netflix, name: 'Audible', amount: 199, trial_start: '2026-11-15', start_date: '2027-02-15', autopay: true };
    const at = (month: number, day: number) => mock.timers.setTime(new Date(2027, month - 1, day, 12).getTime());
    const dates = async (id: string) => (await billService.list(USER, { payment_id: id })).map((row) => row.due_date);

    beforeEach(() => mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) }));
    afterEach(() => mock.timers.reset());

    it('is in no total until kept, but listed', async () => {
      const { id } = await service.create(USER, audible, 'web');
      let summary = await service.summary(USER);
      assert.deepEqual(summary.trials, { count: 1, monthly_total_if_kept: 199 });
      assert.deepEqual([summary.monthly_total, summary.yearly_total, summary.subscription_count], [0, 0, 0]);
      let upcoming = await service.upcoming(USER);
      assert.deepEqual(upcoming.charges.map(({ date, trial }) => [date, trial]), [['2027-02-15', true]]);
      assert.equal(upcoming.total_in_display_currency, 0);

      await service.update(USER, id, { trial_kept: true });
      summary = await service.summary(USER);
      upcoming = await service.upcoming(USER);
      assert.deepEqual(summary.trials, { count: 0, monthly_total_if_kept: 0 });
      // 15 February to 15 December.
      assert.deepEqual([summary.monthly_total, summary.yearly_total, summary.subscription_count], [199, 11 * 199, 1]);
      assert.deepEqual([upcoming.total_in_display_currency, upcoming.charges[0].trial], [199, false]);
    });

    it('cancelled, it never charges, even when its length is corrected', async () => {
      const { id } = await service.create(USER, audible, 'web');
      // Part-way through: it stays free until the end.
      assert.equal((await service.update(USER, id, { end_date: '2027-02-10' })).end_date, '2027-02-15');
      assert.deepEqual((await service.summary(USER)).trials.count, 0);
      assert.deepEqual((await service.upcoming(USER)).charges, []);
      for (const start_date of ['2027-04-15', '2027-02-15']) {
        assert.equal((await service.update(USER, id, { start_date })).end_date, start_date);
      }
      at(5, 1);
      assert.deepEqual(await dates(id), []);
      assert.equal((await service.summary(USER)).yearly_total, 0);
      assert.equal((await service.update(USER, id, { end_date: null })).trial_kept, true);
    });

    it('unanswered, it charges from its first date; told later it was cancelled, those go', async () => {
      const { id } = await service.create(USER, audible, 'web');
      at(3, 20);
      assert.deepEqual(await dates(id), ['2027-03-15', '2027-02-15']);
      assert.equal((await service.summary(USER)).monthly_total, 199);
      await service.update(USER, id, { end_date: '2027-02-15' });
      assert.deepEqual(await dates(id), []);
    });

    it('can be shorter than a billing cycle', async () => {
      const yearly = { ...audible, frequency: 'yearly', trial_start: '2027-01-16' };
      const { id } = await service.create(USER, yearly, 'web'); // 30 days
      assert.equal((await service.summary(USER)).trials.count, 1);
      assert.deepEqual((await service.upcoming(USER)).charges.map((row) => [row.date, row.trial]), [['2027-02-15', true]]);
      at(3, 20);
      assert.deepEqual(await dates(id), ['2027-02-15']);
    });

    it('needs a first charge after it began, and is for subscriptions only', async () => {
      const refused = (input: object, pattern: RegExp) =>
        assert.rejects(service.create(USER, { ...audible, ...input }, 'web'), expectServiceError(400, pattern));
      await refused({ start_date: undefined }, /^start_date: is required with trial_start/);
      await refused({ trial_start: '2027-02-15' }, /^trial_start: must be before start_date/);
      const bill = await service.create(USER, { ...audible, kind: 'bill', trial_kept: true }, 'web');
      assert.deepEqual([bill.trial_start, bill.trial_kept], [null, false]);
    });

    it('once over, its schedule can be edited like any other', async () => {
      const { id } = await service.create(USER, { ...audible, trial_kept: true }, 'web');
      at(3, 20);
      const edited = await service.update(USER, id, { frequency: 'yearly', start_date: '2027-02-18' });
      assert.equal(edited.trial_start, '2026-11-15');
      assert.equal((await service.update(USER, id, { start_date: '2026-11-01' })).trial_start, null);
    });

    it('has nothing to mark paid while it is free', async () => {
      const { id } = await service.create(USER, { ...audible, autopay: false }, 'web');
      await assert.rejects(billService.pay(USER, { payment_id: id }), expectServiceError(400, /free trial/));
      await service.update(USER, id, { trial_kept: true });
      assert.equal((await billService.pay(USER, { payment_id: id })).bill.due_date, '2027-02-15');
    });

    it('a full replace keeps the trial when it is left out', async () => {
      const { id } = await service.create(USER, { ...audible, trial_kept: true }, 'web');
      const { trial_start: _start, ...rest } = audible;
      const saved = await service.replace(USER, id, { ...rest, amount: 249 });
      assert.deepEqual([saved.trial_start, saved.trial_kept, saved.amount], ['2026-11-15', true, 249]);
    });
  });

  describe('recorded charges of fixed payments', () => {
    const rent = { ...netflix, name: 'Rent', amount: 1000, start_date: '2027-03-31' };
    const list = async (id: string) =>
      (await billService.list(USER, { payment_id: id })).map((row) => [row.due_date, row.amount]);
    const at = (month: number, day: number) => mock.timers.setTime(new Date(2027, month - 1, day, 12).getTime());

    beforeEach(() => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 5, 10, 12) }); // 10 Jun 2027
    });
    afterEach(() => mock.timers.reset());

    it('records from the first charge date to yesterday, then each one as it passes', async () => {
      const { id } = await service.create(USER, rent, 'web');
      const charges = [['2027-05-31', 1000], ['2027-04-30', 1000], ['2027-03-31', 1000]];
      assert.deepEqual(await list(id), charges);
      at(6, 30); // due today: not a past charge yet
      assert.deepEqual(await list(id), charges);
      at(7, 1);
      assert.deepEqual(await list(id), [['2027-06-30', 1000], ...charges]);
    });

    it('starts at 1 January for a payment older than this year', async () => {
      const { id } = await service.create(USER, { ...rent, start_date: '2022-04-15' }, 'web');
      assert.deepEqual((await list(id)).map(([date]) => date), [
        '2027-05-15', '2027-04-15', '2027-03-15', '2027-02-15', '2027-01-15',
      ]);
    });

    it('defaults the first charge date to 1 January, or today for a variable bill', async () => {
      const { start_date: _unknown, ...undated } = rent;
      const created = await service.create(USER, undated, 'web');
      assert.equal(created.start_date, '2027-01-01');
      assert.equal((await list(created.id)).length, 6);
      const gas = await service.create(USER, { ...undated, kind: 'bill', amount_type: 'variable' }, 'web');
      assert.equal(gas.start_date, '2027-06-10');
    });

    it('records nothing before a first charge still to come', async () => {
      const { id } = await service.create(USER, { ...rent, frequency: 'weekly', start_date: '2027-06-30' }, 'web');
      at(6, 29);
      assert.deepEqual(await list(id), []);
      at(7, 1);
      assert.deepEqual(await list(id), [['2027-06-30', 1000]]);
    });

    it('backfills an existing payment from 1 January whatever its start date', async () => {
      const { id } = await service.create(USER, { ...rent, start_date: '2027-06-20' }, 'web');
      rows.chargesThrough.set(id, '2026-12-31'); // what the migration does
      assert.deepEqual((await list(id)).map(([date]) => date), [
        '2027-05-20', '2027-04-20', '2027-03-20', '2027-02-20', '2027-01-20',
      ]);
    });

    it('keeps the old price on charges made before a price change', async () => {
      const { id } = await service.create(USER, rent, 'web');
      at(7, 10); // the 30 June charge is not recorded yet
      await service.update(USER, id, { amount: 1200 });
      at(8, 1);
      assert.deepEqual((await list(id)).slice(0, 3), [
        ['2027-07-31', 1200], ['2027-06-30', 1000], ['2027-05-31', 1000],
      ]);
    });

    it('redoes the charges, at their old prices, when the first charge date is corrected', async () => {
      const { id } = await service.create(USER, rent, 'web');
      at(7, 10);
      await service.update(USER, id, { amount: 1200 });
      at(8, 10);
      await service.update(USER, id, { start_date: '2027-05-05' });
      assert.deepEqual(await list(id), [
        ['2027-08-05', 1200], ['2027-07-05', 1000], ['2027-06-05', 1000], ['2027-05-05', 1000],
      ]);
    });

    it('moving the first charge date later drops the charges before it, earlier years included', async () => {
      const { id } = await service.create(USER, rent, 'web');
      await bills.upsert(USER, id, '2026-12-31', 900);
      await service.update(USER, id, { start_date: '2027-04-30' });
      assert.deepEqual(await list(id), [['2027-05-30', 1000], ['2027-04-30', 1000]]);
    });

    it('moving it earlier adds this year\'s charges and keeps earlier years', async () => {
      const { id } = await service.create(USER, rent, 'web');
      await bills.upsert(USER, id, '2026-12-31', 900);
      await service.update(USER, id, { start_date: '2026-11-30' });
      assert.deepEqual((await list(id)).map(([date]) => date), [
        '2027-05-30', '2027-04-30', '2027-03-30', '2027-02-28', '2027-01-30', '2026-12-31',
      ]);
    });

    it('a new frequency only applies to charges still to come', async () => {
      const { id } = await service.create(USER, rent, 'web');
      const charges = await list(id);
      await service.update(USER, id, { frequency: 'quarterly' });
      assert.deepEqual(await list(id), charges);
      at(10, 1); // quarterly from 31 March: 30 June, 30 September
      assert.deepEqual(await list(id), [['2027-09-30', 1000], ['2027-06-30', 1000], ...charges]);
    });

    it("a variable bill's posted bills survive a new start date", async () => {
      const { id } = await service.create(USER, { ...rent, kind: 'bill', amount_type: 'variable' }, 'web');
      await service.update(USER, id, { start_date: '2027-05-05' });
      assert.deepEqual(await list(id), [['2027-03-31', 1000]]);
    });

    it("never records or lists another user's charges", async () => {
      const { id } = await service.create(USER, rent, 'web');
      at(7, 1);
      assert.deepEqual(await billService.list(OTHER_USER, {}), []);
      assert.equal(bills.history(id).length, 3); // 30 June waits for its owner
    });

    it('a removed charge stays removed and leaves the price alone', async () => {
      const { id } = await service.create(USER, rent, 'web');
      await service.update(USER, id, { amount: 1200 });
      const [latest] = await billService.list(USER, { payment_id: id });
      const subscription = await billService.delete(USER, latest.id);
      assert.equal(subscription?.amount, 1200);
      assert.deepEqual((await list(id)).map(([date]) => date), ['2027-04-30', '2027-03-31']);
    });

    describe('ending', () => {
      const monthly = { ...rent, start_date: '2027-01-05' }; // today: 10 Jun 2027
      const dates = async (id: string) => (await list(id)).map(([date]) => date);

      it('keeps past charges and records none from the end date on', async () => {
        const { id } = await service.create(USER, monthly, 'web');
        const ended = await service.update(USER, id, { end_date: '2027-07-05' });
        assert.equal(ended.end_date, '2027-07-05');
        at(9, 1);
        assert.deepEqual(await dates(id), ['2027-06-05', '2027-05-05', '2027-04-05', '2027-03-05', '2027-02-05', '2027-01-05']);
      });

      it('a past end date removes the charges recorded since; moving it later brings them back', async () => {
        const { id } = await service.create(USER, monthly, 'web');
        await service.update(USER, id, { end_date: '2027-03-01' });
        assert.deepEqual(await dates(id), ['2027-02-05', '2027-01-05']);
        await service.update(USER, id, { end_date: '2027-05-01' });
        assert.deepEqual(await dates(id), ['2027-04-05', '2027-03-05', '2027-02-05', '2027-01-05']);
      });

      it('does not touch charges older than its start date', async () => {
        const { id } = await service.create(USER, { ...rent, start_date: '2027-05-20' }, 'web');
        await bills.upsert(USER, id, '2027-01-20', 1000); // backfilled
        await service.update(USER, id, { end_date: '2027-06-01' });
        assert.deepEqual(await dates(id), ['2027-05-20', '2027-01-20']);
      });

      it('resuming does not charge for the time it was off', async () => {
        const { id } = await service.create(USER, { ...monthly, end_date: '2027-03-01' }, 'web');
        at(8, 10);
        await service.update(USER, id, { end_date: null });
        at(9, 10);
        assert.deepEqual(await dates(id), ['2027-09-05', '2027-02-05', '2027-01-05']);
      });

      it("never removes a variable bill's posted bills", async () => {
        const { id } = await service.create(USER, { ...monthly, kind: 'bill', amount_type: 'variable' }, 'web');
        await service.update(USER, id, { end_date: '2027-01-05' });
        assert.deepEqual(await dates(id), ['2027-01-05']);
      });

      it('a full replace without end_date keeps it; null clears it', async () => {
        const { id } = await service.create(USER, { ...monthly, end_date: '2027-12-05' }, 'web');
        assert.equal((await service.replace(USER, id, monthly)).end_date, '2027-12-05');
        assert.equal((await service.replace(USER, id, { ...monthly, end_date: null })).end_date, null);
      });

      it('cannot end before it starts', async () => {
        const { id } = await service.create(USER, monthly, 'web');
        await assert.rejects(service.update(USER, id, { end_date: '2027-01-04' }), expectServiceError(400, /^end_date:/));
        await assert.rejects(service.update(USER, id, { end_date: 'soon' }), expectServiceError(400, /^end_date:/));
      });

      it('counts in the monthly numbers until the end date, then only in the year', async () => {
        const { id } = await service.create(USER, monthly, 'web');
        await service.create(USER, { ...monthly, amount: 50 }, 'web');
        await service.update(USER, id, { end_date: '2027-07-05' });

        const before = await service.summary(USER);
        assert.equal(before.monthly_total, 1050);
        assert.equal(before.subscription_count, 2);
        assert.equal(before.yearly_total, 6 * 1000 + 12 * 50);
        assert.equal((await service.upcoming(USER, 60)).charges.filter((c) => c.subscription_id === id).length, 0);

        at(7, 5);
        const after = await service.summary(USER);
        assert.equal(after.monthly_total, 50);
        assert.equal(after.subscription_count, 1);
        assert.equal(after.ended_count, 1);
        assert.equal(after.yearly_total, 6 * 1000 + 12 * 50);
      });
    });

    it('a variable bill is never filled in, also after it becomes fixed', async () => {
      const { id } = await service.create(USER, { ...rent, kind: 'bill', amount_type: 'variable' }, 'web');
      assert.deepEqual(await list(id), [['2027-03-31', 1000]]);
      await service.update(USER, id, { amount_type: 'fixed' });
      assert.deepEqual(await list(id), [['2027-03-31', 1000]]);
      at(7, 1);
      assert.deepEqual(await list(id), [['2027-06-30', 1000], ['2027-03-31', 1000]]);
    });
  });

  describe('create', () => {
    it('validates, normalizes and records how it was created', async () => {
      const created = await service.create(USER, { ...netflix, currency: 'inr' }, 'mcp');
      assert.equal(created.currency, 'INR');
      assert.equal(created.created_via, 'mcp');
      assert.equal(created.payment_source_id, null);
    });

    it('rejects invalid input before touching the database', async () => {
      await assert.rejects(service.create(USER, { ...netflix, amount: -1 }, 'web'), expectServiceError(400, /^amount:/));
      assert.equal(rows.rows.length, 0);
    });

    it("rejects another user's payment source", async () => {
      await assert.rejects(
        service.create(OTHER_USER, { ...netflix, payment_source_id: 'src-1' }, 'web'),
        expectServiceError(400, /payment_source_id not found/),
      );
    });
  });

  describe('replace', () => {
    it('requires every field', async () => {
      const { id } = await service.create(USER, netflix, 'web');
      await assert.rejects(service.replace(USER, id, { amount: 10 }), expectServiceError(400, /^name:/));
    });

    it("is a 404 for someone else's subscription", async () => {
      const { id } = await service.create(USER, netflix, 'web');
      await assert.rejects(service.replace(OTHER_USER, id, netflix), expectServiceError(404, /not found/));
    });
  });

  describe('update', () => {
    it('refuses a currency without an exchange rate', async () => {
      await assert.rejects(service.create(USER, { ...netflix, currency: 'XYZ' }, 'web'), expectServiceError(400, /^currency:/));
      const { id } = await service.create(USER, netflix, 'web');
      await assert.rejects(service.update(USER, id, { currency: 'XYZ' }), expectServiceError(400, /^currency:/));
    });

    it('changes only the supplied fields', async () => {
      const { id } = await service.create(USER, { ...netflix, category: 'Entertainment' }, 'web');
      const updated = await service.update(USER, id, { amount: 799 });
      assert.equal(updated.amount, 799);
      assert.equal(updated.name, 'Netflix');
      assert.equal(updated.category, 'Entertainment');
    });

    it('clears a field explicitly set to null', async () => {
      const { id } = await service.create(USER, { ...netflix, category: 'Entertainment' }, 'web');
      assert.equal((await service.update(USER, id, { category: null })).category, null);
    });

    it('checks ownership of a newly attached source', async () => {
      const { id } = await service.create(USER, netflix, 'web');
      await assert.rejects(
        service.update(USER, id, { payment_source_id: 'src-unknown' }),
        expectServiceError(400, /payment_source_id/),
      );
      assert.equal((await service.update(USER, id, { payment_source_id: 'src-1' })).payment_source_id, 'src-1');
    });
  });

  describe('delete', () => {
    it("is a 404 for a missing or someone else's subscription", async () => {
      const { id } = await service.create(USER, netflix, 'web');
      await assert.rejects(service.delete(OTHER_USER, id), expectServiceError(404, /not found/));
      await service.delete(USER, id);
      await assert.rejects(service.delete(USER, id), expectServiceError(404, /not found/));
    });
  });

  describe('upcoming', () => {
    beforeEach(() => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) });
    });

    it('lists charges in the window with display-currency amounts', async (t) => {
      t.after(() => mock.timers.reset());
      await service.create(USER, { ...netflix, start_date: '2027-01-15' }, 'web');
      await service.create(
        USER,
        { name: 'ChatGPT', amount: 20, currency: 'USD', frequency: 'monthly', start_date: '2026-12-24' },
        'web',
      );
      const result = await service.upcoming(USER, 30);
      assert.equal(result.from, '2027-02-10');
      assert.equal(result.to, '2027-03-12');
      assert.equal(result.display_currency, 'INR');
      assert.deepEqual(
        result.charges.map((charge) => [charge.date, charge.name, charge.amount_in_display_currency]),
        [
          ['2027-02-15', 'Netflix', 649],
          ['2027-02-24', 'ChatGPT', 1600],
        ],
      );
      assert.equal(result.total_in_display_currency, 2249);
    });

    it('clamps the window to 1..365 days and defaults bad input to 30', async (t) => {
      t.after(() => mock.timers.reset());
      assert.equal((await service.upcoming(USER, 1000)).to, '2028-02-10');
      assert.equal((await service.upcoming(USER, 0.5)).to, '2027-03-12');
      assert.equal((await service.upcoming(USER, Number.NaN)).to, '2027-03-12');
      assert.equal((await service.upcoming(USER, -5)).to, '2027-02-11');
    });
  });

  describe('summary', () => {
    beforeEach(() => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) }); // 10 Feb 2027
    });
    afterEach(() => mock.timers.reset());

    it("the year is what was charged plus what is still due, not the monthly rate × 12", async () => {
      // ₹1,000 on the 5th since January, ₹1,200 from 1 March; a ₹500 one from October.
      const rent = await service.create(USER, { ...netflix, amount: 1000, start_date: '2027-01-05' }, 'web');
      await service.create(USER, { ...netflix, amount: 500, start_date: '2027-10-05' }, 'web');
      mock.timers.setTime(new Date(2027, 2, 1, 12).getTime());
      await service.update(USER, rent.id, { amount: 1200 });

      const summary = await service.summary(USER);
      assert.equal(summary.monthly_total, 1700);
      assert.equal(summary.yearly_charged, 2000);
      assert.equal(summary.yearly_to_come, 10 * 1200 + 3 * 500);
      assert.equal(summary.yearly_total, 15500);
    });

    it('records charges that passed since the last visit before totalling', async () => {
      const { id } = await service.create(USER, { ...netflix, start_date: '2027-01-05' }, 'web');
      mock.timers.setTime(new Date(2027, 3, 10, 12).getTime());
      const summary = await service.summary(USER);
      assert.equal(summary.yearly_charged, 4 * 649);
      assert.equal(summary.yearly_total, 12 * 649);
      assert.equal(bills.history(id).length, 4);
    });

    it('a removed charge no longer counts', async () => {
      const { id } = await service.create(USER, { ...netflix, start_date: '2027-01-05' }, 'web');
      const [latest] = await billService.list(USER, { payment_id: id });
      await billService.delete(USER, latest.id);
      assert.equal((await service.summary(USER)).yearly_total, 11 * 649);
    });

    it('totals monthly-normalized spend by category, largest first', async () => {
      await service.create(USER, { ...netflix, category: 'Entertainment' }, 'web');
      await service.create(
        USER,
        { name: 'Insurance', amount: 12000, currency: 'INR', frequency: 'yearly', start_date: '2027-01-01', category: 'Insurance' },
        'web',
      );
      await service.create(
        USER,
        { name: 'Gym', amount: 40, currency: 'AED', frequency: 'monthly', start_date: '2027-01-01' },
        'web',
      );
      const summary = await service.summary(USER);
      assert.equal(summary.subscription_count, 3);
      assert.equal(summary.monthly_total, 649 + 1000 + 800);
      assert.equal(summary.yearly_total, (649 + 1000 + 800) * 12);
      assert.deepEqual(summary.by_category, [
        { category: 'Insurance', monthly_total: 1000, count: 1 },
        { category: 'Other', monthly_total: 800, count: 1 },
        { category: 'Entertainment', monthly_total: 649, count: 1 },
      ]);
      assert.equal(summary.rates_fetched_at?.slice(0, 10), new Date().toISOString().slice(0, 10));
    });
  });

  describe('bills', () => {
    beforeEach(() => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) }); // Wed 10 Feb 2027
    });
    afterEach(() => mock.timers.reset());

    // Gas: a variable bill, AED, monthly on the 9th. du: a fixed AED bill.
    const gas = {
      name: 'Gas',
      amount: 120,
      currency: 'AED',
      frequency: 'monthly',
      start_date: '2027-01-09',
      category: 'Utilities',
      kind: 'bill',
      amount_type: 'variable',
    };
    const du = { ...gas, name: 'du', amount: 300, start_date: '2027-01-03', amount_type: 'fixed' };

    it('never lets a subscription vary', async () => {
      const created = await service.create(USER, { ...netflix, amount_type: 'variable' }, 'web');
      assert.equal(created.amount_type, 'fixed');
      const { id } = await service.create(USER, gas, 'web');
      assert.equal((await service.update(USER, id, { kind: 'subscription' })).amount_type, 'fixed');
    });

    it('rejects an unknown kind or amount type', async () => {
      await assert.rejects(service.create(USER, { ...gas, kind: 'tax' }, 'web'), expectServiceError(400, /^kind:/));
      await assert.rejects(
        service.create(USER, { ...gas, amount_type: 'sometimes' }, 'web'),
        expectServiceError(400, /^amount_type:/),
      );
    });

    it('records the first bill of a variable bill on its start date', async () => {
      const { id } = await service.create(USER, gas, 'web');
      assert.deepEqual(bills.history(id), [['2027-01-09', 120]]);
      const fixed = await service.create(USER, { ...du, start_date: '2027-02-20' }, 'web');
      assert.deepEqual(bills.history(fixed.id), []);
    });

    it("corrects the latest bill when a variable bill's amount is edited", async () => {
      const { id } = await service.create(USER, gas, 'web');
      await billService.post(USER, { payment_id: id, amount: 100, due_date: '2027-02-09' });
      await service.update(USER, id, { amount: 105 });
      assert.deepEqual(bills.history(id), [
        ['2027-02-09', 105],
        ['2027-01-09', 120],
      ]);
      // Other edits leave the bills alone.
      await service.update(USER, id, { name: 'Brothers Gas' });
      assert.equal(bills.rows.length, 2);
    });

    it('starts the history when a fixed bill becomes variable', async () => {
      const next = { ...du, start_date: '2027-02-20' };
      const { id } = await service.create(USER, next, 'web');
      await service.replace(USER, id, { ...next, amount_type: 'variable' });
      assert.deepEqual(bills.history(id), [['2027-02-20', 300]]);
    });

    it('a fixed bill that becomes variable keeps its charges as they were', async () => {
      const { id } = await service.create(USER, du, 'web');
      await service.update(USER, id, { amount: 350 });
      const updated = await service.update(USER, id, { amount_type: 'variable' });
      // Its amount is now its latest bill, not the new price.
      assert.equal(updated.amount, 300);
      assert.deepEqual(bills.history(id), [['2027-02-03', 300], ['2027-01-03', 300]]);
      const corrected = await service.update(USER, id, { amount: 310 });
      assert.equal(corrected.amount, 310);
      assert.deepEqual(bills.history(id), [['2027-02-03', 310], ['2027-01-03', 300]]);
    });

    it('upcoming estimates a variable bill from its last bill, and drops charges already posted', async () => {
      const { id } = await service.create(USER, gas, 'web');
      await billService.post(USER, { payment_id: id, amount: 100, due_date: '2027-02-09' });
      // Posted early for the April charge; March still uses the last bill.
      await billService.post(USER, { payment_id: id, amount: 90, due_date: '2027-04-09' });
      await service.create(USER, du, 'web');

      const result = await service.upcoming(USER, 60);
      assert.deepEqual(
        result.charges.map((c) => [c.date, c.name, c.amount, c.amount_in_display_currency, c.estimated]),
        [
          ['2027-03-03', 'du', 300, 6000, false],
          ['2027-03-09', 'Gas', 90, 1800, true],
          ['2027-04-03', 'du', 300, 6000, false],
        ],
      );
      assert.equal(result.charges[1].kind, 'bill');
      assert.equal(result.charges[1].amount_type, 'variable');
    });

    it("summary counts this year's posted bills and the rest at their average", async () => {
      const { id } = await service.create(USER, gas, 'web'); // Jan 9: AED 120
      await billService.post(USER, { payment_id: id, amount: 100, due_date: '2027-02-09' });
      await billService.post(USER, { payment_id: id, amount: 500, due_date: '2026-12-09' }); // last year
      await service.create(USER, du, 'web');
      await service.create(USER, netflix, 'web');

      // Gas: AED 220 posted, 10 more at the AED 110 average = AED 1,320 a
      // year, AED 110 a month = ₹2,200. du: AED 300 = ₹6,000 a month.
      const summary = await service.summary(USER);
      assert.equal(summary.year, 2027);
      assert.equal(summary.subscription_count, 3);
      assert.equal(summary.bill_count, 2);
      assert.equal(summary.monthly_total, 649 + 2200 + 6000);
      // Charged: du on 3 Jan and 3 Feb, both Gas bills, Netflix on 15 Jan.
      assert.equal(summary.yearly_charged, 12000 + 4400 + 649);
      assert.equal(summary.yearly_to_come, 60000 + 22000 + 11 * 649);
      assert.equal(summary.yearly_total, (649 + 2200 + 6000) * 12);
      assert.deepEqual(summary.yearly_breakdown, {
        subscriptions: 649 * 12,
        bills: 72000 + 220 * 20,
        bills_estimated: 1100 * 20,
      });
      assert.deepEqual(summary.by_category, [
        { category: 'Utilities', monthly_total: 8200, count: 2 },
        { category: 'Other', monthly_total: 649, count: 1 },
      ]);
    });
  });

  describe('autopay and transfers', () => {
    const card = { ...netflix, name: 'Visa card', amount: 3000, kind: 'transfer', amount_type: 'variable', start_date: '2027-01-20', category: 'Finance' };
    const rent = { ...netflix, name: 'Rent', amount: 1000, kind: 'bill', start_date: '2027-01-05' };

    beforeEach(() => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) }); // 10 Feb 2027
    });
    afterEach(() => mock.timers.reset());

    it('leaves every kind for the user to pay, unless told', async () => {
      assert.equal((await service.create(USER, netflix, 'web')).autopay, false);
      assert.equal((await service.create(USER, rent, 'web')).autopay, false);
      assert.equal((await service.create(USER, card, 'web')).autopay, false);
      assert.equal((await service.create(USER, { ...rent, autopay: true }, 'web')).autopay, true);
      assert.equal((await service.create(USER, netflix, 'web')).pay_since, '2027-02-10');
    });

    it('a transfer varies like a bill and has no category', async () => {
      const created = await service.create(USER, card, 'web');
      assert.deepEqual([created.category, created.amount_type], [null, 'variable']);
      assert.deepEqual(bills.history(created.id), [['2027-01-20', 3000]]);
    });

    it('leaves transfers out of every spend number, but not out of what is due', async () => {
      await service.create(USER, { ...netflix, autopay: true }, 'web');
      const before = await service.summary(USER);
      await service.create(USER, card, 'web');
      const after = await service.summary(USER);
      assert.deepEqual(after, { ...before, transfers: { count: 1, monthly_total: 3000 } });

      const due = await service.upcoming(USER, 30);
      assert.deepEqual(due.charges.map((c) => [c.name, c.date, c.kind, c.autopay]), [
        ['Netflix', '2027-02-15', 'subscription', true],
        ['Visa card', '2027-02-20', 'transfer', false],
      ]);
      assert.deepEqual(
        [due.to_pay_in_display_currency, due.autopay_in_display_currency, due.total_in_display_currency],
        [3000, 649, 3649],
      );
    });

    it('lists a charge the user has not paid first, as late, until it is paid', async () => {
      const { id } = await service.create(USER, rent, 'web');
      mock.timers.setTime(new Date(2027, 2, 8, 12).getTime()); // 8 March: the 5th passed
      const late = async () => (await service.upcoming(USER, 10)).charges.map((c) => [c.date, c.late]);
      assert.deepEqual(await late(), [['2027-03-05', true]]);
      await billService.pay(USER, { payment_id: id });
      assert.deepEqual(await late(), []);
    });

    it('keeps a late charge listed however old it is', async () => {
      await service.create(USER, rent, 'web');
      mock.timers.setTime(new Date(2027, 2, 8, 12).getTime());
      await billService.recordCharges(USER);
      mock.timers.setTime(new Date(2029, 5, 6, 12).getTime());
      const { charges } = await service.upcoming(USER, 1);
      assert.deepEqual([charges[0].date, charges[0].late, charges.length], ['2027-03-05', true, 28]);
    });

    it('asks only from the day a payment goes off autopay, and settles it when it goes back on', async () => {
      const { id } = await service.create(USER, { ...rent, autopay: true }, 'web');
      mock.timers.setTime(new Date(2027, 2, 8, 12).getTime());
      const off = await service.update(USER, id, { autopay: false });
      assert.equal(off.pay_since, '2027-03-08');
      assert.deepEqual(await bills.unpaid(USER, id), []);

      mock.timers.setTime(new Date(2027, 3, 8, 12).getTime());
      await billService.recordCharges(USER);
      assert.deepEqual(await bills.unpaid(USER, id), ['2027-04-05']);
      // Any other edit leaves both alone.
      assert.equal((await service.update(USER, id, { name: 'Flat' })).pay_since, '2027-03-08');
      assert.deepEqual(await bills.unpaid(USER, id), ['2027-04-05']);

      await service.update(USER, id, { autopay: true });
      assert.deepEqual(await bills.unpaid(USER, id), []);
    });

    it('a PUT without autopay keeps it', async () => {
      const { id } = await service.create(USER, { ...rent, autopay: true }, 'web');
      assert.equal((await service.replace(USER, id, rent)).autopay, true);
    });

    it('correcting the first charge date keeps what was paid', async () => {
      const { id } = await service.create(USER, rent, 'web');
      mock.timers.setTime(new Date(2027, 3, 8, 12).getTime()); // 5 March and 5 April unpaid
      await billService.pay(USER, { payment_id: id });
      await service.update(USER, id, { start_date: '2027-01-06' });
      assert.deepEqual(await bills.unpaid(USER, id), ['2027-04-06']);
    });
  });
});
