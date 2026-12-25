import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppConfig } from '../config/AppConfig.ts';
import { AuthFactory } from './AuthFactory.ts';

const options = (env: Record<string, string>) =>
  new AuthFactory(
    new AppConfig({ GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret', ...env }),
  ).create().options;

describe('AuthFactory', () => {
  it('sends Google back to BETTER_AUTH_URL, not a separately configured URI', () => {
    const { baseURL, socialProviders } = options({ BETTER_AUTH_URL: 'https://api.recr.example.com' });
    assert.equal(baseURL, 'https://api.recr.example.com');
    assert.equal('redirectURI' in socialProviders.google, false);
  });

  it('closes registration for passwords and Google alike', () => {
    for (const closed of [true, false]) {
      const { emailAndPassword, socialProviders } = options({ DISABLE_SIGNUP: String(closed) });
      assert.equal(emailAndPassword.disableSignUp, closed);
      assert.equal(socialProviders.google.disableSignUp, closed);
    }
  });

  it("does not save Google's sign-in tokens", async () => {
    const { create, update } = options({}).databaseHooks.account;
    for (const { before } of [create, update]) {
      assert.deepEqual((await before()).data, { accessToken: null, refreshToken: null, idToken: null });
    }
  });
});
