import { createHash, randomBytes } from 'node:crypto';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { GoogleTasksRepository } from '../db/GoogleTasksRepository.ts';
import { GoogleAccessLostError, type GoogleTasksClient } from '../google/GoogleTasksClient.ts';
import type { TokenCipher } from '../google/TokenCipher.ts';
import { ServiceError } from './ServiceError.ts';
import type { TaskSync } from './TaskSync.ts';

const CONSENT_MINUTES = 15;
const SYNC_EVERY_HOURS = 6;

/** What a trip to Google's consent screen has to bring back. */
const consentState = z.object({ userId: z.string(), verifier: z.string(), expires: z.number() });

export type ConnectResult = 'connected' | 'cancelled' | 'missing' | 'failed';

export interface GoogleTasksStatus {
  /** False when this server has no Google credentials. */
  available: boolean;
  connection: { email: string; status: 'connected' | 'lost'; last_synced_at: string | null } | null;
  /** The charges with an open task. */
  tasks: { payment_id: string; due_date: string; url: string | null }[];
}

/**
 * A user's Google Tasks connection: connecting, disconnecting, and when the
 * sync (TaskSync) runs. Work for one user runs one at a time.
 */
export class GoogleTasksService {
  readonly #repository: GoogleTasksRepository;
  readonly #client: GoogleTasksClient;
  readonly #sync: TaskSync;
  readonly #tokens: TokenCipher;
  readonly #states: TokenCipher;
  readonly #logger: Logger;
  /** The last job of each user, and the sync waiting to start. */
  readonly #jobs = new Map<string, Promise<unknown>>();
  readonly #waiting = new Map<string, Promise<boolean>>();

  constructor(
    repository: GoogleTasksRepository,
    client: GoogleTasksClient,
    sync: TaskSync,
    tokens: TokenCipher,
    states: TokenCipher,
    logger: Logger,
  ) {
    this.#repository = repository;
    this.#client = client;
    this.#sync = sync;
    this.#tokens = tokens;
    this.#states = states;
    this.#logger = logger;
  }

  async status(userId: string): Promise<GoogleTasksStatus> {
    const connection = await this.#repository.find(userId);
    const tasks = connection?.status === 'connected' ? await this.#repository.tasks(userId) : [];
    return {
      available: this.#client.configured,
      connection: connection && {
        email: connection.email,
        status: connection.status,
        last_synced_at: connection.last_synced_at,
      },
      tasks: tasks
        .filter((task) => task.state === 'open' && task.kind === 'charge')
        .map(({ payment_id, due_date, url }) => ({ payment_id, due_date, url })),
    };
  }

  /** The Google page to send the browser to. */
  consentUrl(userId: string): string {
    if (!this.#client.configured) throw new ServiceError(400, 'Google Tasks is not set up on this server');
    const verifier = randomBytes(32).toString('base64url');
    const expires = Date.now() + CONSENT_MINUTES * 60_000;
    return this.#client.consentUrl(
      this.#states.seal(JSON.stringify({ userId, verifier, expires })),
      createHash('sha256').update(verifier).digest('base64url'),
    );
  }

  /**
   * Back from Google. The state proves this user started it: without that,
   * someone else's link could attach their Google account here.
   */
  async connect(userId: string, query: { code: string; state: string; error: string }): Promise<ConnectResult> {
    const opened = this.#states.open(query.state);
    const state = opened === null ? null : consentState.parse(JSON.parse(opened));
    if (!state || state.userId !== userId || state.expires < Date.now()) return 'failed';
    if (query.error) return 'cancelled';
    const grant = await this.#client.exchange(query.code, state.verifier);
    if (!grant) return 'missing';
    await this.#enqueue(userId, () =>
      this.#repository.connect(userId, grant.accountId, grant.email, this.#tokens.seal(grant.refreshToken)),
    );
    return 'connected';
  }

  /** Removes the open tasks and the access. recr's own data stays. */
  disconnect(userId: string): Promise<void> {
    return this.#enqueue(userId, async () => {
      const connection = await this.#repository.find(userId);
      if (!connection) return;
      const refreshToken = this.#tokens.open(connection.refresh_token);
      if (refreshToken) {
        // Whatever Google answers, the user gets disconnected.
        const failed = (error: unknown) =>
          this.#logger.warn({ err: error, userId }, 'Cleaning up Google Tasks failed');
        await this.#client
          .open(refreshToken)
          .then((google) => this.#sync.close(connection, google))
          .catch(failed);
        await this.#client.revoke(refreshToken).catch(failed);
      }
      await this.#repository.disconnect(userId);
    });
  }

  /** Syncs now, or right after the sync already running. Resolves to whether recr changed. */
  sync(userId: string): Promise<boolean> {
    const waiting = this.#waiting.get(userId);
    if (waiting) return waiting;
    const job = this.#enqueue(userId, () => {
      this.#waiting.delete(userId);
      return this.#run(userId);
    });
    this.#waiting.set(userId, job);
    return job;
  }

  /** Something changed in recr: passes it on, without making the caller wait. */
  changed(userId: string): void {
    void this.#syncUnasked(userId);
  }

  /** Syncs everyone whose last sync is 6 hours old. */
  async syncDue(): Promise<void> {
    for (const userId of await this.#repository.due(SYNC_EVERY_HOURS)) {
      await this.#syncUnasked(userId);
    }
  }

  /** A sync nobody waits for: what goes wrong is only logged. */
  async #syncUnasked(userId: string): Promise<void> {
    try {
      await this.sync(userId);
    } catch (error) {
      // A ServiceError is another sync still running: the next one makes up for it.
      this.#logger[error instanceof ServiceError ? 'warn' : 'error']({ err: error, userId }, 'Google Tasks sync failed');
    }
  }

  async #run(userId: string): Promise<boolean> {
    const connection = await this.#repository.lock(userId);
    if (!connection) {
      if ((await this.#repository.find(userId))?.status !== 'connected') return false;
      throw new ServiceError(409, 'A sync is already running. Try again in a few minutes.');
    }
    let synced = false;
    try {
      const refreshToken = this.#tokens.open(connection.refresh_token);
      if (!refreshToken) throw new GoogleAccessLostError('The saved access cannot be read');
      const changed = await this.#sync.run(connection, await this.#client.open(refreshToken));
      synced = true;
      return changed;
    } catch (error) {
      if (!(error instanceof GoogleAccessLostError)) throw error;
      this.#logger.warn({ err: error, userId }, 'Google access lost: the user has to connect again');
      await this.#repository.setStatus(userId, 'lost');
      return false;
    } finally {
      await this.#repository.unlock(userId, connection.lock, synced);
    }
  }

  #enqueue<T>(userId: string, work: () => Promise<T>): Promise<T> {
    const before = this.#jobs.get(userId) ?? Promise.resolve();
    const job = before.then(work, work);
    this.#jobs.set(userId, job);
    const done = () => {
      if (this.#jobs.get(userId) === job) this.#jobs.delete(userId);
    };
    job.then(done, done);
    return job;
  }
}
