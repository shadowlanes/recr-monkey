// In-memory stand-ins for the repositories, for service unit tests.
import type { BillFilter } from '../../db/BillRepository.ts';
import type { BillAmount, CreatedVia, Subscription, SubscriptionFields } from '../../domain/types.ts';

/** recurring_payments */
export class MemorySubscriptions {
  readonly rows: Subscription[] = [];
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
    const row = await this.find(userId, id);
    if (!row) return null;
    Object.assign(row, fields);
    return row;
  }

  async setAmount(userId: string, id: string, amount: number) {
    const row = await this.find(userId, id);
    if (!row) return null;
    row.amount = amount;
    return row;
  }

  async delete(userId: string, id: string) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return false;
    this.rows.splice(index, 1);
    return true;
  }
}

/** bill_amounts */
export class MemoryBills {
  readonly rows: BillAmount[] = [];
  #nextId = 1;

  async list(userId: string, filter: BillFilter = {}) {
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

  async upsert(userId: string, paymentId: string, dueDate: string, amount: number) {
    const existing = this.rows.find((row) => row.payment_id === paymentId && row.due_date === dueDate);
    if (existing) {
      existing.amount = amount;
      return existing;
    }
    const row: BillAmount = {
      id: `bill-${this.#nextId++}`,
      user_id: userId,
      payment_id: paymentId,
      due_date: dueDate,
      amount,
      created_at: '2027-02-10T00:00:00Z',
    };
    this.rows.push(row);
    return row;
  }

  async latest(userId: string, paymentId: string) {
    return (await this.list(userId, { paymentId }))[0] ?? null;
  }

  async delete(userId: string, id: string) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return null;
    return this.rows.splice(index, 1)[0];
  }

  /** The bills of one payment as [due_date, amount] pairs, newest first. */
  history(paymentId: string) {
    return this.rows
      .filter((row) => row.payment_id === paymentId)
      .sort((a, b) => b.due_date.localeCompare(a.due_date))
      .map((row) => [row.due_date, row.amount]);
  }
}
