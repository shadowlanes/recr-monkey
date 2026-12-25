export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

import { BillAmount, PaymentSource, RecurringPayment } from '../types';
import { Rates } from './money';

export interface UserPreferences {
  display_currency: string;
}

// Personal API key for scripts and AI assistants. The secret itself is only
// returned once, by createApiKey.
export interface ApiKey {
  id: string;
  name: string;
  scope: 'read' | 'write';
  key_hint: string;
  last_used_at: string | null;
}

// An OAuth client (an AI assistant) asking for account access: the public
// fields better-auth's OAuth provider returns about it.
export interface OAuthClientInfo {
  client_name?: string;
}

// An assistant the user has allowed.
export interface OAuthConnection {
  client_id: string;
  name: string | null;
  connected_at: string;
}

// The Google account whose tasks mirror the charges the user pays.
export interface GoogleTasksStatus {
  // false: this server has no Google credentials.
  available: boolean;
  // lost: Google no longer lets recr in.
  connection: { email: string; status: 'connected' | 'lost'; last_synced_at: string | null } | null;
  // Charges with an open task.
  tasks: { payment_id: string; due_date: string; url: string | null }[];
}

// User type matching better-auth backend
export interface User {
  id: string;
  email: string;
  name?: string;
}

// Every app endpoint answers with a { data, error } envelope.
interface ApiResponse<T> {
  data: T | null;
  error: { message: string } | null;
}

// Better-auth response types
interface AuthResponse {
  user: User;
}

// Local-dev hack: when set, email sign-in/up go through the backend's dev-login
// (accepts any credentials). Backend must have DEV_AUTH_BYPASS=true.
const DEV_AUTH = process.env.NEXT_PUBLIC_DEV_AUTH === 'true';

// Cached signed-in user, used only when the server can't be reached.
const USER_KEY = 'auth_user';

const storage = {
  getUser: (): User | null => {
    if (typeof window === 'undefined') return null;
    const data = localStorage.getItem(USER_KEY);
    return data ? JSON.parse(data) : null;
  },
  setUser: (user: User | null) => {
    if (typeof window === 'undefined') return;
    if (user) {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_KEY);
    }
  },
};

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  // Cookies are sent by default; public endpoints can opt out.
  credentials?: RequestCredentials;
}

async function send(path: string, { method = 'GET', body, credentials = 'include' }: RequestOptions) {
  return fetch(`${API_URL}${path}`, {
    method,
    credentials,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    // The browser's own words ("Failed to fetch") help nobody.
    throw new Error('Could not reach recr. Check your connection and try again.');
  });
}

// Parses a body without trusting it to be JSON: a proxy error page or an
// empty 502 must surface as a readable error, not a JSON SyntaxError.
async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

// Calls an app endpoint and unwraps its envelope. Throws the server's message
// on error, or `fallback` when the response isn't an envelope at all.
async function request<T>(path: string, fallback: string, options: RequestOptions = {}): Promise<T | null> {
  const response = await send(path, options);
  const result = (await readJson(response)) as ApiResponse<T> | null;
  if (result?.error) throw new Error(result.error.message);
  if (!response.ok || !result || !('data' in result)) {
    throw new Error(`${fallback} (HTTP ${response.status})`);
  }
  return result.data;
}

async function requireData<T>(path: string, fallback: string, options?: RequestOptions): Promise<T> {
  const data = await request<T>(path, fallback, options);
  if (data === null || data === undefined) throw new Error(fallback);
  return data;
}

async function list<T>(path: string, fallback: string): Promise<T[]> {
  return (await request<T[]>(path, fallback)) ?? [];
}

// Create/update endpoints return the saved row wrapped in a one-item array.
async function saved<T>(path: string, fallback: string, options: RequestOptions): Promise<T> {
  const [row] = await requireData<T[]>(path, fallback, options);
  if (!row) throw new Error(fallback);
  return row;
}

// Better-auth endpoints don't use the envelope: errors are { message }.
async function authRequest<T>(path: string, fallback: string, options: RequestOptions): Promise<T> {
  const response = await send(path, options);
  const result = (await readJson(response)) as (T & { message?: string }) | null;
  if (!response.ok || !result) throw new Error(result?.message || fallback);
  return result;
}

export type SourceInput = Omit<PaymentSource, 'id'>;
// end_date left out, the saved one is kept; null resumes an ended payment.
export type PaymentInput = Omit<RecurringPayment, 'id' | 'pay_since'>;
export type BillInput = { payment_id: string; amount: number; due_date: string };

export const api = {
  // Auth (better-auth)
  async signUp(email: string, password: string, name: string): Promise<{ user: User }> {
    const path = `/api/auth/${DEV_AUTH ? 'dev-login' : 'sign-up/email'}`;
    const { user } = await authRequest<AuthResponse>(path, 'Failed to sign up', {
      method: 'POST',
      // The server wants a name; the form does not.
      body: { email, password, name: name.trim() || email.split('@')[0] },
    });
    storage.setUser(user);
    return { user };
  },

  async signIn(email: string, password: string): Promise<{ user: User }> {
    const path = `/api/auth/${DEV_AUTH ? 'dev-login' : 'sign-in/email'}`;
    const { user } = await authRequest<AuthResponse>(path, 'Failed to sign in', {
      method: 'POST',
      body: { email, password },
    });
    storage.setUser(user);
    return { user };
  },

  // Returns a provider URL to redirect to. errorCallbackURL gets an ?error= code.
  async signInWithGoogle(callbackURL: string, errorCallbackURL: string): Promise<string> {
    const unavailable = 'Google sign-in is not available';
    const { url } = await authRequest<{ url?: string }>('/api/auth/sign-in/social', unavailable, {
      method: 'POST',
      body: { provider: 'google', callbackURL, errorCallbackURL },
    });
    if (!url) throw new Error(unavailable);
    return url;
  },

  async signOut(): Promise<void> {
    await authRequest('/api/auth/sign-out', 'Signing out failed. Try again.', { method: 'POST', body: {} });
    storage.setUser(null);
  },

  async getUser(): Promise<User | null> {
    // The server session is the source of truth. The cached user is only a
    // fallback when the server is unreachable or failing; a stale cache must never make
    // the app look signed-in while the session cookie is gone or invalid.
    let response: Response;
    try {
      response = await send('/api/auth/get-session', {});
    } catch (error) {
      console.error('Error fetching user session:', error);
      return storage.getUser();
    }
    if (response.status >= 500) return storage.getUser();
    const result = (await readJson(response)) as { user?: User } | null;
    const user = response.ok ? result?.user ?? null : null;
    storage.setUser(user);
    return user;
  },

  // Payment sources
  getPaymentSources: () => list<PaymentSource>('/api/payment-sources', 'Failed to load payment sources'),

  createPaymentSource: (source: SourceInput) =>
    saved<PaymentSource>('/api/payment-sources', 'Failed to create payment source', {
      method: 'POST',
      body: source,
    }),

  updatePaymentSource: (id: string, source: SourceInput) =>
    saved<PaymentSource>(`/api/payment-sources/${id}`, 'Failed to update payment source', {
      method: 'PUT',
      body: source,
    }),

  async deletePaymentSource(id: string): Promise<void> {
    await request(`/api/payment-sources/${id}`, 'Failed to delete payment source', { method: 'DELETE' });
  },

  // Recurring payments
  getRecurringPayments: () =>
    list<RecurringPayment>('/api/recurring-payments', 'Failed to load subscriptions'),

  createRecurringPayment: (payment: PaymentInput) =>
    saved<RecurringPayment>('/api/recurring-payments', 'Failed to create subscription', {
      method: 'POST',
      body: payment,
    }),

  // Only the fields that changed: this page's copy of the others can be old.
  updateRecurringPayment: (id: string, changes: Partial<PaymentInput>) =>
    saved<RecurringPayment>(`/api/recurring-payments/${id}`, 'Failed to update subscription', {
      method: 'PATCH',
      body: changes,
    }),

  async deleteRecurringPayment(id: string): Promise<void> {
    await request(`/api/recurring-payments/${id}`, 'Failed to delete subscription', { method: 'DELETE' });
  },

  // Posted bills and fixed payments' recorded charges, newest first. Posting or
  // deleting one also returns the payment, its amount synced to the latest bill.
  getBills: () => list<BillAmount>('/api/bills', 'Failed to load bills'),

  // paid: false keeps it due (only for a payment made by hand).
  postBill: (bill: BillInput & { paid?: boolean }) =>
    requireData<{ bill: BillAmount; subscription: RecurringPayment }>('/api/bills', 'Failed to post bill', {
      method: 'POST',
      body: bill,
    }),

  // Marks a charge paid, recording it first if needed.
  payBill: (bill: BillInput) =>
    requireData<{ bill: BillAmount; subscription: RecurringPayment }>('/api/bills/pay', 'Failed to mark paid', {
      method: 'POST',
      body: bill,
    }),

  // Takes "paid" back; bill is null when that charge is unrecorded again.
  undoPaid: (id: string) =>
    requireData<{ bill: BillAmount | null; subscription: RecurringPayment | null }>(
      `/api/bills/${id}`,
      'Failed to undo',
      { method: 'PUT', body: { paid: false } },
    ),

  // Corrects or confirms a posted bill.
  setBillAmount: (id: string, amount: number) =>
    requireData<{ bill: BillAmount; subscription: RecurringPayment }>(
      `/api/bills/${id}/amount`,
      'Failed to update bill',
      { method: 'PUT', body: { amount } },
    ),

  deleteBill: (id: string) =>
    requireData<{ subscription: RecurringPayment | null }>(`/api/bills/${id}`, 'Failed to delete bill', {
      method: 'DELETE',
    }),

  // Exchange rates (USD-based, cached server-side; public, so no cookies)
  getRates: () => requireData<Rates>('/api/rates', 'Failed to load exchange rates', { credentials: 'omit' }),

  // User preferences
  getPreferences: () => requireData<UserPreferences>('/api/preferences', 'Failed to load preferences'),

  updatePreferences: (prefs: { display_currency: string }) =>
    requireData<UserPreferences>('/api/preferences', 'Failed to update preferences', {
      method: 'PUT',
      body: prefs,
    }),

  // API keys (session-only on the backend). The secret is returned only here.
  listApiKeys: () => list<ApiKey>('/api/api-keys', 'Failed to load API keys'),

  createApiKey: (name: string, scope: ApiKey['scope']) =>
    requireData<ApiKey & { key: string }>('/api/api-keys', 'Failed to create API key', {
      method: 'POST',
      body: { name, scope },
    }),

  async revokeApiKey(id: string): Promise<void> {
    await request(`/api/api-keys/${id}`, 'Failed to revoke API key', { method: 'DELETE' });
  },

  // OAuth consent (better-auth's OAuth provider). The provider sends the user
  // to /authorize with a signed query; it is passed back as-is.
  async getOAuthClient(clientId: string): Promise<OAuthClientInfo> {
    const response = await send(`/api/auth/oauth2/public-client?${new URLSearchParams({ client_id: clientId })}`, {});
    const info = (await readJson(response)) as OAuthClientInfo | null;
    if (response.ok && info) return info;
    throw new Error(
      response.status >= 500 ? 'Something went wrong on our side. Try again.' : 'This application is not recognised.',
    );
  },

  // Allow or deny. Returns where to send the browser next: the assistant's
  // redirect URI, with a code or with error=access_denied.
  async answerOAuthConsent(oauthQuery: string, accept: boolean): Promise<string> {
    const { url } = await authRequest<{ url?: string }>('/api/auth/oauth2/consent', 'Failed to record consent', {
      method: 'POST',
      body: { accept, oauth_query: oauthQuery },
    });
    if (!url) throw new Error('Failed to record consent');
    return url;
  },

  // Google Tasks (session-only on the backend)
  getGoogleTasks: () => requireData<GoogleTasksStatus>('/api/google-tasks', 'Failed to load Google Tasks'),

  // Returns Google's consent page; it comes back to Settings.
  connectGoogleTasks: async () =>
    (
      await requireData<{ url: string }>('/api/google-tasks/connect', 'Failed to connect Google Tasks', {
        method: 'POST',
      })
    ).url,

  // changed: a task changed something in recr, so reload it.
  syncGoogleTasks: () =>
    requireData<{ changed: boolean; status: GoogleTasksStatus }>('/api/google-tasks/sync', 'Failed to sync Google Tasks', {
      method: 'POST',
    }),

  async disconnectGoogleTasks(): Promise<void> {
    await request('/api/google-tasks', 'Failed to disconnect Google Tasks', { method: 'DELETE' });
  },

  // Connected assistants (session-only on the backend)
  listOAuthConnections: () => list<OAuthConnection>('/api/oauth/connections', 'Failed to load connections'),

  async revokeOAuthConnection(clientId: string): Promise<void> {
    await request(`/api/oauth/connections/${encodeURIComponent(clientId)}`, 'Failed to disconnect', {
      method: 'DELETE',
    });
  },
};
