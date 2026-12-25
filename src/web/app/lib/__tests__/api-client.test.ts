import { api, API_URL } from '../api-client';

type Reply = { status?: number; body?: unknown; raw?: string };

// Each call to fetch takes the next reply; the request is recorded.
function mockFetch(...replies: Reply[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body, raw } = replies.shift() ?? {};
    return new Response(raw ?? JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return calls;
}

const envelope = (data: unknown, error: string | null = null) => ({
  data,
  error: error ? { message: error } : null,
});

describe('api client: envelope endpoints', () => {
  it('returns list data and sends cookies', async () => {
    const calls = mockFetch({ body: envelope([{ id: 's1' }]) });
    await expect(api.getPaymentSources()).resolves.toEqual([{ id: 's1' }]);
    expect(calls[0].url).toBe(`${API_URL}/api/payment-sources`);
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].init.method).toBe('GET');
  });

  it('treats a null list as empty', async () => {
    mockFetch({ body: envelope(null) });
    await expect(api.getRecurringPayments()).resolves.toEqual([]);
  });

  it('throws the server message from the envelope', async () => {
    mockFetch({ status: 400, body: envelope(null, 'name: is required') });
    await expect(api.getPaymentSources()).rejects.toThrow('name: is required');
  });

  it('turns a non-JSON error page into a readable error', async () => {
    mockFetch({ status: 502, raw: '<html>Bad gateway</html>' });
    await expect(api.getPaymentSources()).rejects.toThrow(
      'Failed to load payment sources (HTTP 502)',
    );
  });

  it('rejects a non-envelope JSON body', async () => {
    mockFetch({ status: 404, body: { message: 'Application not found' } });
    await expect(api.getPreferences()).rejects.toThrow('Failed to load preferences (HTTP 404)');
  });

  it('unwraps the one-row array from create, sending JSON', async () => {
    const calls = mockFetch({ body: envelope([{ id: 'p1', name: 'Netflix' }]) });
    const payment = {
      name: 'Netflix',
      amount: 649,
      currency: 'INR',
      frequency: 'monthly' as const,
      payment_source_id: null,
      start_date: '2026-12-10',
      category: null,
      kind: 'subscription' as const,
      amount_type: 'fixed' as const,
      autopay: true,
    };
    await expect(api.createRecurringPayment(payment)).resolves.toEqual({ id: 'p1', name: 'Netflix' });
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(calls[0].init.body as string)).toEqual(payment);
  });

  it('sends only what changed when it updates a payment', async () => {
    const calls = mockFetch({ body: envelope([{ id: 'p1' }]) });
    await api.updateRecurringPayment('p1', { end_date: null });
    expect(calls[0].init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ end_date: null });
  });

  it('puts a lost connection in plain words', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch')) as unknown as typeof fetch;
    await expect(api.getBills()).rejects.toThrow('Could not reach recr. Check your connection');
  });

  it('throws when a save returns no row', async () => {
    mockFetch({ body: envelope([]) });
    await expect(
      api.updatePaymentSource('s1', { name: 'Card', type: 'credit_card', identifier: '1234' }),
    ).rejects.toThrow('Failed to update payment source');
  });

  it('requires data where the caller needs it', async () => {
    mockFetch({ body: envelope(null) });
    await expect(api.getRates()).rejects.toThrow('Failed to load exchange rates');
  });

  it('fetches rates without cookies', async () => {
    const calls = mockFetch({ body: envelope({ USD: 1, INR: 83 }) });
    await expect(api.getRates()).resolves.toEqual({ USD: 1, INR: 83 });
    expect(calls[0].init.credentials).toBe('omit');
  });

  it('resolves deletes that return null data', async () => {
    const calls = mockFetch({ body: envelope(null) });
    await expect(api.deleteRecurringPayment('p1')).resolves.toBeUndefined();
    expect(calls[0].init.method).toBe('DELETE');
    expect(calls[0].url).toBe(`${API_URL}/api/recurring-payments/p1`);
  });

  it('posts a bill and returns it with the synced payment', async () => {
    const result = { bill: { id: 'b2', amount: 98.5 }, subscription: { id: 'p1', amount: 98.5 } };
    const calls = mockFetch({ body: envelope(result) });
    const bill = { payment_id: 'p1', amount: 98.5, due_date: '2027-03-09' };
    await expect(api.postBill(bill)).resolves.toEqual(result);
    expect(calls[0].url).toBe(`${API_URL}/api/bills`);
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(calls[0].init.body as string)).toEqual(bill);
  });

  it('deletes a bill and returns the synced payment', async () => {
    const calls = mockFetch({ body: envelope({ subscription: { id: 'p1', amount: 120 } }) });
    await expect(api.deleteBill('b2')).resolves.toEqual({ subscription: { id: 'p1', amount: 120 } });
    expect(calls[0].url).toBe(`${API_URL}/api/bills/b2`);
    expect(calls[0].init.method).toBe('DELETE');
  });

  it('url-encodes OAuth client ids', async () => {
    const calls = mockFetch({ body: envelope(null) });
    await api.revokeOAuthConnection('a/b c');
    expect(calls[0].url).toBe(`${API_URL}/api/oauth/connections/a%2Fb%20c`);
  });
});

describe('api client: better-auth endpoints', () => {
  const user = { id: 'u1', email: 'a@example.com' };

  it('returns the signed-in user', async () => {
    mockFetch({ body: { token: 't', user } });
    await expect(api.signIn('a@example.com', 'pw')).resolves.toEqual({ user });
  });

  it("surfaces better-auth's error message", async () => {
    mockFetch({ status: 401, body: { message: 'Invalid email or password' } });
    await expect(api.signIn('a@example.com', 'bad')).rejects.toThrow('Invalid email or password');
  });

  it('falls back when the auth error is not JSON', async () => {
    mockFetch({ status: 500, raw: 'oops' });
    await expect(api.signUp('a@example.com', 'pw', 'Ann')).rejects.toThrow('Failed to sign up');
  });

  it('always signs up with a name, which the server insists on', async () => {
    const calls = mockFetch({ body: { user } }, { body: { user } });
    await api.signUp('ann.b@example.com', 'pw', '  ');
    await api.signUp('ann.b@example.com', 'pw', ' Ann ');
    expect(calls.map(({ init }) => JSON.parse(String(init.body)).name)).toEqual(['ann.b', 'Ann']);
  });

  it('does not take a refused sign-out for a sign-out', async () => {
    mockFetch({ status: 500, raw: 'oops' });
    await expect(api.signOut()).rejects.toThrow('Signing out failed');
  });

  it('posts the signed OAuth query back with the answer and returns where to go', async () => {
    const calls = mockFetch({ body: { redirect: true, url: 'https://assistant/cb?code=x' } });
    await expect(api.answerOAuthConsent('client_id=c1&sig=s', true)).resolves.toBe('https://assistant/cb?code=x');
    expect(calls[0].url).toBe(`${API_URL}/api/auth/oauth2/consent`);
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ accept: true, oauth_query: 'client_id=c1&sig=s' });
  });

  it('fails a consent answer without a redirect URL', async () => {
    mockFetch({ body: { redirect: true } });
    await expect(api.answerOAuthConsent('q', false)).rejects.toThrow('Failed to record consent');
  });

  it('loads public client details from the OAuth provider', async () => {
    const calls = mockFetch({ body: { client_id: 'a/b', client_name: 'Claude' } });
    await expect(api.getOAuthClient('a/b')).resolves.toEqual({ client_id: 'a/b', client_name: 'Claude' });
    expect(calls[0].url).toBe(`${API_URL}/api/auth/oauth2/public-client?client_id=a%2Fb`);
  });

  it('tells an unknown client from a server that is failing', async () => {
    mockFetch({ status: 404, body: {} }, { status: 502, raw: 'oops' });
    await expect(api.getOAuthClient('x')).rejects.toThrow('not recognised');
    await expect(api.getOAuthClient('x')).rejects.toThrow('Something went wrong on our side');
  });

  it('needs a provider URL for Google sign-in', async () => {
    mockFetch({ body: { redirect: true } });
    await expect(api.signInWithGoogle('/dashboard', '/sign-in')).rejects.toThrow('Google sign-in is not available');
  });

  it('reads the session user', async () => {
    mockFetch({ body: { session: {}, user } });
    await expect(api.getUser()).resolves.toEqual(user);
  });

  it('treats a missing or refused session as signed out', async () => {
    mockFetch({ body: null }, { status: 401, raw: 'no' });
    await expect(api.getUser()).resolves.toBeNull();
    await expect(api.getUser()).resolves.toBeNull();
  });

  it('keeps the last known user while the server is failing', async () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    };
    Object.assign(globalThis, { window: globalThis, localStorage: storage });
    try {
      mockFetch({ body: { user } }, { status: 503, raw: 'oops' }, { body: null });
      await api.getUser();
      await expect(api.getUser()).resolves.toEqual(user);
      await expect(api.getUser()).resolves.toBeNull();
    } finally {
      Object.assign(globalThis, { window: undefined, localStorage: undefined });
    }
  });
});
