import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { OAuthRepository } from '../db/OAuthRepository.ts';
import type { ApiKeyService } from '../services/ApiKeyService.ts';
import type { Auth } from './AuthFactory.ts';
import type { OAuthTokenVerifier } from './OAuthTokenVerifier.ts';
import { PrincipalResolver } from './PrincipalResolver.ts';

describe('PrincipalResolver', () => {
  let sessionUser: string | null;
  let consented: boolean;
  let resolver: PrincipalResolver;

  beforeEach(() => {
    sessionUser = 'cookie-user';
    consented = true;
    const auth = {
      api: { getSession: async () => (sessionUser ? { user: { id: sessionUser } } : null) },
    };
    const apiKeys = {
      verify: async (key: string) =>
        key === 'recr_read' ? { userId: 'key-user', scope: 'read' }
        : key === 'recr_write' ? { userId: 'key-user', scope: 'write' }
        : null,
    };
    const tokens = {
      verify: async (token: string) =>
        token === 'good-oauth-token' ? { userId: 'oauth-user', clientId: 'claude' } : null,
    };
    const oauth = {
      hasConsent: async (userId: string, clientId: string) =>
        consented && userId === 'oauth-user' && clientId === 'claude',
    };
    resolver = new PrincipalResolver(
      auth as unknown as Auth,
      apiKeys as unknown as ApiKeyService,
      tokens as unknown as OAuthTokenVerifier,
      oauth as unknown as OAuthRepository,
    );
  });

  it('uses the session cookie when there is no Authorization header', async () => {
    assert.deepEqual(await resolver.resolve({ cookie: 'x' }), {
      userId: 'cookie-user',
      via: 'session',
      canWrite: true,
    });
    sessionUser = null;
    assert.equal(await resolver.resolve({}), null);
  });

  it('resolves API keys with their scope', async () => {
    assert.deepEqual(await resolver.resolve({ authorization: 'Bearer recr_read' }), {
      userId: 'key-user',
      via: 'api_key',
      canWrite: false,
    });
    assert.equal((await resolver.resolve({ authorization: 'bearer   recr_write ' }))?.canWrite, true);
  });

  it('resolves a valid OAuth token while consent stands', async () => {
    assert.deepEqual(await resolver.resolve({ authorization: 'Bearer good-oauth-token' }), {
      userId: 'oauth-user',
      via: 'oauth',
      canWrite: true,
    });
  });

  it('refuses a still-valid OAuth token once the assistant is disconnected', async () => {
    consented = false;
    assert.equal(await resolver.resolve({ authorization: 'Bearer good-oauth-token' }), null);
  });

  it('never falls back to the cookie when a bearer credential fails', async () => {
    for (const authorization of ['Bearer recr_unknown', 'Bearer bad-oauth-token', 'Bearer ', 'Basic abc']) {
      assert.equal(await resolver.resolve({ authorization, cookie: 'valid-session' }), null, authorization);
    }
  });
});
