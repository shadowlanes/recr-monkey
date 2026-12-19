import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { SubscriptionFields } from '../domain/types.ts';
import { BillService } from './BillService.ts';
import { ServiceError } from './ServiceError.ts';
import { MemoryCharges, MemorySubscriptions } from './testing/MemoryRepositories.ts';

const USER = 'user-1';
const OTHER_USER = 'user-2';

const gas: SubscriptionFields = {
  name: 'Gas',
  amount: 120,
  currency: 'AED',
  frequency: 'monthly',
  start_date: '2027-01-09',
  end_date: null,
  payment_source_id: null,
  category: 'Utilities',
  kind: 'bill',
  amount_type: 'variable',
};

describe('BillService', () => {
  let subscriptions: MemorySubscriptions;
  let bills: MemoryCharges;
  let service: BillService;
  let gasId: string;

  beforeEach(async () => {
    subscriptions = new MemorySubscriptions();
    bills = new MemoryCharges();
    service = new BillService(
      bills as unknown as ChargeRepository,
      subscriptions as unknown as SubscriptionRepository,
    );
    const created = await subscriptions.create(USER, gas, 'web');
    await service.recordAmount(USER, created);
    gasId = created.id;
  });

  const expectServiceError = (status: number, pattern: RegExp) => (error: unknown) =>
    error instanceof ServiceError && error.status === status && pattern.test(error.message);

  describe('post', () => {
    it('records the bill and makes the newest one the amount', async () => {
      const { bill, subscription } = await service.post(USER, {
        payment_id: gasId,
        amount: '98.5',
        due_date: '2027-02-09',
      });
      assert.equal(bill.amount, 98.5);
      assert.equal(bill.due_date, '2027-02-09');
      assert.equal(subscription.amount, 98.5);
      assert.deepEqual(bills.history(gasId), [
        ['2027-02-09', 98.5],
        ['2027-01-09', 120],
      ]);
    });

    it('keeps the amount when an older bill is posted late', async () => {
      await service.post(USER, { payment_id: gasId, amount: 100, due_date: '2027-02-09' });
      const { subscription } = await service.post(USER, {
        payment_id: gasId,
        amount: 140,
        due_date: '2026-12-09',
      });
      assert.equal(subscription.amount, 100);
    });

    it('replaces a bill already posted for the same due date', async () => {
      await service.post(USER, { payment_id: gasId, amount: 100, due_date: '2027-02-09' });
      const { subscription } = await service.post(USER, {
        payment_id: gasId,
        amount: 104,
        due_date: '2027-02-09',
      });
      assert.equal(subscription.amount, 104);
      assert.equal(bills.rows.length, 2);
    });

    it('defaults the due date to the next charge without a bill', async (t) => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) });
      t.after(() => mock.timers.reset());
      const { bill } = await service.post(USER, { payment_id: gasId, amount: 100 });
      assert.equal(bill.due_date, '2027-03-09');
      // That charge now has its bill, so the next one is for April.
      const { bill: second } = await service.post(USER, { payment_id: gasId, amount: 100 });
      assert.equal(second.due_date, '2027-04-09');
    });

    it('only takes bills whose amount varies', async () => {
      const du = await subscriptions.create(USER, { ...gas, name: 'du', amount_type: 'fixed' }, 'web');
      await assert.rejects(
        service.post(USER, { payment_id: du.id, amount: 300 }),
        expectServiceError(400, /only bills whose amount varies/),
      );
      const netflix = await subscriptions.create(
        USER,
        { ...gas, name: 'Netflix', kind: 'subscription', amount_type: 'fixed' },
        'web',
      );
      await assert.rejects(
        service.post(USER, { payment_id: netflix.id, amount: 649 }),
        expectServiceError(400, /only bills/),
      );
    });

    it("is a 404 for someone else's bill", async () => {
      await assert.rejects(
        service.post(OTHER_USER, { payment_id: gasId, amount: 100 }),
        expectServiceError(404, /not found/),
      );
      assert.equal(bills.rows.length, 1);
    });

    it('validates the input', async () => {
      await assert.rejects(
        service.post(USER, { payment_id: gasId, amount: 0 }),
        expectServiceError(400, /^amount:/),
      );
      await assert.rejects(
        service.post(USER, { payment_id: gasId, amount: 10, due_date: '2027-02-30' }),
        expectServiceError(400, /^due_date: is not a real date/),
      );
      await assert.rejects(service.post(USER, { amount: 10 }), expectServiceError(400, /^payment_id:/));
    });
  });

  describe('delete', () => {
    it('falls back to the latest remaining bill', async () => {
      const { bill } = await service.post(USER, { payment_id: gasId, amount: 100, due_date: '2027-02-09' });
      const subscription = await service.delete(USER, bill.id);
      assert.equal(subscription?.amount, 120);
      assert.deepEqual(bills.history(gasId), [['2027-01-09', 120]]);
    });

    it("is a 404 for a missing or someone else's bill", async () => {
      const [first] = bills.rows;
      await assert.rejects(service.delete(OTHER_USER, first.id), expectServiceError(404, /Bill not found/));
      await assert.rejects(service.delete(USER, 'bill-unknown'), expectServiceError(404, /Bill not found/));
    });
  });

  describe('list', () => {
    beforeEach(async () => {
      await service.post(USER, { payment_id: gasId, amount: 140, due_date: '2026-12-09' });
      await service.post(USER, { payment_id: gasId, amount: 100, due_date: '2027-02-09' });
      const water = await subscriptions.create(USER, { ...gas, name: 'Water', start_date: '2027-01-20' }, 'web');
      await service.recordAmount(USER, water);
    });

    it('lists every bill, newest first, filtered by payment and year', async () => {
      assert.deepEqual(
        (await service.list(USER, {})).map((bill) => bill.due_date),
        ['2027-02-09', '2027-01-20', '2027-01-09', '2026-12-09'],
      );
      assert.equal((await service.list(USER, { payment_id: gasId })).length, 3);
      assert.deepEqual(
        (await service.list(USER, { payment_id: gasId, year: '2027' })).map((bill) => bill.amount),
        [100, 120],
      );
      assert.deepEqual(await service.list(OTHER_USER, {}), []);
    });

    it('rejects a nonsense year', async () => {
      await assert.rejects(service.list(USER, { year: '27' }), expectServiceError(400, /^year:/));
    });
  });
});
