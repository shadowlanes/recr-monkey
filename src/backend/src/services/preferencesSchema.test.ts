import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { preferencesInput } from './PreferencesService.ts';
import { ServiceError } from './ServiceError.ts';

describe('preferencesInput', () => {
  it('accepts a 3-letter code', () => {
    assert.deepEqual(preferencesInput.zod.parse({ display_currency: 'INR' }), { display_currency: 'INR' });
  });

  it('trims and uppercases the code', () => {
    assert.equal(preferencesInput.zod.parse({ display_currency: ' usd ' }).display_currency, 'USD');
  });

  it('drops unknown fields', () => {
    assert.deepEqual(preferencesInput.zod.parse({ display_currency: 'AED', user_id: 'x' }), {
      display_currency: 'AED',
    });
  });

  for (const [label, body] of [
    ['a missing code', {}],
    ['a non-string code', { display_currency: 840 }],
    ['a 2-letter code', { display_currency: 'US' }],
    ['a code with digits', { display_currency: 'U5D' }],
  ] as const) {
    it(`rejects ${label} with a 400 naming the field`, () => {
      assert.throws(
        () => preferencesInput.parse(body),
        (error: unknown) =>
          error instanceof ServiceError &&
          error.status === 400 &&
          error.message.startsWith('display_currency:'),
      );
    });
  }

  it('rejects an empty body', () => {
    assert.throws(() => preferencesInput.parse(undefined), ServiceError);
  });
});
