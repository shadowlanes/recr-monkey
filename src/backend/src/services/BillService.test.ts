import { afterEach, describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { SubscriptionFields } from '../domain/types.ts';
import { BillService } from './BillService.ts';
import { expectServiceError, MemoryCharges, MemorySubscriptions } from './testing/MemoryRepositories.ts';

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
  autopay: true,
  pay_since: '2027-01-01',
  trial_start: null,
  trial_kept: false,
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

  describe('payments made by hand', () => {
    const rent: SubscriptionFields = {
      ...gas, name: 'Rent', amount: 5500, start_date: '2027-01-05', amount_type: 'fixed', autopay: false, pay_since: '2027-02-01',
    };
    const unpaid = (id: string) => bills.unpaid(USER, id);
    let rentId: string;

    beforeEach(async () => {
      mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) }); // 10 Feb 2027
      rentId = (await subscriptions.create(USER, rent, 'web')).id;
    });
    afterEach(() => mock.timers.reset());

    it('records passed charges as unpaid from pay_since on, and as paid on autopay', async () => {
      const auto = await subscriptions.create(USER, { ...rent, autopay: true }, 'web');
      await service.recordCharges(USER);
      assert.deepEqual(bills.history(rentId), [['2027-02-05', 5500], ['2027-01-05', 5500]]);
      assert.deepEqual(await unpaid(rentId), ['2027-02-05']);
      assert.deepEqual(await unpaid(auto.id), []);
    });

    it('marks the oldest unpaid charge paid, then the next one early, at its price', async () => {
      const late = await service.pay(USER, { payment_id: rentId });
      assert.deepEqual([late.bill.due_date, late.bill.paid], ['2027-02-05', true]);
      const early = await service.pay(USER, { payment_id: rentId, amount: 5400 });
      assert.deepEqual([early.bill.due_date, early.bill.amount], ['2027-03-05', 5400]);
      // What was paid once does not change the price.
      assert.equal(early.subscription.amount, 5500);
      assert.deepEqual(await unpaid(rentId), []);
    });

    it('only takes a date the payment is charged on', async () => {
      for (const due_date of ['2027-03-06', '2026-12-05']) {
        await assert.rejects(
          service.pay(USER, { payment_id: rentId, due_date }),
          expectServiceError(400, /^due_date: is not a charge date/),
        );
      }
      assert.equal((await service.pay(USER, { payment_id: rentId, due_date: '2027-04-05' })).bill.due_date, '2027-04-05');
    });

    it('refuses autopay, a payment with nothing left, and someone else', async () => {
      await assert.rejects(service.pay(USER, { payment_id: gasId }), expectServiceError(400, /autopay/));
      await assert.rejects(service.pay(OTHER_USER, { payment_id: rentId }), expectServiceError(404, /not found/));
      const ended = await subscriptions.create(USER, { ...rent, start_date: '2027-01-20', end_date: '2027-02-01' }, 'web');
      await assert.rejects(service.pay(USER, { payment_id: ended.id }), expectServiceError(400, /nothing is left/));
    });

    it('a variable bill needs an amount until it is posted, and can be posted unpaid', async () => {
      const dewa = await subscriptions.create(USER, { ...gas, name: 'DEWA', autopay: false, pay_since: '2027-02-01' }, 'web');
      await service.recordAmount(USER, dewa);
      assert.deepEqual(await unpaid(dewa.id), []); // due 9 January: long paid
      await assert.rejects(service.pay(USER, { payment_id: dewa.id }), expectServiceError(400, /^amount: is required/));

      // The default is the bill that passed on 9 February, not the next one.
      const posted = await service.post(USER, { payment_id: dewa.id, amount: 412, paid: false });
      assert.deepEqual([posted.bill.due_date, posted.bill.paid, posted.subscription.amount], ['2027-02-09', false, 412]);
      const paid = await service.pay(USER, { payment_id: dewa.id });
      assert.deepEqual([paid.bill.due_date, paid.bill.amount, paid.bill.paid], ['2027-02-09', 412, true]);

      // Paying one that was never posted posts it.
      const next = await service.pay(USER, { payment_id: dewa.id, amount: 390 });
      assert.deepEqual([next.bill.due_date, next.subscription.amount], ['2027-03-09', 390]);
    });

    it('correcting the latest amount keeps the bill unpaid', async () => {
      const dewa = await subscriptions.create(USER, { ...gas, start_date: '2027-02-20', autopay: false, pay_since: '2027-02-10' }, 'web');
      await service.recordAmount(USER, dewa);
      assert.deepEqual(await unpaid(dewa.id), ['2027-02-20']);
      await service.recordAmount(USER, { ...dewa, amount: 99 });
      assert.deepEqual(await unpaid(dewa.id), ['2027-02-20']);
    });

    it('undoes a payment: a past charge is unpaid again, one to come follows the price again', async () => {
      const late = await service.pay(USER, { payment_id: rentId });
      const undone = await service.setPaid(USER, late.bill.id, { paid: false });
      assert.equal(undone.bill?.paid, false);
      assert.deepEqual(await unpaid(rentId), ['2027-02-05']);

      const early = await service.pay(USER, { payment_id: rentId, due_date: '2027-03-05' });
      assert.equal((await service.setPaid(USER, early.bill.id, { paid: false })).bill, null);
      assert.equal(bills.history(rentId).length, 2);

      await assert.rejects(service.setPaid(OTHER_USER, late.bill.id, { paid: true }), expectServiceError(404, /not found/));
      await assert.rejects(service.setPaid(USER, late.bill.id, {}), expectServiceError(400, /^paid:/));
    });

    it('a bill on autopay is always paid', async () => {
      const { bill } = await service.post(USER, { payment_id: gasId, amount: 90, paid: false });
      assert.equal(bill.paid, true);
      await assert.rejects(service.setPaid(USER, bill.id, { paid: false }), expectServiceError(400, /autopay/));
      assert.deepEqual(await unpaid(gasId), []);
    });

    it('a bill paid at a guess can still be settled once its amount is fixed', async () => {
      const dewa = await subscriptions.create(USER, { ...gas, name: 'DEWA', autopay: false }, 'web');
      const guess = await service.pay(USER, { payment_id: dewa.id, amount: 100 }, { amountConfirmed: false });
      dewa.amount_type = 'fixed';
      const { bill } = await service.setAmount(USER, guess.bill.id, { amount: 104 });
      assert.deepEqual([bill.amount, bill.amount_confirmed], [104, true]);
      await assert.rejects(service.setAmount(USER, bill.id, { amount: 1 }), expectServiceError(400, /only a posted bill/));
    });

    describe('when an edit moves its dates', () => {
      const paidOn = () =>
        bills.rows
          .filter((row) => row.payment_id === rentId)
          .sort((a, b) => a.due_date.localeCompare(b.due_date))
          .map((row) => [row.due_date, row.amount, row.paid]);
      const edit = async (fields: Partial<SubscriptionFields>) => {
        await service.recordCharges(USER);
        const before = { ...(await subscriptions.find(USER, rentId))! };
        const after = (await subscriptions.update(USER, rentId, { ...rent, ...before, ...fields }))!;
        return service.applyEdit(USER, before, after);
      };

      it('keeps what each charge cost and whether it was paid, a day earlier or later', async () => {
        await service.recordCharges(USER);
        for (const start_date of ['2027-01-04', '2027-01-06']) {
          await edit({ start_date, amount: 6000 });
          const day = start_date.slice(-2);
          assert.deepEqual(paidOn(), [
            [`2027-01-${day}`, 5500, true],
            [`2027-02-${day}`, 5500, false],
          ]);
        }
      });

      it('never lets one payment settle two charges', async () => {
        // The 20 January charge moves to the 1st: nothing says February is paid.
        await edit({ start_date: '2027-01-20' });
        await service.pay(USER, { payment_id: rentId, due_date: '2027-01-20' });
        await edit({ start_date: '2027-01-01', pay_since: '2027-01-01' });
        assert.deepEqual(paidOn().map(([date, , paid]) => [date, paid]), [
          ['2027-01-01', false],
          ['2027-02-01', true],
        ]);
      });

      it('keeps a charge paid ahead, on its new date', async () => {
        await service.pay(USER, { payment_id: rentId, due_date: '2027-03-05', amount: 5400 });
        await edit({ start_date: '2027-01-08' });
        assert.deepEqual(paidOn(), [
          ['2027-01-08', 5500, true],
          ['2027-02-08', 5500, false],
          ['2027-03-08', 5400, true],
        ]);
      });

      it('brings charges back as they were when a wrong end date is corrected', async () => {
        await service.pay(USER, { payment_id: rentId, due_date: '2027-02-05' });
        await edit({ end_date: '2027-02-01' });
        assert.deepEqual(paidOn(), [['2027-01-05', 5500, true]]);
        await edit({ end_date: '2027-03-01', amount: 6000 });
        assert.deepEqual(paidOn(), [
          ['2027-01-05', 5500, true],
          ['2027-02-05', 5500, true],
        ]);
      });

      it('leaves the time off uncharged when it is resumed', async () => {
        await edit({ end_date: '2027-02-01' });
        await edit({ end_date: null });
        await edit({ end_date: '2027-06-01' });
        assert.deepEqual(paidOn(), [['2027-01-05', 5500, true]]);
      });

      it('charges nothing before the new start when both dates change at once', async () => {
        await edit({ end_date: '2027-01-02' });
        await edit({ start_date: '2027-02-05', end_date: '2027-03-01' });
        assert.deepEqual(paidOn().map(([date]) => date), ['2027-02-05']);
      });
    });
  });
});
