import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppConfig } from '../config/AppConfig.ts';
import { LogRecorder } from '../logging/testing/LogRecorder.ts';
import { AuthFactory } from './AuthFactory.ts';

const options = (env: Record<string, string>, log = new LogRecorder()) =>
  new AuthFactory(
    new AppConfig({ GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret', ...env }),
    log.logger,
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

  it("logs better-auth's messages and errors, not what else it passes", () => {
    const log = new LogRecorder();
    options({}, log).logger.log('error', 'Sign-in failed', { email: 'me@example.com' }, new Error('db down'));
    const [line] = log.lines;
    assert.deepEqual([line.level, line.component, line.msg, line.err.message], ['error', 'better-auth', 'Sign-in failed', 'db down']);
    assert.doesNotMatch(log.raw[0], /example\.com/);
  });

  it("does not save Google's sign-in tokens", async () => {
    const { create, update } = options({}).databaseHooks.account;
    for (const { before } of [create, update]) {
      assert.deepEqual((await before()).data, { accessToken: null, refreshToken: null, idToken: null });
    }
  });
});
