import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConsentTokenSigner } from './ConsentTokenSigner.ts';

const signer = new ConsentTokenSigner(() => 'test-secret-for-consent-signing-only');
const claims = { userId: 'user-1', clientId: 'client-1', redirectUri: 'https://app.example/cb' };

describe('OAuth consent token', () => {
  it('verifies for the user, client and redirect it was signed for', () => {
    assert.equal(signer.verify(signer.sign(claims), claims), true);
  });

  it('rejects a different user', () => {
    assert.equal(signer.verify(signer.sign(claims), { ...claims, userId: 'user-2' }), false);
  });

  it('rejects a different client', () => {
    assert.equal(signer.verify(signer.sign(claims), { ...claims, clientId: 'client-2' }), false);
  });

  it('rejects a different redirect URI', () => {
    assert.equal(
      signer.verify(signer.sign(claims), { ...claims, redirectUri: 'https://evil.example/cb' }),
      false,
    );
  });

  it('rejects an expired token', () => {
    const token = signer.sign(claims, Date.now() - 6 * 60 * 1000);
    assert.equal(signer.verify(token, claims), false);
  });

  it('rejects a tampered payload', () => {
    const [, signature] = signer.sign(claims).split('.');
    const forged = Buffer.from(
      JSON.stringify({ u: 'user-2', c: claims.clientId, r: claims.redirectUri, e: Date.now() + 60000 }),
    ).toString('base64url');
    assert.equal(signer.verify(`${forged}.${signature}`, { ...claims, userId: 'user-2' }), false);
  });

  it('rejects malformed input', () => {
    for (const bad of [undefined, null, '', 'abc', 'a.b.c', 42]) {
      assert.equal(signer.verify(bad, claims), false);
    }
  });

  it('rejects a token signed with another secret', () => {
    const other = new ConsentTokenSigner(() => 'a-different-secret');
    assert.equal(signer.verify(other.sign(claims), claims), false);
  });

  it('fails loudly when no secret is configured', () => {
    const unconfigured = new ConsentTokenSigner(() => {
      throw new Error('BETTER_AUTH_SECRET must be set');
    });
    assert.throws(() => unconfigured.sign(claims), /BETTER_AUTH_SECRET/);
  });
});
