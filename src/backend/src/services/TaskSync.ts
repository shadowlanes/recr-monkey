import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { GoogleTasksRepository } from '../db/GoogleTasksRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { Charge, ChargeTask, GoogleConnection, Subscription } from '../domain/types.ts';
import { GoogleApiError, type GoogleTask, type TaskFields, type TasksApi } from '../google/GoogleTasksClient.ts';
import { type DueCharge, dueCharges, isPaidByHand, isVariable, settledCharge } from '../lib/bills.ts';
import { formatDateOnly, parseDateOnly, startOfDay } from '../lib/upcoming.ts';
import { AmountLine } from './AmountLine.ts';
import type { BillService } from './BillService.ts';
import { ServiceError } from './ServiceError.ts';

const LIST_TITLE = 'recr';
/** Charges due this soon have a task: the overview's Coming up. */
const WINDOW_DAYS = 30;
const REMIND_DAYS_BEFORE = 2;
/** A ticked task can be unticked for this long after its charge. */
const FORGET_AFTER_DAYS = 90;

type Due = DueCharge & { payment: Subscription };

/** What recr says about the user's charges, by `key`. */
interface Charges {
  payments: Map<string, Subscription>;
  /** To pay by hand in the next 30 days, or late. */
  open: Map<string, Due>;
  /** Recorded and paid. */
  paid: Map<string, Charge>;
}

/**
 * Brings the "recr" task list and the user's charges in line, both ways.
 * It compares states, not events, so a sync that stopped half way is simply
 * run again: each task remembers (charge_tasks) what both sides last agreed
 * on. What differs from that in Google was changed by the user there and goes
 * to recr first; then every task is made to match recr, which wins.
 */
export class TaskSync {
  readonly #repository: GoogleTasksRepository;
  readonly #subscriptions: SubscriptionRepository;
  readonly #charges: ChargeRepository;
  readonly #bills: BillService;
  readonly #webUrl: string;
  readonly #amountLine = new AmountLine();

  constructor(
    repository: GoogleTasksRepository,
    subscriptions: SubscriptionRepository,
    charges: ChargeRepository,
    bills: BillService,
    webUrl: string,
  ) {
    this.#repository = repository;
    this.#subscriptions = subscriptions;
    this.#charges = charges;
    this.#bills = bills;
    this.#webUrl = webUrl;
  }

  /** Resolves to whether anything changed in recr. */
  async run(connection: GoogleConnection, google: TasksApi): Promise<boolean> {
    const userId = connection.user_id;
    const { listId, tasks } = await this.#open(connection, google);
    await this.#bills.recordCharges(userId);
    const changed = await this.#pull(userId, tasks);
    await this.#push(userId, google, listId, tasks);
    return changed;
  }

  /** Removes the tasks still open, for a user who disconnects. */
  async removeOpen(connection: GoogleConnection, google: TasksApi): Promise<void> {
    if (!connection.list_id) return;
    for (const row of await this.#repository.tasks(connection.user_id)) {
      if (row.state === 'open') await this.#ifThere(google.deleteTask(connection.list_id, row.task_id));
    }
  }

  async #open(connection: GoogleConnection, google: TasksApi): Promise<{ listId: string; tasks: GoogleTask[] }> {
    if (connection.list_id) {
      const tasks = await this.#ifThere(google.listTasks(connection.list_id));
      if (tasks) return { listId: connection.list_id, tasks };
      // The whole list was deleted: start over with a new one.
      await this.#repository.clearTasks(connection.user_id);
    }
    const listId = await google.findOrCreateList(LIST_TITLE);
    await this.#repository.setList(connection.user_id, listId);
    return { listId, tasks: await google.listTasks(listId) };
  }

  /** Google to recr: tasks ticked, unticked, deleted or given an amount since the last sync. */
  async #pull(userId: string, tasks: GoogleTask[]): Promise<boolean> {
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const { payments, open, paid } = await this.#read(userId);
    let changed = false;
    for (const row of await this.#repository.tasks(userId)) {
      if (row.state === 'dismissed') continue;
      const task = byId.get(row.task_id);
      const key = this.#key(row.payment_id, row.charge_date);
      const ticked = task?.status === 'completed';
      try {
        if (!task || task.deleted) {
          // An open one is not created again; a ticked one is done with.
          if (row.state === 'open') await this.#save(userId, { ...row, state: 'dismissed' });
          else await this.#repository.removeTask(userId, row.id);
        } else if (ticked && row.state === 'open') {
          const charge = open.get(key);
          const typed = charge && this.#typed(row, task, charge);
          if (charge) {
            await this.#pay(userId, charge, typed);
            changed = true;
          }
          // What the user typed is dealt with: reopened, the task gets recr's amount.
          await this.#save(userId, { ...row, state: 'done', notes: typed === undefined ? row.notes : (task.notes ?? '') });
        } else if (!ticked && row.state === 'done') {
          const charge = paid.get(key);
          const payment = payments.get(row.payment_id);
          if (charge && payment && isPaidByHand(payment)) {
            await this.#bills.setPaid(userId, charge.id, { paid: false });
            changed = true;
          }
          await this.#save(userId, { ...row, state: 'open' });
        } else if (row.state === 'open') {
          const charge = open.get(key);
          const typed = charge && this.#typed(row, task, charge);
          if (charge && typed) {
            await this.#bills.post(userId, {
              payment_id: row.payment_id,
              due_date: formatDateOnly(charge.date),
              amount: typed,
              paid: false,
            });
            changed = true;
          }
        }
      } catch (error) {
        // One charge recr refuses must not stop the rest.
        if (!(error instanceof ServiceError)) throw error;
        console.error(`Google Tasks: could not apply a task to payment ${row.payment_id}:`, error.message);
      }
    }
    return changed;
  }

  /** recr to Google. */
  async #push(userId: string, google: TasksApi, listId: string, tasks: GoogleTask[]): Promise<void> {
    const { payments, open, paid } = await this.#read(userId);
    const rows = await this.#repository.tasks(userId);
    for (const row of rows) {
      const key = this.#key(row.payment_id, row.charge_date);
      const charge = open.get(key);
      const payment = payments.get(row.payment_id);
      if (charge) {
        if (row.state !== 'dismissed') await this.#update(userId, google, listId, row, charge);
      } else if (row.state === 'open' && paid.has(key) && payment && isPaidByHand(payment)) {
        await this.#ifThere(google.updateTask(listId, row.task_id, { done: true }));
        await this.#save(userId, { ...row, state: 'done' });
      } else if (row.state === 'open') {
        // On autopay now, ended, deleted or moved: nothing left to pay.
        await this.#ifThere(google.deleteTask(listId, row.task_id));
        await this.#repository.removeTask(userId, row.id);
      } else if (row.state === 'dismissed' || row.charge_date < this.#daysFromNow(-FORGET_AFTER_DAYS)) {
        await this.#repository.removeTask(userId, row.id);
      }
    }

    const known = new Map(rows.map((row) => [this.#key(row.payment_id, row.charge_date), row]));
    const inList = new Set(tasks.filter((task) => !task.deleted).map((task) => task.id));
    const taken = new Set(rows.map((row) => row.task_id));
    // Soonest first, so a new task goes right after the one due before it.
    let previous: string | undefined;
    for (const [key, charge] of open) {
      const row = known.get(key);
      if (row) {
        if (row.state !== 'dismissed' && inList.has(row.task_id)) previous = row.task_id;
        continue;
      }
      const chargeDate = key.slice(-10);
      const due_date = formatDateOnly(charge.date);
      const told = { ...this.#describe(charge, chargeDate), date: this.#taskDate(charge.date) };
      // Left by a sync that stopped before saving it, or from before a reconnect.
      const link = this.#link(charge.payment.id, chargeDate);
      const left = tasks.find(
        (task) => !task.deleted && task.status !== 'completed' && !taken.has(task.id) && task.notes?.includes(link),
      );
      if (left) await google.updateTask(listId, left.id, told);
      const task = left ?? (await google.createTask(listId, told, previous));
      previous = task.id;
      await this.#repository.addTask(userId, {
        payment_id: charge.payment.id,
        charge_date: chargeDate,
        due_date,
        task_id: task.id,
        task_date: told.date,
        title: told.title,
        notes: told.notes,
        url: task.webViewLink ?? null,
        state: 'open',
      });
    }
  }

  /** Tells an existing task what changed in recr; what the user changed on it stays. */
  async #update(userId: string, google: TasksApi, listId: string, row: ChargeTask, charge: Due): Promise<void> {
    const { title, notes } = this.#describe(charge, row.charge_date);
    const due_date = formatDateOnly(charge.date);
    const fields: TaskFields = {};
    if (title !== row.title) fields.title = title;
    if (notes !== row.notes) fields.notes = notes;
    if (due_date !== row.due_date) fields.date = this.#taskDate(charge.date);
    if (row.state === 'done') fields.done = false;
    if (Object.keys(fields).length === 0) return;
    await this.#ifThere(google.updateTask(listId, row.task_id, fields));
    await this.#save(userId, { ...row, title, notes, due_date, task_date: fields.date ?? row.task_date, state: 'open' });
  }

  /**
   * The amount the user typed in a bill's task: undefined when they left it
   * alone, null when it can't be read.
   */
  #typed(row: ChargeTask, task: GoogleTask, charge: Due): number | null | undefined {
    if (!isVariable(charge.payment)) return undefined;
    const told = this.#amountLine.find(row.notes);
    const line = this.#amountLine.find(task.notes);
    if (line === told) return undefined;
    // The bill came in on recr's side meanwhile, and recr wins.
    if (!charge.estimated && this.#amountLine.find(this.#describe(charge, row.charge_date).notes) !== told) return undefined;
    const amount = this.#amountLine.read(line, charge.payment.currency);
    return !charge.estimated && amount === charge.amount ? undefined : amount;
  }

  /** At the typed amount; without one, at recr's, which is a guess for a bill that is not in. */
  async #pay(userId: string, charge: Due, typed: number | null | undefined): Promise<void> {
    await this.#bills.pay(
      userId,
      { payment_id: charge.payment.id, due_date: formatDateOnly(charge.date), amount: typed ?? charge.amount },
      { amountConfirmed: typed === undefined ? !charge.estimated : typed !== null },
    );
  }

  async #read(userId: string): Promise<Charges> {
    const payments = await this.#subscriptions.list(userId);
    const charges = new Map<string, Charge[]>();
    for (const charge of await this.#charges.list(userId)) {
      charges.set(charge.payment_id, [...(charges.get(charge.payment_id) ?? []), charge]);
    }
    const open = new Map<string, Due>();
    const billsOf = (payment: Subscription) => charges.get(payment.id) ?? [];
    for (const due of dueCharges(payments.filter(isPaidByHand), billsOf, WINDOW_DAYS, new Date())) {
      const date = due.estimated ? formatDateOnly(due.date) : this.#chargeDate(due.payment, due);
      const key = this.#key(due.payment.id, date);
      if (!open.has(key)) open.set(key, due);
    }
    const paid = new Map<string, Charge>();
    for (const payment of payments) {
      for (const charge of billsOf(payment)) {
        if (!charge.paid) continue;
        const key = this.#key(
          payment.id,
          this.#chargeDate(payment, { date: parseDateOnly(charge.due_date), amount: charge.amount }),
        );
        if (!paid.has(key)) paid.set(key, charge);
      }
    }
    return { payments: new Map(payments.map((payment) => [payment.id, payment])), open, paid };
  }

  /** The date on the schedule a charge is for: a variable bill can be dated off it. */
  #chargeDate(payment: Subscription, { date, amount }: { date: Date; amount: number }): string {
    const due_date = formatDateOnly(date);
    return isVariable(payment) ? formatDateOnly(settledCharge(payment, { due_date, amount })) : due_date;
  }

  #describe({ payment, date, amount, estimated }: Due, chargeDate: string): { title: string; notes: string } {
    const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const price = isVariable(payment)
      ? this.#amountLine.write(payment.currency, amount)
      : `Amount: ${payment.currency} ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    return {
      title: `Pay ${payment.name}, due ${day}`,
      notes: [
        price,
        estimated
          ? 'Last bill. Change it if this one is different, then tick the task.'
          : 'Tick this task once it is paid.',
        '',
        `Open in recr: ${this.#link(payment.id, chargeDate)}`,
      ].join('\n'),
    };
  }

  /** Names the charge too, so its task can be recognised. */
  #link(paymentId: string, chargeDate: string): string {
    return `${this.#webUrl}/dashboard/payment?id=${encodeURIComponent(paymentId)}&charge=${chargeDate}`;
  }

  /** Two days ahead, but never a day that has passed. */
  #taskDate(due: Date): string {
    const ahead = formatDateOnly(new Date(due.getFullYear(), due.getMonth(), due.getDate() - REMIND_DAYS_BEFORE));
    return [ahead, this.#daysFromNow(0)].sort()[1];
  }

  #daysFromNow(days: number): string {
    const today = startOfDay(new Date());
    return formatDateOnly(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
  }

  #key(paymentId: string, chargeDate: string): string {
    return `${paymentId} ${chargeDate}`;
  }

  #save(userId: string, row: ChargeTask): Promise<void> {
    return this.#repository.saveTask(userId, row);
  }

  /** Null when the task or list is gone from Google. */
  async #ifThere<T>(request: Promise<T>): Promise<T | null> {
    try {
      return await request;
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === 404) return null;
      throw error;
    }
  }
}
