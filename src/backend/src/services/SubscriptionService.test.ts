import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { PaymentSourceRepository } from '../db/PaymentSourceRepository.ts';
import type { PreferencesRepository } from '../db/PreferencesRepository.ts';
import type { SubscriptionRepository } from '../db/SubscriptionRepository.ts';
import type { CreatedVia, Subscription, SubscriptionFields } from '../domain/types.ts';
import type { RatesService } from './RatesService.ts';
import { ServiceError } from './ServiceError.ts';
import { SubscriptionService } from './SubscriptionService.ts';

/** In-memory stand-in for the recurring_payments table. */
class MemorySubscriptions {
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

  async delete(userId: string, id: string) {
    const index = this.rows.findIndex((row) => row.user_id === userId && row.id === id);
    if (index < 0) return false;
    this.rows.splice(index, 1);
    return true;
  }
}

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
  let service: SubscriptionService;

  beforeEach(() => {
    rows = new MemorySubscriptions();
    const sources = { exists: async (userId: string, id: string) => userId === USER && id === 'src-1' };
    const preferences = { get: async (userId: string) => ({ user_id: userId, display_currency: 'INR' }) };
    const rates = { current: async () => RATES };
    service = new SubscriptionService(
      rows as unknown as SubscriptionRepository,
      sources as unknown as PaymentSourceRepository,
      preferences as unknown as PreferencesRepository,
      rates as unknown as RatesService,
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
});
