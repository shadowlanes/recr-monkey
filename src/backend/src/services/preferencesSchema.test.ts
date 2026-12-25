import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { preferencesInput } from './PreferencesService.ts';
import { ServiceError } from './ServiceError.ts';

describe('preferencesInput', () => {
  it('trims and uppercases the code', () => {
    assert.equal(preferencesInput.zod.parse({ display_currency: ' usd ' }).display_currency, 'USD');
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
});
