import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppConfig } from '../config/AppConfig.ts';
import { AuthFactory } from './AuthFactory.ts';

describe('AuthFactory', () => {
  it('sends Google back to BETTER_AUTH_URL, not a separately configured URI', async () => {
    const config = new AppConfig({
      BETTER_AUTH_URL: 'https://api.recr.example.com',
      GOOGLE_CLIENT_ID: 'client-id',
      GOOGLE_CLIENT_SECRET: 'client-secret',
    });
    const auth = new AuthFactory(config).create();
    const context = await auth.$context;

    // better-auth builds the callback as `${baseURL}/callback/google`.
    assert.equal(
      `${context.baseURL}/callback/google`,
      'https://api.recr.example.com/api/auth/callback/google',
    );
  });
});
