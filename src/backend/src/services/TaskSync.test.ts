import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { GoogleTasksRepository } from '../db/GoogleTasksRepository.ts';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import { BillService } from './BillService.ts';
import type { RatesService } from './RatesService.ts';
import { SubscriptionService } from './SubscriptionService.ts';
import { TaskSync } from './TaskSync.ts';
import { FakeTasks } from './testing/FakeTasks.ts';
import { MemoryCharges, MemoryGoogleTasks, MemorySubscriptions } from './testing/MemoryRepositories.ts';

const USER = 'user-1';

// Today is Wed 10 Feb 2027; the 30 days run to 12 March.
describe('TaskSync', () => {
  let charges: MemoryCharges;
  let repository: MemoryGoogleTasks;
  let google: FakeTasks;
  let bills: BillService;
  let subscriptions: SubscriptionService;
  let syncer: TaskSync;

  const sync = async () => syncer.run((await repository.find(USER))!, google);
  const at = (month: number, day: number) => mock.timers.setTime(new Date(2027, month - 1, day, 12).getTime());
  const states = () => repository.rows.map((row) => [row.charge_date, row.state]);

  const add = (fields: object) =>
    subscriptions.create(USER, { currency: 'AED', frequency: 'monthly', kind: 'bill', category: 'Utilities', ...fields }, 'web');
  const addRent = () => add({ name: 'Rent', amount: 5500, start_date: '2027-01-20' });
  // Its first bill, of 17 January, counts as paid.
  const addDewa = () => add({ name: 'DEWA', amount: 412, start_date: '2027-01-17', amount_type: 'variable' });

  beforeEach(async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) });
    const payments = new MemorySubscriptions() as unknown as SubscriptionRepository;
    charges = new MemoryCharges();
    repository = new MemoryGoogleTasks();
    google = new FakeTasks();
    bills = new BillService(charges as unknown as ChargeRepository, payments);
    subscriptions = new SubscriptionService(
      payments,
      { exists: async () => true } as unknown as PaymentSourceRepository,
      {} as PreferencesRepository,
      { assertKnown: async () => {} } as unknown as RatesService,
      bills,
    );
    syncer = new TaskSync(
      repository as unknown as GoogleTasksRepository,
      payments,
      charges as unknown as ChargeRepository,
      bills,
      'https://recr.test',
      pino({ enabled: false }),
    );
    await repository.connect(USER, 'account', 'me@example.com', 'sealed');
  });
  afterEach(() => mock.timers.reset());

  describe('what becomes a task', () => {
    it('lists them soonest first, later additions too', async () => {
      const titles = () => google.shown.map(([title]) => title);
      await addRent();
      await addDewa();
      await sync();
      assert.deepEqual(titles(), ['Pay DEWA, due 17 Feb', 'Pay Rent, due 20 Feb']);

      await add({ name: 'Gym', amount: 90, frequency: 'yearly', start_date: '2027-02-18' });
      await add({ name: 'Visa', amount: 3000, frequency: 'yearly', start_date: '2027-02-11' });
      await sync();
      assert.deepEqual(titles(), [
        'Pay Visa, due 11 Feb',
        'Pay DEWA, due 17 Feb',
        'Pay Gym, due 18 Feb',
        'Pay Rent, due 20 Feb',
      ]);
    });

    it('only what the user pays, due in 30 days, dated two days ahead', async () => {
      const rent = await addRent();
      await addDewa();
      await add({ name: 'Spotify', amount: 10, kind: 'subscription', autopay: true, start_date: '2027-02-15' });
      await add({ name: 'Tax', amount: 900, frequency: 'yearly', start_date: '2027-03-13' });
      await add({ name: 'Visa', amount: 3000, kind: 'transfer', start_date: '2027-02-11' });
      assert.equal(await sync(), false);

      assert.deepEqual(google.shown.sort(), [
        ['Pay DEWA, due 17 Feb', '2027-02-15', false],
        ['Pay Rent, due 20 Feb', '2027-02-18', false],
        // Two days ahead of tomorrow has passed.
        ['Pay Visa, due 11 Feb', '2027-02-10', false],
        ['Pay Visa, due 11 Mar', '2027-03-09', false],
      ]);
      assert.equal(
        google.task('Pay Rent').notes,
        `Amount: AED 5,500\nTick this task once it is paid.\n\nOpen in recr: https://recr.test/dashboard/payment?id=${rent.id}&charge=2027-02-20`,
      );
      assert.match(google.task('Pay DEWA').notes!, /^Amount \(AED\): 412\nLast bill\. Change it if/);
    });

    it('one task per charge, each created once', async () => {
      await add({ name: 'Cleaner', amount: 50, frequency: 'weekly', start_date: '2027-02-11' });
      await sync();
      assert.equal(google.shown.length, 5);
      await sync();
      assert.equal(google.writes.length, 5);
      // A week later the next one comes into the window; the first is late but keeps its task.
      at(2, 17);
      await sync();
      assert.deepEqual(google.shown.map(([, date]) => date), [
        '2027-02-10', '2027-02-16', '2027-02-23', '2027-03-02', '2027-03-09', '2027-03-16',
      ]);
    });

    it('dates a charge already late today', async () => {
      await addRent();
      at(2, 25);
      await sync();
      assert.deepEqual(google.shown, [['Pay Rent, due 20 Feb', '2027-02-25', false], ['Pay Rent, due 20 Mar', '2027-03-18', false]]);
    });
  });

  describe('free trials', () => {
    const addTrial = (fields: object = {}) =>
      add({ name: 'Audible', amount: 199, kind: 'subscription', autopay: true, trial_start: '2026-11-15', start_date: '2027-02-15', ...fields });

    it('asks two days before the end, on autopay too, once', async () => {
      const { id } = await addTrial({ frequency: 'weekly', trial_start: '2027-02-08' });
      await sync();
      await sync();
      assert.deepEqual(google.shown, [['Keep or cancel Audible? Trial ends 15 Feb', '2027-02-13', false]]);
      assert.equal(
        google.task('Keep').notes,
        `First charge: AED 199 on 15 Feb, then every week.\nDon't want it? Cancel it with Audible by 14 Feb.\n\nThen tell recr: https://recr.test/dashboard/payment?id=${id}&trial=2027-02-15`,
      );
    });

    it('ticking only puts the reminder away', async () => {
      await addTrial({ autopay: false });
      await sync();
      google.task('Keep').status = 'completed';
      assert.equal(await sync(), false);
      await sync();
      assert.equal(google.task('Keep').status, 'completed');
      assert.equal(google.shown.length, 1);
      assert.equal(charges.rows.length, 0);
    });

    it('is ticked by the decision in recr, and back when that is undone', async () => {
      const { id } = await addTrial();
      await sync();
      for (const [decision, undo] of [[{ trial_kept: true }, { trial_kept: false }], [{ end_date: '2027-02-15' }, { end_date: null }]]) {
        await subscriptions.update(USER, id, decision);
        await sync();
        assert.equal(google.task('Keep').status, 'completed');
        await subscriptions.update(USER, id, undo);
        await sync();
        assert.equal(google.task('Keep').status, 'needsAction');
      }
    });

    it('kept and paid by hand, its first charge gets a task of its own', async () => {
      const { id } = await addTrial({ autopay: false });
      await sync();
      await subscriptions.update(USER, id, { trial_kept: true });
      await sync();
      assert.deepEqual(google.shown.map(([title, , ticked]) => [title, ticked]).sort(), [
        ['Keep or cancel Audible? Trial ends 15 Feb', true],
        ['Pay Audible, due 15 Feb', false],
      ]);
      google.task('Pay').status = 'completed';
      assert.equal(await sync(), true);
      assert.deepEqual(charges.history(id), [['2027-02-15', 199]]);
    });

    it('moves with the trial, and goes once it is over', async () => {
      const { id } = await addTrial({ start_date: '2027-02-15' });
      await sync();
      await subscriptions.update(USER, id, { trial_start: '2026-12-01', start_date: '2027-03-01' });
      await sync();
      assert.deepEqual(google.shown, [['Keep or cancel Audible? Trial ends 1 Mar', '2027-02-27', false]]);
      at(3, 1);
      await sync();
      assert.deepEqual(google.shown, []);
    });
  });

  describe('from Google to recr', () => {
    it('a tick pays the charge at its price, and it stays ticked', async () => {
      const rent = await addRent();
      await sync();
      google.task('Pay Rent').status = 'completed';
      assert.equal(await sync(), true);
      assert.deepEqual(charges.history(rent.id)[0], ['2027-02-20', 5500]);
      assert.equal(charges.rows.at(-1)?.amount_confirmed, true);
      assert.deepEqual(google.shown, [['Pay Rent, due 20 Feb', '2027-02-18', true]]);
      assert.equal(await sync(), false);
    });

    it("a tick without the bill uses the last one's amount, not confirmed", async () => {
      const dewa = await addDewa();
      await sync();
      google.task('Pay DEWA').status = 'completed';
      await sync();
      const { due_date, amount, paid, amount_confirmed } = charges.rows.at(-1)!;
      assert.deepEqual([due_date, amount, paid, amount_confirmed], ['2027-02-17', 412, true, false]);

      // The user corrects it.
      const fixed = await bills.setAmount(USER, charges.rows.at(-1)!.id, { amount: 430 });
      assert.deepEqual([fixed.bill.amount_confirmed, fixed.bill.paid, fixed.subscription.amount], [true, true, 430]);
      assert.equal(charges.history(dewa.id).length, 2);
    });

    it('unticking takes it back: a guessed bill is gone, a charge to come too', async () => {
      const dewa = await addDewa();
      const rent = await addRent();
      await sync();
      for (const name of ['DEWA', 'Rent']) google.task(`Pay ${name}`).status = 'completed';
      await sync();
      for (const name of ['DEWA', 'Rent']) google.task(`Pay ${name}`).status = 'needsAction';
      assert.equal(await sync(), true);
      assert.deepEqual(charges.history(dewa.id), [['2027-01-17', 412]]);
      assert.deepEqual(charges.history(rent.id), [['2027-01-20', 5500]]);
      assert.equal(google.shown.filter(([, , ticked]) => ticked).length, 0);
      assert.deepEqual(states(), [['2027-02-17', 'open'], ['2027-02-20', 'open']]);
    });

    it('deleting a task leaves the charge due and is not undone', async () => {
      const rent = await addRent();
      await sync();
      google.task('Pay Rent').deleted = true;
      assert.equal(await sync(), false);
      await sync();
      assert.deepEqual(google.shown, []);
      assert.deepEqual(states(), [['2027-02-20', 'dismissed']]);
      // Once paid, the deleted task is forgotten.
      await bills.pay(USER, { payment_id: rent.id });
      await sync();
      assert.deepEqual(states(), []);
    });

    it('a changed title or date moves nothing in recr, and is left alone', async () => {
      await addRent();
      await sync();
      Object.assign(google.task('Pay Rent'), { title: 'Pay the landlord', date: '2027-02-12' });
      assert.equal(await sync(), false);
      assert.deepEqual(google.shown, [['Pay the landlord', '2027-02-12', false]]);
    });

    it('starts over when the whole list is deleted', async () => {
      await addRent();
      await sync();
      google.lists.clear();
      await sync();
      assert.deepEqual(google.shown, [['Pay Rent, due 20 Feb', '2027-02-18', false]]);
    });
  });

  describe('amounts typed in a task', () => {
    const type = (amount: string, change: object = {}) => {
      const task = google.task('Pay DEWA');
      Object.assign(task, { notes: task.notes!.replace(/^Amount.*$/m, `Amount (AED): ${amount}`), ...change });
    };
    const last = () => {
      const { due_date, amount, paid, amount_confirmed } = charges.rows.at(-1)!;
      return [due_date, amount, paid, amount_confirmed];
    };
    let dewa: { id: string };
    beforeEach(async () => {
      dewa = await addDewa();
      await sync();
    });

    it('changed, then ticked: posts the bill, paid', async () => {
      type('1,250.50', { status: 'completed' });
      assert.equal(await sync(), true);
      assert.deepEqual(last(), ['2027-02-17', 1250.5, true, true]);
      assert.equal(await sync(), false);
    });

    it('changed but not ticked: saves the bill, still to pay', async () => {
      type('430');
      assert.equal(await sync(), true);
      assert.deepEqual(last(), ['2027-02-17', 430, false, true]);
      assert.deepEqual(google.shown[0], ['Pay DEWA, due 17 Feb', '2027-02-15', false]);
      assert.match(google.task('Pay DEWA').notes!, /^Amount \(AED\): 430\nTick this task/);
      assert.equal(await sync(), false);

      // Corrected, then ticked.
      type('435');
      await sync();
      google.task('Pay DEWA').status = 'completed';
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 435, true, true]);
      assert.equal(charges.history(dewa.id).length, 2);
    });

    it('the same amount typed out again counts as the real one', async () => {
      type('AED 412.00', { status: 'completed' });
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 412, true, true]);
    });

    it("unreadable: waits for the tick, then uses the last bill's, not confirmed", async () => {
      type('430,50');
      assert.equal(await sync(), false);
      assert.equal(charges.rows.length, 1);
      assert.match(google.task('Pay DEWA').notes!, /430,50/);
      google.task('Pay DEWA').status = 'completed';
      assert.equal(await sync(), true);
      assert.deepEqual(last(), ['2027-02-17', 412, true, false]);
    });

    it('typed over all of the notes: posted, and the rest comes back', async () => {
      google.task('Pay DEWA').notes = '430';
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 430, false, true]);
      assert.match(google.task('Pay DEWA').notes!, /^Amount \(AED\): 430\n[^]*Open in recr/);
    });

    it('a removed line is no amount', async () => {
      Object.assign(google.task('Pay DEWA'), { notes: undefined, status: 'completed' });
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 412, true, false]);
    });

    it('a posted bill written another way is left alone', async () => {
      await bills.post(USER, { payment_id: dewa.id, amount: 450.5, due_date: '2027-02-17', paid: false });
      await sync();
      type('AED 450.5');
      assert.equal(await sync(), false);
      assert.equal(await sync(), false);
    });

    it('a bill that came in on both sides: recr keeps its own', async () => {
      await bills.post(USER, { payment_id: dewa.id, amount: 500, due_date: '2027-02-17', paid: false });
      type('430', { status: 'completed' });
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 500, true, true]);
    });

    it('also when its own is the same as the last bill', async () => {
      await bills.post(USER, { payment_id: dewa.id, amount: 412, due_date: '2027-02-17', paid: false });
      type('430');
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 412, false, true]);
    });

    it('unreadable on a bill already posted: it keeps its amount, also once unticked', async () => {
      await bills.post(USER, { payment_id: dewa.id, amount: 450, due_date: '2027-02-17', paid: false });
      await sync();
      Object.assign(google.task('Pay DEWA'), { notes: '', status: 'completed' });
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 450, true, true]);
      google.task('Pay DEWA').status = 'needsAction';
      await sync();
      assert.deepEqual(last(), ['2027-02-17', 450, false, true]);
    });

    it('what a sync that stopped half way wrote is not taken for the user', async () => {
      // January's bill is corrected, so February's guess changes; saving that fails.
      await bills.setAmount(USER, charges.rows[0].id, { amount: 430 });
      const save = repository.saveTask;
      repository.saveTask = async () => {
        throw new Error('the database went away');
      };
      await assert.rejects(sync(), /went away/);
      repository.saveTask = save;
      assert.match(google.task('Pay DEWA').notes!, /^Amount \(AED\): 430\nLast bill/);
      assert.equal(await sync(), false);
      assert.equal(charges.rows.length, 1);
    });

    it('a bill removed in recr after the tick takes the typed amount with it', async () => {
      type('430', { status: 'completed' });
      await sync();
      await bills.delete(USER, charges.rows.at(-1)!.id);
      await sync();
      assert.match(google.task('Pay DEWA').notes!, /^Amount \(AED\): 412\n/);
      assert.equal(await sync(), false);
      assert.equal(charges.rows.length, 1);
    });

    it("a fixed payment's amount can't be changed there", async () => {
      const rent = await addRent();
      await sync();
      Object.assign(google.task('Pay Rent'), { notes: 'Amount: AED 10', status: 'completed' });
      await sync();
      assert.deepEqual(charges.history(rent.id)[0], ['2027-02-20', 5500]);
    });
  });

  describe('from recr to Google', () => {
    it('paying ticks the task, and undoing unticks it', async () => {
      const rent = await addRent();
      await sync();
      const { bill } = await bills.pay(USER, { payment_id: rent.id });
      await sync();
      assert.deepEqual(google.shown, [['Pay Rent, due 20 Feb', '2027-02-18', true]]);
      await bills.setPaid(USER, bill.id, { paid: false });
      await sync();
      assert.deepEqual(google.shown, [['Pay Rent, due 20 Feb', '2027-02-18', false]]);
    });

    it('a bill saved as not paid gives the task its amount, and its own date', async () => {
      const dewa = await addDewa();
      await sync();
      await bills.post(USER, { payment_id: dewa.id, amount: 450.5, due_date: '2027-02-14', paid: false });
      await sync();
      assert.deepEqual(google.shown, [['Pay DEWA, due 14 Feb', '2027-02-12', false]]);
      assert.match(google.task('Pay DEWA').notes!, /^Amount \(AED\): 450.50\nTick this task/);
      // Ticked now, the amount is known.
      google.task('Pay DEWA').status = 'completed';
      await sync();
      assert.deepEqual(
        charges.rows.filter((row) => row.due_date === '2027-02-14').map((row) => [row.amount, row.paid, row.amount_confirmed]),
        [[450.5, true, true]],
      );
    });

    it('follows a new name, price and date', async () => {
      const rent = await addRent();
      await sync();
      await subscriptions.update(USER, rent.id, { name: 'Flat', amount: 6000 });
      await sync();
      assert.deepEqual(google.shown, [['Pay Flat, due 20 Feb', '2027-02-18', false]]);
      assert.match(google.task('Pay Flat').notes!, /AED 6,000/);
      await subscriptions.update(USER, rent.id, { start_date: '2027-01-25' });
      await sync();
      assert.deepEqual(google.shown, [['Pay Flat, due 25 Feb', '2027-02-23', false]]);
    });

    for (const [what, change] of [
      ['autopay', (id: string) => subscriptions.update(USER, id, { autopay: true })],
      ['ended', (id: string) => subscriptions.update(USER, id, { end_date: '2027-02-15' })],
      ['deleted', (id: string) => subscriptions.delete(USER, id)],
    ] as const) {
      it(`removes the open task of a payment now ${what}`, async () => {
        const rent = await addRent();
        await sync();
        await change(rent.id);
        assert.equal(await sync(), false);
        assert.deepEqual(google.shown, []);
        assert.deepEqual(states(), []);
      });
    }

    it('a payment back off autopay gets its task back', async () => {
      const rent = await add({ name: 'Rent', amount: 5500, start_date: '2027-01-20', autopay: true });
      await sync();
      assert.deepEqual(google.shown, []);
      await subscriptions.update(USER, rent.id, { autopay: false });
      await sync();
      assert.equal(google.shown.length, 1);
    });
  });

  describe('both sides', () => {
    it('paid in recr with one amount and ticked in Google: recr keeps its own', async () => {
      const dewa = await addDewa();
      await sync();
      await bills.pay(USER, { payment_id: dewa.id, amount: 500 });
      google.task('Pay DEWA').status = 'completed';
      assert.equal(await sync(), false);
      assert.deepEqual(charges.history(dewa.id)[0], ['2027-02-17', 500]);
      assert.equal(charges.rows.at(-1)?.amount_confirmed, true);
    });

    it('a tick on a payment that went on autopay changes nothing', async () => {
      const rent = await addRent();
      await sync();
      await subscriptions.update(USER, rent.id, { autopay: true });
      google.task('Pay Rent').status = 'completed';
      assert.equal(await sync(), false);
      assert.equal(charges.history(rent.id).length, 1);
    });

    it('a task created but not saved is picked up, not created twice', async () => {
      await addRent();
      await sync();
      repository.rows = [];
      await sync();
      assert.equal(google.shown.length, 1);
      assert.equal(repository.rows.length, 1);
    });
  });

  it('disconnecting removes open tasks and keeps ticked ones, ticked just now too', async () => {
    const rent = await addRent();
    await add({ name: 'Gym', amount: 90, frequency: 'yearly', start_date: '2027-02-18' });
    const dewa = await addDewa();
    await sync();
    await bills.pay(USER, { payment_id: dewa.id, amount: 400 });
    await sync();
    google.task('Pay Rent').status = 'completed';
    await syncer.close((await repository.find(USER))!, google);
    assert.deepEqual(google.shown, [
      ['Pay DEWA, due 17 Feb', '2027-02-15', true],
      ['Pay Rent, due 20 Feb', '2027-02-18', true],
    ]);
    assert.deepEqual(charges.history(rent.id)[0], ['2027-02-20', 5500]);
  });

  it('forgets a ticked task after three months, but leaves it in Google', async () => {
    const rent = await addRent();
    await sync();
    await bills.pay(USER, { payment_id: rent.id });
    await sync();
    await subscriptions.update(USER, rent.id, { end_date: '2027-03-01' });
    at(6, 1);
    await sync();
    assert.deepEqual(states(), []);
    assert.equal(google.shown.length, 1);
  });
});
