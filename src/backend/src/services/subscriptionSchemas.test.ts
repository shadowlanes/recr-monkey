import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { billQuery } from './BillService.ts';
import { subscriptionInput, subscriptionPatch } from './SubscriptionService.ts';
import { ServiceError } from './ServiceError.ts';

const valid = {
  name: 'Netflix',
  amount: 649,
  currency: 'INR',
  frequency: 'monthly',
  start_date: '2026-11-13',
};

describe('subscriptionInput', () => {
  it('accepts a minimal valid subscription', () => {
    const parsed = subscriptionInput.zod.parse(valid);
    assert.equal(parsed.name, 'Netflix');
    assert.equal(parsed.payment_source_id, null);
    assert.equal(parsed.category, null);
  });

  it('defaults to a fixed subscription', () => {
    const parsed = subscriptionInput.zod.parse(valid);
    assert.equal(parsed.kind, 'subscription');
    assert.equal(parsed.amount_type, 'fixed');
  });

  it('uppercases the currency and trims the name', () => {
    const parsed = subscriptionInput.zod.parse({ ...valid, currency: 'usd', name: '  Spotify ' });
    assert.equal(parsed.currency, 'USD');
    assert.equal(parsed.name, 'Spotify');
  });

  it('coerces a numeric string amount', () => {
    assert.equal(subscriptionInput.zod.parse({ ...valid, amount: '9.99' }).amount, 9.99);
  });

  it('turns empty optional strings into null', () => {
    const parsed = subscriptionInput.zod.parse({ ...valid, category: '', payment_source_id: '' });
    assert.equal(parsed.category, null);
    assert.equal(parsed.payment_source_id, null);
  });

  for (const [label, override] of [
    ['a zero amount', { amount: 0 }],
    ['a negative amount', { amount: -5 }],
    ['an unknown frequency', { frequency: 'daily' }],
    ['a malformed date', { start_date: '13/11/2026' }],
    ['an impossible date', { start_date: '2026-13-40' }],
    ['a rolled-over date', { start_date: '2026-02-30' }],
    ['an empty name', { name: '   ' }],
    ['a bad currency', { currency: 'RUPEES' }],
    ['an unknown kind', { kind: 'tax' }],
    ['an unknown amount type', { amount_type: 'sometimes' }],
  ] as const) {
    it(`rejects ${label}`, () => {
      assert.equal(subscriptionInput.zod.safeParse({ ...valid, ...override }).success, false);
    });
  }
});

describe('subscriptionPatch', () => {
  it('still validates the fields it is given', () => {
    assert.equal(subscriptionPatch.zod.safeParse({ frequency: 'daily' }).success, false);
    assert.equal(subscriptionPatch.zod.safeParse({ amount_type: 'sometimes' }).success, false);
  });
});

describe('InputSchema.parse', () => {
  it('throws a 400 ServiceError naming the field', () => {
    assert.throws(
      () => subscriptionInput.parse({ ...valid, amount: 0 }),
      (error: unknown) =>
        error instanceof ServiceError && error.status === 400 && error.message.startsWith('amount:'),
    );
  });

  it('treats a missing body as an empty object', () => {
    assert.throws(() => subscriptionInput.parse(undefined), ServiceError);
  });
});

describe('billQuery', () => {
  it('rejects a year that is not a calendar year', () => {
    assert.equal(billQuery.zod.safeParse({ year: '2027.5' }).success, false);
    assert.equal(billQuery.zod.safeParse({ year: 'last' }).success, false);
  });
});
