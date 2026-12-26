import type pg from 'pg';
import type { ChargeTask, ChargeTaskFields, GoogleConnection } from '../domain/types.ts';

const CONNECTION = 'user_id, account_id, email, refresh_token, list_id, status, last_synced_at';
const TASK = 'id, user_id, payment_id, charge_date, kind, due_date, task_id, title, notes, url, state';

/** `lock` names whose lock it is. */
type LockedConnection = GoogleConnection & { lock: string };

/** google_connections and charge_tasks rows. Every query but `due` is scoped to one user. */
export class GoogleTasksRepository {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  async find(userId: string): Promise<GoogleConnection | null> {
    const { rows } = await this.#pool.query<GoogleConnection>(
      `SELECT ${CONNECTION} FROM google_connections WHERE user_id = $1`,
      [userId],
    );
    return rows[0] ?? null;
  }

  /** Connects, or connects again. Another Google account starts over: its tasks are its own. */
  async connect(userId: string, accountId: string, email: string, refreshToken: string): Promise<void> {
    await this.#pool.query('DELETE FROM google_connections WHERE user_id = $1 AND account_id <> $2', [
      userId,
      accountId,
    ]);
    await this.#pool.query(
      `INSERT INTO google_connections (user_id, account_id, email, refresh_token)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
         SET email = $3, refresh_token = $4, status = 'connected'`,
      [userId, accountId, email, refreshToken],
    );
  }

  /** Forgets the account and its tasks. */
  async disconnect(userId: string): Promise<void> {
    await this.#pool.query('DELETE FROM google_connections WHERE user_id = $1', [userId]);
  }

  async setStatus(userId: string, status: GoogleConnection['status']): Promise<void> {
    await this.#pool.query('UPDATE google_connections SET status = $2 WHERE user_id = $1', [userId, status]);
  }

  async setList(userId: string, listId: string): Promise<void> {
    await this.#pool.query('UPDATE google_connections SET list_id = $2 WHERE user_id = $1', [userId, listId]);
  }

  /** Takes the user's sync lock; null when not connected, or another process holds it. */
  async lock(userId: string): Promise<LockedConnection | null> {
    const { rows } = await this.#pool.query<LockedConnection>(
      `UPDATE google_connections
       SET locked_until = NOW() + INTERVAL '5 minutes', last_attempt_at = NOW()
       WHERE user_id = $1 AND status = 'connected' AND (locked_until IS NULL OR locked_until < NOW())
       RETURNING ${CONNECTION}, locked_until::text AS lock`,
      [userId],
    );
    return rows[0] ?? null;
  }

  /** Frees the lock, unless it ran out and another process has it now. */
  async unlock(userId: string, lock: string, synced: boolean): Promise<void> {
    await this.#pool.query(
      `UPDATE google_connections
       SET locked_until = CASE WHEN locked_until = $3::timestamptz THEN NULL ELSE locked_until END,
           last_synced_at = CASE WHEN $2 THEN NOW() ELSE last_synced_at END
       WHERE user_id = $1`,
      [userId, synced, lock],
    );
  }

  /** Users last synced over `hours` ago. One that just failed waits half an hour. */
  async due(hours: number): Promise<string[]> {
    const { rows } = await this.#pool.query<{ user_id: string }>(
      `SELECT user_id FROM google_connections
       WHERE status = 'connected'
         AND (last_synced_at IS NULL OR last_synced_at < NOW() - make_interval(hours => $1))
         AND (last_attempt_at IS NULL OR last_attempt_at < NOW() - INTERVAL '30 minutes')
       ORDER BY last_synced_at NULLS FIRST`,
      [hours],
    );
    return rows.map((row) => row.user_id);
  }

  async tasks(userId: string): Promise<ChargeTask[]> {
    const { rows } = await this.#pool.query<ChargeTask>(
      `SELECT ${TASK} FROM charge_tasks WHERE user_id = $1 ORDER BY charge_date`,
      [userId],
    );
    return rows;
  }

  async addTask(userId: string, task: ChargeTaskFields): Promise<void> {
    await this.#pool.query(
      `INSERT INTO charge_tasks
         (user_id, payment_id, charge_date, kind, due_date, task_id, title, notes, url, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        userId,
        task.payment_id,
        task.charge_date,
        task.kind,
        task.due_date,
        task.task_id,
        task.title,
        task.notes,
        task.url,
        task.state,
      ],
    );
  }

  /** Saves what a task was last told. */
  async saveTask(userId: string, task: ChargeTask): Promise<void> {
    await this.#pool.query(
      `UPDATE charge_tasks SET due_date = $3, title = $4, notes = $5, state = $6
       WHERE id = $1 AND user_id = $2`,
      [task.id, userId, task.due_date, task.title, task.notes, task.state],
    );
  }

  async removeTask(userId: string, id: string): Promise<void> {
    await this.#pool.query('DELETE FROM charge_tasks WHERE id = $1 AND user_id = $2', [id, userId]);
  }

  async clearTasks(userId: string): Promise<void> {
    await this.#pool.query('DELETE FROM charge_tasks WHERE user_id = $1', [userId]);
  }
}
