import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { BillRepository } from '../db/BillRepository.ts';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import { BillService } from './BillService.ts';
import type { RatesService } from './RatesService.ts';
import { ServiceError } from './ServiceError.ts';
import { SubscriptionService } from './SubscriptionService.ts';
import { MemoryBills, MemorySubscriptions } from './testing/MemoryRepositories.ts';

const USER = 'user-1';
const OTHER_USER = 'user-2';
// 1 USD = 80 INR = 4 AED, as in the e2e suite.
const RATES = { base: 'USD' as const, rates: { USD: 1, INR: 80, AED: 4 }, fetched_at: 'then' };

const netflix = {
  name: 'Netflix',
  amount: 649,
  currency: 'INR',
  frequency: 'monthly',
  start_date: '2027-01-15',
};

describe('SubscriptionService', () => {
  let rows: MemorySubscriptions;
  let bills: MemoryBills;
  let billService: BillService;
  let service: SubscriptionService;

  beforeEach(() => {
    rows = new MemorySubscriptions();
    bills = new MemoryBills();
    billService = new BillService(
      bills as unknown as BillRepository,
      rows as unknown as SubscriptionRepository,
    );
    const sources = { exists: async (userId: string, id: string) => userId === USER && id === 'src-1' };
    const preferences = { get: async (userId: string) => ({ user_id: userId, display_currency: 'INR' }) };
    const rates = { current: async () => RATES };
    service = new SubscriptionService(
      rows as unknown as SubscriptionRepository,
      sources as unknown as PaymentSourceRepository,
      preferences as unknown as PreferencesRepository,
      rates as unknown as RatesService,
      billService,
    );
  });

  const expectServiceError = (status: number, pattern: RegExp) => (error: unknown) =>
    error instanceof ServiceError && error.status === status && pattern.test(error.message);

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
    it('changes only the supplied fields', async () => {
      const { id } = await service.create(USER, { ...netflix, category: 'Entertainment' }, 'web');
      const updated = await service.update(USER, id, { amount: 799, name: undefined });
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
    });
  });

  describe('summary', () => {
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
      assert.equal(summary.rates_fetched_at, 'then');
    });
  });
  describe('bills', () => {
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

    it('defaults to a fixed subscription', async () => {
      const created = await service.create(USER, netflix, 'web');
      assert.equal(created.kind, 'subscription');
      assert.equal(created.amount_type, 'fixed');
    });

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
      const fixed = await service.create(USER, du, 'web');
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
      const { id } = await service.create(USER, du, 'web');
      await service.replace(USER, id, { ...du, amount_type: 'variable' });
      assert.deepEqual(bills.history(id), [['2027-01-03', 300]]);
    });

    describe('with the clock on Wed 10 Feb 2027', () => {
      beforeEach(() => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) });
      });

      it('upcoming uses the bill posted for a date, else the last bill, marked estimated', async (t) => {
        t.after(() => mock.timers.reset());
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
            ['2027-04-09', 'Gas', 90, 1800, false],
          ],
        );
        assert.equal(result.charges[1].kind, 'bill');
        assert.equal(result.charges[1].amount_type, 'variable');
      });

      it("summary counts this year's posted bills and the rest at their average", async (t) => {
        t.after(() => mock.timers.reset());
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
  });
});
