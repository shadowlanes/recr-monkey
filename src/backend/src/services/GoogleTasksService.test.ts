import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { GoogleTasksRepository } from '../db/GoogleTasksRepository.ts';
import { GoogleAccessLostError, type GoogleTasksClient, type TasksApi } from '../google/GoogleTasksClient.ts';
import { TokenCipher } from '../google/TokenCipher.ts';
import { LogRecorder } from '../logging/testing/LogRecorder.ts';
import { GoogleTasksService } from './GoogleTasksService.ts';
import type { TaskSync } from './TaskSync.ts';
import { MemoryGoogleTasks } from './testing/MemoryRepositories.ts';

const USER = 'user-1';
const tokens = new TokenCipher('secret', 'tokens');

describe('GoogleTasksService', () => {
  let repository: MemoryGoogleTasks;
  let calls: string[];
  let service: GoogleTasksService;
  let log: LogRecorder;
  let grant: { accountId: string; email: string; refreshToken: string } | null;
  let run: () => Promise<boolean>;
  let open: (token: string) => Promise<TasksApi>;

  const state = () => new URL(service.consentUrl(USER)).searchParams.get('state')!;
  const back = (query: object, userId = USER) =>
    service.connect(userId, { code: 'code', state: state(), error: '', ...query });

  beforeEach(() => {
    log = new LogRecorder();
    repository = new MemoryGoogleTasks();
    calls = [];
    grant = { accountId: 'a1', email: 'me@example.com', refreshToken: 'refresh' };
    run = async () => false;
    open = async (token) => {
      calls.push(`open ${token}`);
      return {} as TasksApi;
    };
    service = new GoogleTasksService(
      repository as unknown as GoogleTasksRepository,
      {
        configured: true,
        consentUrl: (state: string, challenge: string) => `https://google.test/?${new URLSearchParams({ state, challenge })}`,
        exchange: async () => grant,
        open: (token: string) => open(token),
        revoke: async (token: string) => void calls.push(`revoke ${token}`),
      } as unknown as GoogleTasksClient,
      {
        run: () => {
          calls.push('sync');
          return run();
        },
        close: async () => void calls.push('close'),
      } as unknown as TaskSync,
      tokens,
      new TokenCipher('secret', 'states'),
      log.logger,
    );
  });
  afterEach(() => mock.restoreAll());

  it('connects, and keeps the token encrypted', async () => {
    assert.equal(await back({}), 'connected');
    const saved = repository.connection!.refresh_token;
    assert.doesNotMatch(saved, /refresh/);
    assert.equal(tokens.open(saved), 'refresh');
    assert.deepEqual((await service.status(USER)).connection, {
      email: 'me@example.com', status: 'connected', last_synced_at: null,
    });
  });

  it('refuses a state that is made up, expired, or of another user', async () => {
    assert.equal(await back({ state: 'nonsense' }), 'failed');
    assert.equal(await back({}, 'user-2'), 'failed');
    const old = state();
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 16 * 60_000 });
    assert.equal(await back({ state: old }), 'failed');
    mock.timers.reset();
    assert.equal(repository.connection, null);
  });

  it('tells a cancelled consent from one without the Tasks permission', async () => {
    assert.equal(await back({ error: 'access_denied', code: '' }), 'cancelled');
    grant = null;
    assert.equal(await back({}), 'missing');
    assert.equal(repository.connection, null);
  });

  it('marks the connection lost when Google refuses, and syncs again after a reconnect', async () => {
    await back({});
    const works = open;
    open = async () => {
      throw new GoogleAccessLostError('gone');
    };
    assert.equal(await service.sync(USER), false);
    assert.equal((await service.status(USER)).connection?.status, 'lost');
    assert.deepEqual(log.lines.map(({ level, userId }) => [level, userId]), [['warn', USER]]);
    open = works;
    await service.sync(USER);
    assert.deepEqual(calls, []);
    await back({});
    await service.sync(USER);
    assert.deepEqual(calls, ['open refresh', 'sync']);
  });

  it('a token sealed with an old secret counts as lost', async () => {
    await back({});
    repository.connection!.refresh_token = new TokenCipher('old', 'tokens').seal('refresh');
    await service.sync(USER);
    assert.equal(repository.connection!.status, 'lost');
  });

  it('a passing failure keeps the connection, and frees the lock', async () => {
    await back({});
    run = async () => {
      throw new Error('Google is down');
    };
    await assert.rejects(service.sync(USER), /down/);
    assert.equal(repository.connection!.status, 'connected');
    assert.equal(repository.connection!.last_synced_at, null);
    run = async () => true;
    assert.equal(await service.sync(USER), true);
    assert.notEqual(repository.connection!.last_synced_at, null);
  });

  it('runs one sync at a time, and folds those asked for meanwhile into one', async () => {
    await back({});
    let running = 0;
    run = async () => {
      running += 1;
      assert.equal(running, 1);
      await new Promise((resolve) => setImmediate(resolve));
      running -= 1;
      return false;
    };
    const first = service.sync(USER);
    await new Promise((resolve) => setImmediate(resolve));
    await Promise.all([first, service.sync(USER), service.sync(USER), service.sync(USER)]);
    assert.equal(calls.filter((call) => call === 'sync').length, 2);
  });

  it('disconnects, cleaning up first, even when Google does not answer', async () => {
    await back({});
    await service.disconnect(USER);
    assert.deepEqual(calls, ['open refresh', 'close', 'revoke refresh']);
    assert.deepEqual((await service.status(USER)).connection, null);

    await back({});
    open = async () => {
      throw new Error('Google is down');
    };
    calls.length = 0;
    await service.disconnect(USER);
    // The access is still taken back.
    assert.deepEqual(calls, ['revoke refresh']);
    assert.equal(repository.connection, null);
  });

  it('says so when another process is syncing', async () => {
    await back({});
    repository.locked = true;
    await assert.rejects(service.sync(USER), /already running/);
    assert.deepEqual(calls, []);
  });

  it('the timed check goes on after a failure', async () => {
    await back({});
    run = async () => {
      throw new Error('Google is down');
    };
    await service.syncDue();
    assert.equal(calls.at(-1), 'sync');
    assert.deepEqual(log.lines.map(({ level, userId, err }) => [level, userId, err.message]), [
      ['error', USER, 'Google is down'],
    ]);
  });
});
