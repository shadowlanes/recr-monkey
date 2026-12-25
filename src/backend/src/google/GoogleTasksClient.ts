import type { GoogleSettings } from '../config/AppConfig.ts';

const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
const TIMEOUT_MS = 15_000;

/** Google no longer lets us in: the user has to connect again. */
export class GoogleAccessLostError extends Error {}

/** Any other refusal, such as a task or list that is gone (404). */
export class GoogleApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface GoogleTask {
  id: string;
  title?: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  deleted?: boolean;
  webViewLink?: string;
}

export interface TaskFields {
  title?: string;
  notes?: string;
  /** YYYY-MM-DD: Google keeps no time. */
  date?: string;
  done?: boolean;
}

export interface GoogleGrant {
  accountId: string;
  email: string;
  refreshToken: string;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
  error?: string;
}

/** One connected account's task lists, with a short-lived access token. */
export interface TasksApi {
  findOrCreateList(title: string): Promise<string>;
  /** Every task, ticked and deleted ones too. */
  listTasks(listId: string): Promise<GoogleTask[]>;
  /** Google puts it on top of the list, or right after the task `after`. */
  createTask(listId: string, fields: TaskFields, after?: string): Promise<GoogleTask>;
  updateTask(listId: string, taskId: string, fields: TaskFields): Promise<void>;
  deleteTask(listId: string, taskId: string): Promise<void>;
}

/** The only code that talks to Google: consent, tokens, and the Tasks API. */
export class GoogleTasksClient {
  readonly #settings: GoogleSettings;
  readonly #redirectUri: string;
  readonly #fetch: typeof fetch;

  constructor(settings: GoogleSettings, redirectUri: string, fetcher: typeof fetch = globalThis.fetch) {
    this.#settings = settings;
    this.#redirectUri = redirectUri;
    this.#fetch = fetcher;
  }

  get configured(): boolean {
    return Boolean(this.#settings.clientId && this.#settings.clientSecret);
  }

  /** Where the user allows access. Offline access, with consent, is what yields a refresh token. */
  consentUrl(state: string, codeChallenge: string): string {
    const query = new URLSearchParams({
      client_id: this.#settings.clientId ?? '',
      redirect_uri: this.#redirectUri,
      response_type: 'code',
      scope: `openid email ${TASKS_SCOPE}`,
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return `${this.#settings.origins.accounts}/o/oauth2/v2/auth?${query}`;
  }

  /** Trades the consent code in. Null when the user left the Tasks permission unticked. */
  async exchange(code: string, codeVerifier: string): Promise<GoogleGrant | null> {
    const token = await this.#token({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier,
      redirect_uri: this.#redirectUri,
    });
    if (!token.scope?.split(' ').includes(TASKS_SCOPE)) return null;
    if (!token.refresh_token || !token.id_token) throw new Error('Google sent no refresh token');
    // Straight from Google over TLS, so its signature needs no check.
    const claims = JSON.parse(Buffer.from(token.id_token.split('.')[1], 'base64url').toString()) as {
      sub: string;
      email?: string;
    };
    return { accountId: claims.sub, email: claims.email ?? '', refreshToken: token.refresh_token };
  }

  async revoke(refreshToken: string): Promise<void> {
    const response = await this.#fetch(`${this.#settings.origins.oauth}/revoke`, {
      method: 'POST',
      body: new URLSearchParams({ token: refreshToken }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new GoogleApiError(response.status, `Google refused to revoke access (${response.status})`);
  }

  async open(refreshToken: string): Promise<TasksApi> {
    const { access_token } = await this.#token({ grant_type: 'refresh_token', refresh_token: refreshToken });
    if (!access_token) throw new Error('Google sent no access token');
    const call = <T>(method: string, path: string, body?: object) => this.#call<T>(access_token, method, path, body);
    const tasksPath = (listId: string, taskId = '') =>
      `/lists/${encodeURIComponent(listId)}/tasks${taskId && `/${encodeURIComponent(taskId)}`}`;

    return {
      findOrCreateList: async (title) => {
        const lists = await this.#pages<{ id: string; title: string }>(call, '/users/@me/lists', {});
        const existing = lists.find((list) => list.title === title);
        return (existing ?? (await call<{ id: string }>('POST', '/users/@me/lists', { title }))).id;
      },
      listTasks: (listId) =>
        this.#pages<GoogleTask>(call, tasksPath(listId), {
          showCompleted: 'true',
          // Tasks ticked in Google's own apps are hidden.
          showHidden: 'true',
          showDeleted: 'true',
        }),
      createTask: (listId, fields, after) =>
        call('POST', `${tasksPath(listId)}${after ? `?${new URLSearchParams({ previous: after })}` : ''}`, this.#body(fields)),
      updateTask: (listId, taskId, fields) => call('PATCH', tasksPath(listId, taskId), this.#body(fields)),
      deleteTask: (listId, taskId) => call('DELETE', tasksPath(listId, taskId)),
    };
  }

  #body({ title, notes, date, done }: TaskFields): object {
    return {
      title,
      notes,
      due: date && `${date}T00:00:00.000Z`,
      ...(done === undefined ? {} : done ? { status: 'completed' } : { status: 'needsAction', completed: null }),
    };
  }

  async #pages<T>(
    call: <R>(method: string, path: string) => Promise<R>,
    path: string,
    query: Record<string, string>,
  ): Promise<T[]> {
    const items: T[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ ...query, maxResults: '100', ...(pageToken ? { pageToken } : {}) });
      const page = await call<{ items?: T[]; nextPageToken?: string }>('GET', `${path}?${params}`);
      items.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }

  async #token(grant: Record<string, string>): Promise<TokenResponse> {
    const response = await this.#fetch(`${this.#settings.origins.oauth}/token`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: this.#settings.clientId ?? '',
        client_secret: this.#settings.clientSecret ?? '',
        ...grant,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => ({}))) as TokenResponse;
    if (response.ok) return body;
    if (body.error === 'invalid_grant') throw new GoogleAccessLostError('Google refused the saved access');
    throw new GoogleApiError(response.status, `Google token request failed: ${body.error ?? response.status}`);
  }

  async #call<T>(accessToken: string, method: string, path: string, body?: object): Promise<T> {
    const response = await this.#fetch(`${this.#settings.origins.tasks}/tasks/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    if (response.ok) return (text ? JSON.parse(text) : undefined) as T;
    // A 403 can also be a quota, or the API not being enabled: those pass.
    const noScope = response.status === 403 && /insufficientPermissions|SCOPE_INSUFFICIENT/.test(text);
    if (response.status === 401 || noScope) throw new GoogleAccessLostError('Google refused the access token');
    throw new GoogleApiError(response.status, `Google Tasks ${method} failed (${response.status}): ${text.slice(0, 300)}`);
  }
}
