// In-memory stand-ins for the repositories, for service unit tests.
import type { ChargeFilter, NewCharge } from '../../db/ChargeRepository.ts';
import type {
  Charge,
  ChargeTask,
  ChargeTaskFields,
  CreatedVia,
  GoogleConnection,
  Subscription,
  SubscriptionFields,
} from '../../domain/types.ts';
import { ServiceError } from '../ServiceError.ts';

export const expectServiceError = (status: number, pattern: RegExp) => (error: unknown) =>
  error instanceof ServiceError && error.status === status && pattern.test(error.message);

/** recurring_payments */
export class MemorySubscriptions {
  readonly rows: Subscription[] = [];
  /** charges_through by subscription id; absent is NULL. */
  readonly chargesThrough = new Map<string, string>();
  #nextId = 1;

  async list(userId: string) {
    return this.rows.filter((row) => row.user_id === userId);
  }

  async find(userId: string, id: string) {
    return this.rows.find((row) => row.user_id === userId && row.id === id) ?? null;
  }

  async create(userId: string, fields: SubscriptionFields, via: CreatedVia) {
    const row: Subscription = {
      ...fields,
      id: `sub-${this.#nextId++}`,
      user_id: userId,
      created_via: via,
      created_at: '2027-02-10T00:00:00Z',
    };
    this.rows.push(row);
    return row;
  }

  async update(userId: string, id: string, fields: SubscriptionFields) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return null;
    this.rows[index] = { ...this.rows[index], ...fields };
    return this.rows[index];
  }

  async setAmount(userId: string, id: string, amount: number) {
    const row = await this.find(userId, id);
    if (!row) return null;
    row.amount = amount;
    return row;
  }

  async listBehind(userId: string, through: string) {
    return this.rows
      .filter((row) => row.user_id === userId && row.amount_type === 'fixed')
      .map((row) => ({ ...row, charges_through: this.chargesThrough.get(row.id) ?? null }))
      .filter((row) => row.charges_through === null || row.charges_through < through);
  }

  async setChargesThrough(_userId: string, id: string, through: string) {
    this.chargesThrough.set(id, through);
  }

  async delete(userId: string, id: string) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return false;
    this.rows.splice(index, 1);
    return true;
  }
}

/** charges */
export class MemoryCharges {
  rows: Charge[] = [];
  /** Past their payment's end date. */
  hidden: Charge[] = [];
  #nextId = 1;

  async list(userId: string, filter: ChargeFilter = {}) {
    return this.rows
      .filter(
        (row) =>
          row.user_id === userId &&
          (!filter.paymentId || row.payment_id === filter.paymentId) &&
          (!filter.from || row.due_date >= filter.from) &&
          (!filter.to || row.due_date <= filter.to),
      )
      .sort((a, b) => b.due_date.localeCompare(a.due_date));
  }

  async upsert(userId: string, paymentId: string, dueDate: string, amount: number, paid: boolean | null = null, amountConfirmed = true) {
    const existing = this.rows.find((row) => row.payment_id === paymentId && row.due_date === dueDate);
    if (existing) {
      existing.amount = amount;
      existing.paid = paid ?? existing.paid;
      existing.amount_confirmed = amountConfirmed;
      return existing;
    }
    const row: Charge = {
      id: `bill-${this.#nextId++}`,
      user_id: userId,
      payment_id: paymentId,
      due_date: dueDate,
      amount,
      paid: paid ?? true,
      amount_confirmed: amountConfirmed,
      created_at: '2027-02-10T00:00:00Z',
    };
    this.rows.push(row);
    return row;
  }

  async addMissing(userId: string, paymentId: string, charges: NewCharge[]) {
    for (const { due_date, amount, paid } of charges) {
      if (this.rows.some((row) => row.payment_id === paymentId && row.due_date === due_date)) continue;
      await this.upsert(userId, paymentId, due_date, amount, paid);
    }
  }

  async setPaid(userId: string, id: string, paid: boolean) {
    const row = this.rows.find((charge) => charge.user_id === userId && charge.id === id);
    if (!row) return null;
    row.paid = paid;
    return row;
  }

  async find(userId: string, id: string) {
    return this.rows.find((row) => row.user_id === userId && row.id === id) ?? null;
  }

  async setAllPaid(userId: string, paymentId: string) {
    for (const row of await this.list(userId, { paymentId })) row.paid = true;
  }

  async setEnd(_userId: string, paymentId: string, endDate: string) {
    const all = [...this.rows, ...this.hidden];
    const ended = (row: Charge) => (row.payment_id === paymentId ? row.due_date >= endDate : this.hidden.includes(row));
    [this.rows, this.hidden] = [all.filter((row) => !ended(row)), all.filter(ended)];
  }

  async dropEnded(_userId: string, paymentId: string) {
    this.hidden = this.hidden.filter((row) => row.payment_id !== paymentId);
  }

  async clear(userId: string, paymentId: string, before: string, from: string) {
    await this.dropEnded(userId, paymentId);
    const cleared = (await this.list(userId, { paymentId })).filter(
      (row) => row.due_date < before || row.due_date >= from,
    );
    for (const { id } of cleared) await this.delete(userId, id);
    return cleared.reverse();
  }

  async latest(userId: string, paymentId: string) {
    return (await this.list(userId, { paymentId }))[0] ?? null;
  }

  async delete(userId: string, id: string) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return null;
    return this.rows.splice(index, 1)[0];
  }

  /** The due dates of one payment's charges not marked paid, newest first. */
  async unpaid(userId: string, paymentId: string) {
    return (await this.list(userId, { paymentId })).filter((row) => !row.paid).map((row) => row.due_date);
  }

  /** The bills of one payment as [due_date, amount] pairs, newest first. */
  history(paymentId: string) {
    return this.rows
      .filter((row) => row.payment_id === paymentId)
      .sort((a, b) => b.due_date.localeCompare(a.due_date))
      .map((row) => [row.due_date, row.amount]);
  }
}

/** google_connections and charge_tasks, for one user. */
export class MemoryGoogleTasks {
  connection: GoogleConnection | null = null;
  rows: ChargeTask[] = [];
  locked = false;
  #nextId = 1;

  async find(userId: string) {
    return this.connection?.user_id === userId ? { ...this.connection } : null;
  }

  async connect(userId: string, accountId: string, email: string, refreshToken: string) {
    const same = this.connection?.account_id === accountId;
    if (!same) this.rows = [];
    this.connection = {
      user_id: userId,
      account_id: accountId,
      email,
      refresh_token: refreshToken,
      list_id: same ? (this.connection?.list_id ?? null) : null,
      status: 'connected',
      last_synced_at: null,
    };
  }

  async disconnect() {
    this.connection = null;
    this.rows = [];
  }

  async setStatus(_userId: string, status: GoogleConnection['status']) {
    if (this.connection) this.connection.status = status;
  }

  async setList(_userId: string, listId: string) {
    if (this.connection) this.connection.list_id = listId;
  }

  async lock(userId: string) {
    const connection = await this.find(userId);
    if (connection?.status !== 'connected' || this.locked) return null;
    this.locked = true;
    return { ...connection, lock: 'now' };
  }

  async unlock(_userId: string, _lock: string, synced: boolean) {
    this.locked = false;
    if (synced && this.connection) this.connection.last_synced_at = new Date().toISOString();
  }

  async due() {
    return this.connection ? [this.connection.user_id] : [];
  }

  async tasks() {
    return this.rows.map((row) => ({ ...row }));
  }

  async addTask(userId: string, task: ChargeTaskFields) {
    this.rows.push({ ...task, id: `row-${this.#nextId++}`, user_id: userId });
  }

  async saveTask(_userId: string, task: ChargeTask) {
    this.rows = this.rows.map((row) => (row.id === task.id ? { ...task } : row));
  }

  async removeTask(_userId: string, id: string) {
    this.rows = this.rows.filter((row) => row.id !== id);
  }

  async clearTasks() {
    this.rows = [];
  }
}
