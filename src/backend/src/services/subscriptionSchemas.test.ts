import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { billInput, billQuery } from './BillService.ts';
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

  it('accepts a bill whose amount varies', () => {
    const parsed = subscriptionInput.zod.parse({ ...valid, kind: 'bill', amount_type: 'variable' });
    assert.equal(parsed.kind, 'bill');
    assert.equal(parsed.amount_type, 'variable');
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
      assert.equal(subscriptionInput.accepts({ ...valid, ...override }), false);
    });
  }
});

describe('subscriptionPatch', () => {
  it('accepts a single field', () => {
    assert.equal(subscriptionPatch.zod.parse({ amount: 10 }).amount, 10);
  });

  it('still validates the fields it is given', () => {
    assert.equal(subscriptionPatch.accepts({ frequency: 'daily' }), false);
    assert.equal(subscriptionPatch.accepts({ amount_type: 'sometimes' }), false);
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

  it('returns the parsed, transformed value', () => {
    assert.equal(subscriptionInput.parse({ ...valid, currency: 'aed' }).currency, 'AED');
  });

  it('treats a missing body as an empty object', () => {
    assert.throws(() => subscriptionInput.parse(undefined), ServiceError);
  });
});

describe('billInput', () => {
  it('coerces the amount and leaves the due date optional', () => {
    const parsed = billInput.parse({ payment_id: 'sub-1', amount: '116.14' });
    assert.equal(parsed.amount, 116.14);
    assert.equal(parsed.due_date, undefined);
  });

  for (const [label, body] of [
    ['a missing payment', { amount: 10 }],
    ['a zero amount', { payment_id: 'sub-1', amount: 0 }],
    ['a rolled-over due date', { payment_id: 'sub-1', amount: 10, due_date: '2027-02-29' }],
  ] as const) {
    it(`rejects ${label}`, () => {
      assert.equal(billInput.accepts(body), false);
    });
  }
});

describe('billQuery', () => {
  it('coerces a year from the query string', () => {
    assert.equal(billQuery.parse({ year: '2027' }).year, 2027);
  });

  it('rejects a year that is not a calendar year', () => {
    assert.equal(billQuery.accepts({ year: '2027.5' }), false);
    assert.equal(billQuery.accepts({ year: 'last' }), false);
  });
});
