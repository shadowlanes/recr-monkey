import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GoogleAccessLostError, GoogleApiError, GoogleTasksClient } from './GoogleTasksClient.ts';
import { TokenCipher } from './TokenCipher.ts';

const SCOPE = 'https://www.googleapis.com/auth/tasks';
const idToken = `x.${Buffer.from(JSON.stringify({ sub: '42', email: 'me@example.com' })).toString('base64url')}.x`;

/** A client whose requests get these answers, in order; they are kept in `requests`. */
function client(...answers: [status: number, body: unknown][]) {
  const requests: { method: string; url: string; body: string }[] = [];
  const google = new GoogleTasksClient(
    {
      clientId: 'id',
      clientSecret: 'secret',
      origins: { accounts: 'https://accounts.test', oauth: 'https://oauth.test', tasks: 'https://tasks.test' },
    },
    'https://api.test/callback',
    (async (url: string, init: RequestInit = {}) => {
      requests.push({ method: init.method ?? 'GET', url, body: String(init.body ?? '') });
      const [status, body] = answers.shift()!;
      return new Response(status === 204 ? null : JSON.stringify(body), { status });
    }) as typeof fetch,
  );
  return { google, requests };
}

describe('GoogleTasksClient', () => {
  it('asks for offline access to Tasks', () => {
    const { searchParams } = new URL(client().google.consentUrl('state', 'challenge'));
    assert.equal(searchParams.get('scope'), `openid email ${SCOPE}`);
    assert.equal(searchParams.get('access_type'), 'offline');
    assert.equal(searchParams.get('redirect_uri'), 'https://api.test/callback');
  });

  it('trades the code in, and notices a permission left unticked', async () => {
    const tokens = { refresh_token: 'r', id_token: idToken };
    const { google, requests } = client([200, { ...tokens, scope: `openid ${SCOPE}` }], [200, { ...tokens, scope: 'openid' }]);
    assert.deepEqual(await google.exchange('code', 'verifier'), { accountId: '42', email: 'me@example.com', refreshToken: 'r' });
    assert.match(requests[0].body, /code_verifier=verifier/);
    assert.equal(await google.exchange('code', 'verifier'), null);
  });

  it('reads every page, hidden and deleted tasks included', async () => {
    const { google, requests } = client(
      [200, { access_token: 'a' }],
      [200, { items: [{ id: '1' }], nextPageToken: 'next' }],
      [200, { items: [{ id: '2' }] }],
    );
    const tasks = await (await google.open('r')).listTasks('list');
    assert.deepEqual(tasks.map((task) => task.id), ['1', '2']);
    assert.match(requests[1].url, /showCompleted=true&showHidden=true&showDeleted=true/);
    assert.match(requests[2].url, /pageToken=next/);
  });

  it('sends dates as Google wants them, and only what changes', async () => {
    const { google, requests } = client([200, { access_token: 'a' }], [200, {}], [200, {}], [204, null]);
    const api = await google.open('r');
    await api.updateTask('list', 'task', { date: '2027-02-15' });
    await api.updateTask('list', 'task', { done: false });
    await api.deleteTask('list', 'task');
    assert.deepEqual(JSON.parse(requests[1].body), { due: '2027-02-15T00:00:00.000Z' });
    assert.deepEqual(JSON.parse(requests[2].body), { status: 'needsAction', completed: null });
    assert.deepEqual([requests[3].method, requests[3].url], ['DELETE', 'https://tasks.test/tasks/v1/lists/list/tasks/task']);
  });

  it('tells lost access from a passing failure', async () => {
    await assert.rejects(client([400, { error: 'invalid_grant' }]).google.open('r'), GoogleAccessLostError);
    await assert.rejects(client([503, {}]).google.open('r'), GoogleApiError);
    const call = async (status: number, body: unknown) =>
      (await client([200, { access_token: 'a' }], [status, body]).google.open('r')).listTasks('list');
    await assert.rejects(call(401, {}), GoogleAccessLostError);
    await assert.rejects(call(403, { error: { errors: [{ reason: 'insufficientPermissions' }] } }), GoogleAccessLostError);
    await assert.rejects(call(403, { error: { errors: [{ reason: 'rateLimitExceeded' }] } }), GoogleApiError);
  });
});

describe('TokenCipher', () => {
  it('opens only what it sealed, unchanged and for the same purpose', () => {
    const cipher = new TokenCipher('secret', 'a');
    const sealed = cipher.seal('token');
    assert.notEqual(sealed, cipher.seal('token'));
    assert.equal(cipher.open(sealed), 'token');
    assert.equal(cipher.open(`${sealed.slice(0, -1)}${sealed.endsWith('A') ? 'B' : 'A'}`), null);
    assert.equal(cipher.open(''), null);
    assert.equal(new TokenCipher('secret', 'b').open(sealed), null);
    assert.equal(new TokenCipher('other', 'a').open(sealed), null);
  });
});
