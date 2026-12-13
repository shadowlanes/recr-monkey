import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { ApiKeyService } from '../services/ApiKeyService.ts';
import type { Auth } from './AuthFactory.ts';
import { PrincipalResolver } from './PrincipalResolver.ts';

const HOUR = 60 * 60 * 1000;

describe('PrincipalResolver', () => {
  let sessionUser: string | null;
  let oauthRow: { userId: string; accessTokenExpiresAt: Date } | null;
  let resolver: PrincipalResolver;

  beforeEach(() => {
    sessionUser = 'cookie-user';
    oauthRow = { userId: 'oauth-user', accessTokenExpiresAt: new Date(Date.now() + HOUR) };
    const auth = {
      api: {
        getSession: async () => (sessionUser ? { user: { id: sessionUser } } : null),
        getMcpSession: async ({ headers }: { headers: Headers }) =>
          headers.get('authorization') === 'Bearer good-oauth-token' ? oauthRow : null,
      },
    };
    const apiKeys = {
      verify: async (key: string) =>
        key === 'recr_read' ? { userId: 'key-user', scope: 'read' }
        : key === 'recr_write' ? { userId: 'key-user', scope: 'write' }
        : null,
    };
    resolver = new PrincipalResolver(auth as unknown as Auth, apiKeys as unknown as ApiKeyService);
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

  it('resolves a live OAuth token and refuses an expired one', async () => {
    assert.deepEqual(await resolver.resolve({ authorization: 'Bearer good-oauth-token' }), {
      userId: 'oauth-user',
      via: 'oauth',
      canWrite: true,
    });
    oauthRow = { userId: 'oauth-user', accessTokenExpiresAt: new Date(Date.now() - 1) };
    assert.equal(await resolver.resolve({ authorization: 'Bearer good-oauth-token' }), null);
  });

  it('never falls back to the cookie when a bearer credential fails', async () => {
    for (const authorization of ['Bearer recr_unknown', 'Bearer bad-oauth-token', 'Bearer ', 'Basic abc']) {
      assert.equal(await resolver.resolve({ authorization, cookie: 'valid-session' }), null, authorization);
    }
  });
});
