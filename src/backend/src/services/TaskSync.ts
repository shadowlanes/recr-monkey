import type { Logger } from 'pino';
import type { ChargeRepository } from '../db/ChargeRepository.ts';
import type { GoogleTasksRepository } from '../db/GoogleTasksRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { Charge, ChargeTask, GoogleConnection, Subscription } from '../domain/types.ts';
import { GoogleApiError, type GoogleTask, type TaskFields, type TasksApi } from '../google/GoogleTasksClient.ts';
import { type BillLike, type DueCharge, dueCharges, isPaidByHand, isVariable, settledCharge } from '../lib/bills.ts';
import { formatDateOnly, parseDateOnly, startOfDay, trialState } from '../lib/upcoming.ts';
import type { Frequency } from '../lib/money.ts';
import { AmountLine } from './AmountLine.ts';
import type { BillService } from './BillService.ts';
import { ServiceError } from './ServiceError.ts';

const LIST_TITLE = 'recr';
/** Charges due this soon have a task: the overview's Coming up. */
const WINDOW_DAYS = 30;
const REMIND_DAYS_BEFORE = 2;
/** A ticked task can be unticked for this long after its charge. */
const FORGET_AFTER_DAYS = 90;

type Due = DueCharge & { payment: Subscription; kind: ChargeTask['kind'] };

/** What recr says about the user's charges, by `key`. */
interface Charges {
  /** To pay by hand in the next 30 days, or late; and trials to decide on by then. */
  open: Map<string, Due>;
  /** Recorded and paid. */
  paid: Map<string, Charge>;
  /** Trials kept or cancelled. */
  decided: Set<string>;
}

const EVERY: Record<Frequency, string> = {
  weekly: 'week',
  monthly: 'month',
  '4weeks': '4 weeks',
  quarterly: 'quarter',
  yearly: 'year',
};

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
  readonly #logger: Logger;
  readonly #amountLine = new AmountLine();

  constructor(
    repository: GoogleTasksRepository,
    subscriptions: SubscriptionRepository,
    charges: ChargeRepository,
    bills: BillService,
    webUrl: string,
    logger: Logger,
  ) {
    this.#repository = repository;
    this.#subscriptions = subscriptions;
    this.#charges = charges;
    this.#bills = bills;
    this.#webUrl = webUrl;
    this.#logger = logger;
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

  /** For a user who disconnects: takes in what they changed in Google, then removes the tasks still open. */
  async close(connection: GoogleConnection, google: TasksApi): Promise<void> {
    const tasks = connection.list_id && (await this.#ifThere(google.listTasks(connection.list_id)));
    if (!connection.list_id || !tasks) return;
    await this.#bills.recordCharges(connection.user_id);
    await this.#pull(connection.user_id, tasks);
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
    const { open, paid } = await this.#read(userId);
    let changed = false;
    for (const row of await this.#repository.tasks(userId)) {
      if (row.state === 'dismissed') continue;
      const task = byId.get(row.task_id);
      const key = this.#key(row.payment_id, row.charge_date, row.kind);
      const ticked = task?.status === 'completed';
      try {
        if (!task || task.deleted) {
          // An open one is not created again; a ticked one is done with.
          if (row.state === 'open') await this.#save(userId, { ...row, state: 'dismissed' });
          else await this.#repository.removeTask(userId, row.id);
        } else if (ticked && row.kind === 'trial' && row.state === 'open') {
          // A tick can't say whether they kept it: it only puts the reminder away.
          await this.#save(userId, { ...row, state: 'dismissed' });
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
          if (charge) {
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
        this.#logger.warn(
          { err: error, userId, paymentId: row.payment_id },
          'Could not apply a Google task to its payment',
        );
      }
    }
    return changed;
  }

  /** recr to Google. */
  async #push(userId: string, google: TasksApi, listId: string, tasks: GoogleTask[]): Promise<void> {
    const { open, paid, decided } = await this.#read(userId);
    const rows = await this.#repository.tasks(userId);
    for (const row of rows) {
      const key = this.#key(row.payment_id, row.charge_date, row.kind);
      const charge = open.get(key);
      if (charge) {
        if (row.state !== 'dismissed') await this.#update(userId, google, listId, row, charge);
      } else if (row.state === 'open' && (paid.has(key) || decided.has(key))) {
        await this.#ifThere(google.updateTask(listId, row.task_id, { done: true }));
        await this.#save(userId, { ...row, state: 'done' });
      } else if (row.state === 'open') {
        // On autopay now, ended, deleted or moved, or the trial is over: nothing left to do.
        await this.#ifThere(google.deleteTask(listId, row.task_id));
        await this.#repository.removeTask(userId, row.id);
      } else if (row.state === 'dismissed' || row.charge_date < this.#daysFromNow(-FORGET_AFTER_DAYS)) {
        await this.#repository.removeTask(userId, row.id);
      }
    }

    const known = new Map(rows.map((row) => [this.#key(row.payment_id, row.charge_date, row.kind), row]));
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
      const link = this.#link(charge.payment.id, chargeDate, charge.kind);
      const left = tasks.find(
        (task) => !task.deleted && task.status !== 'completed' && !taken.has(task.id) && task.notes?.includes(link),
      );
      if (left) await google.updateTask(listId, left.id, told);
      const task = left ?? (await google.createTask(listId, told, previous));
      previous = task.id;
      await this.#repository.addTask(userId, {
        payment_id: charge.payment.id,
        charge_date: chargeDate,
        kind: charge.kind,
        due_date,
        task_id: task.id,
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
    await this.#save(userId, { ...row, title, notes, due_date, state: 'open' });
  }

  /**
   * The amount the user typed in a bill's task: undefined when they left it
   * alone, null when it can't be read.
   */
  #typed(row: ChargeTask, task: GoogleTask, charge: Due): number | null | undefined {
    if (!isVariable(charge.payment)) return undefined;
    const { notes } = this.#describe(charge, row.charge_date);
    const line = this.#amountLine.find(task.notes);
    // recr wrote it: what it last told, or what a sync that stopped half way told since.
    if (line === this.#amountLine.find(row.notes) || line === this.#amountLine.find(notes)) return undefined;
    // The bill came in on recr's side meanwhile, and recr wins.
    if (!charge.estimated && notes !== row.notes) return undefined;
    const amount = this.#amountLine.read(line, charge.payment.currency);
    return !charge.estimated && amount === charge.amount ? undefined : amount;
  }

  /** At the typed amount; without one, at recr's, which is a guess for a bill that is not in. */
  async #pay(userId: string, charge: Due, typed: number | null | undefined): Promise<void> {
    await this.#bills.pay(
      userId,
      { payment_id: charge.payment.id, due_date: formatDateOnly(charge.date), amount: typed ?? charge.amount },
      { amountConfirmed: !charge.estimated || typeof typed === 'number' },
    );
  }

  async #read(userId: string): Promise<Charges> {
    const today = new Date();
    const all = await this.#subscriptions.list(userId);
    const undecided = new Set(all.filter((payment) => trialState(payment, today) === 'undecided'));
    const payments = all.filter(isPaidByHand);
    const charges = Map.groupBy(await this.#charges.list(userId), (charge) => charge.payment_id);
    const open = new Map<string, Due>();
    const billsOf = (payment: Subscription) => charges.get(payment.id) ?? [];
    const listed = all.filter((payment) => isPaidByHand(payment) || undecided.has(payment));
    for (const due of dueCharges(listed, billsOf, WINDOW_DAYS, today)) {
      const kind = undecided.has(due.payment) ? 'trial' : 'charge';
      // A trial is one question, whatever it would charge after.
      if (kind === 'trial' && formatDateOnly(due.date) !== due.payment.start_date) continue;
      const date = this.#chargeDate(due.payment, { due_date: formatDateOnly(due.date), amount: due.amount });
      const key = this.#key(due.payment.id, date, kind);
      if (!open.has(key)) open.set(key, { ...due, kind });
    }
    const paid = new Map<string, Charge>();
    for (const payment of payments) {
      for (const charge of billsOf(payment)) {
        if (!charge.paid) continue;
        const key = this.#key(payment.id, this.#chargeDate(payment, charge), 'charge');
        if (!paid.has(key)) paid.set(key, charge);
      }
    }
    const decided = new Set(
      all
        .filter((row) => row.trial_start && (row.trial_kept || (row.end_date && row.end_date <= row.start_date)))
        .map((row) => this.#key(row.id, row.start_date, 'trial')),
    );
    return { open, paid, decided };
  }

  /** The date on the schedule a charge is for: a variable bill can be dated off it. */
  #chargeDate(payment: Subscription, bill: BillLike): string {
    return isVariable(payment) ? formatDateOnly(settledCharge(payment, bill)) : bill.due_date;
  }

  #describe({ payment, date, amount, estimated, kind }: Due, chargeDate: string): { title: string; notes: string } {
    const dayOf = (when: Date) => when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const day = dayOf(date);
    if (kind === 'trial') {
      const price = `${payment.currency} ${this.#amountLine.format(amount)}`;
      return {
        title: `Keep or cancel ${payment.name}? Trial ends ${day}`,
        notes: [
          `First charge: ${price} on ${day}, then every ${EVERY[payment.frequency]}.`,
          `Don't want it? Cancel it with ${payment.name} by ${dayOf(this.#dayBefore(chargeDate))}.`,
          '',
          `Then tell recr: ${this.#link(payment.id, chargeDate, kind)}`,
        ].join('\n'),
      };
    }
    const price = isVariable(payment)
      ? this.#amountLine.write(payment.currency, amount)
      : `Amount: ${payment.currency} ${this.#amountLine.format(amount)}`;
    return {
      title: `Pay ${payment.name}, due ${day}`,
      notes: [
        price,
        estimated
          ? 'Last bill. Change it if this one is different, then tick the task.'
          : 'Tick this task once it is paid.',
        '',
        `Open in recr: ${this.#link(payment.id, chargeDate, kind)}`,
      ].join('\n'),
    };
  }

  /** Names the charge too, so its task can be recognised. */
  #link(paymentId: string, chargeDate: string, kind: ChargeTask['kind']): string {
    return `${this.#webUrl}/dashboard/payment?id=${encodeURIComponent(paymentId)}&${kind}=${chargeDate}`;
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

  #dayBefore(date: string): Date {
    const day = parseDateOnly(date);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1);
  }

  #key(paymentId: string, chargeDate: string, kind: ChargeTask['kind']): string {
    return `${kind} ${paymentId} ${chargeDate}`;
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
