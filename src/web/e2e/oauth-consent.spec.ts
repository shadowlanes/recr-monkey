import type { Page } from '@playwright/test';
import { test, expect, gotoDashboard, uniqueEmail } from './fixtures';
import { API_URL, CALLBACK_ORIGIN, WEB_URL } from './env';
import {
  authorizeUrl,
  exchangeCode,
  pkce,
  registerClient,
  waitForCallback,
} from './oauth';

const consentHeading = (page: Page, clientName: string) =>
  page.getByRole('heading', { name: `${clientName} wants to access your account` });

const cantConnect = (page: Page) =>
  page.getByRole('heading', { name: "Can't connect this assistant" });

test.describe('OAuth consent screen', () => {
  test('a signed-out user signs in and stays on the consent screen', async ({ page, request }) => {
    const client = await registerClient(request);
    const email = uniqueEmail();

    // The assistant's link goes to the backend, which sends the browser to consent.
    await page.goto(authorizeUrl(client));
    await expect(page).toHaveURL(new RegExp(`^${WEB_URL}/authorize\\?`));
    await expect(page.getByText('Sign in to connect an assistant to your account.')).toBeVisible();

    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('secret-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(consentHeading(page, client.name)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`^${WEB_URL}/authorize\\?.*client_id=${client.clientId}`));
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveText([
      'Read your subscriptions and payment sources',
      'Add, change and delete subscriptions',
    ]);
    await expect(page.getByText('After you allow, you return to 127.0.0.1:5999.')).toBeVisible();
  });

  test('refuses a link with no application', async ({ page, user }) => {
    void user;
    await page.goto('/authorize');
    await expect(cantConnect(page)).toBeVisible();
    await expect(page.getByText('This link is missing the application it is for.')).toBeVisible();
  });

  test('refuses an unknown application', async ({ page, user }) => {
    void user;
    await page.goto(`/authorize?client_id=no-such-client&redirect_uri=${encodeURIComponent(`${CALLBACK_ORIGIN}/callback`)}`);
    await expect(cantConnect(page)).toBeVisible();
    await expect(page.getByText('This application is not recognised.')).toBeVisible();
  });

  test('refuses a redirect URI the application did not register', async ({ page, user, request }) => {
    void user;
    const client = await registerClient(request);
    await page.goto(authorizeUrl(client, { redirectUri: 'https://attacker.example/steal' }));
    await expect(cantConnect(page)).toBeVisible();
    await expect(page.getByText('This request does not match the application that sent it.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Go to dashboard' }).click();
    await expect(page).toHaveURL('/dashboard');
  });

  test('Cancel returns access_denied to the assistant and keeps its state', async ({ page, user, request }) => {
    void user;
    const client = await registerClient(request);
    await page.goto(authorizeUrl(client, { state: 'state-123' }));
    await expect(consentHeading(page, client.name)).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    const callback = await waitForCallback(page);
    expect(callback.pathname).toBe('/callback');
    expect(callback.searchParams.get('error')).toBe('access_denied');
    expect(callback.searchParams.get('state')).toBe('state-123');
    expect(callback.searchParams.get('code')).toBeNull();
  });

  test('Allow connects the assistant, which shows in Settings until disconnected', async ({
    page,
    user,
    request,
  }) => {
    await user.addPayment({
      name: 'Netflix',
      amount: 649,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2027-02-20',
    });
    const client = await registerClient(request);
    const { verifier, challenge } = pkce();

    await page.goto(authorizeUrl(client, { state: 'state-456', challenge }));
    await expect(consentHeading(page, client.name)).toBeVisible();
    await page.getByRole('button', { name: 'Allow' }).click();
    const callback = await waitForCallback(page);
    expect(callback.pathname).toBe('/callback');
    expect(callback.searchParams.get('state')).toBe('state-456');
    const code = callback.searchParams.get('code');
    expect(code).toBeTruthy();

    // The assistant swaps the code for a token and can read the user's data.
    const { access_token } = await exchangeCode(request, client, code!, verifier);
    const auth = { headers: { Authorization: `Bearer ${access_token}` } };
    const read = await request.get(`${API_URL}/api/recurring-payments`, auth);
    expect(read.status()).toBe(200);
    expect((await read.json()).data.map((p: { name: string }) => p.name)).toEqual(['Netflix']);

    // Settings lists it; disconnecting takes two clicks and kills the token.
    await gotoDashboard(page, '/dashboard/settings');
    const connections = page
      .locator('div.card')
      .filter({ hasText: client.name });
    await expect(connections).toContainText(`${client.name}Read and write · Connected`);
    await connections.getByRole('button', { name: 'Disconnect' }).click();
    await connections.getByRole('button', { name: 'Confirm disconnect' }).click();
    await expect(page.getByText('Connected assistants')).toHaveCount(0);

    expect((await request.get(`${API_URL}/api/recurring-payments`, auth)).status()).toBe(401);
  });
});

// The gate in front of better-auth's authorize endpoint is what stops a crafted
// link from silently handing a stranger a code. These call it directly, as a
// signed-in browser would, and check where it redirects.
test.describe('OAuth consent gate', () => {
  const authorizeAs = async (page: Page, url: string) => {
    const response = await page.context().request.get(url, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    return response.headers()['location'];
  };

  test('a signed-in user without a consent token gets the consent page, not a code', async ({
    page,
    user,
    request,
  }) => {
    void user;
    const client = await registerClient(request);
    const location = await authorizeAs(page, authorizeUrl(client));
    expect(location).toMatch(new RegExp(`^${WEB_URL}/authorize\\?`));
    expect(location).not.toContain('code=');
  });

  test('a forged consent token is refused', async ({ page, user, request }) => {
    void user;
    const client = await registerClient(request);
    const location = await authorizeAs(page, authorizeUrl(client, { consent: 'forged.token' }));
    expect(location).toMatch(new RegExp(`^${WEB_URL}/authorize\\?`));
    expect(location).not.toContain('recr_consent');
  });

  test('a consent token only works for the redirect URI it was granted for', async ({
    page,
    user,
    request,
  }) => {
    const client = await registerClient(request, [
      `${CALLBACK_ORIGIN}/callback`,
      `${CALLBACK_ORIGIN}/other-callback`,
    ]);
    const consent = await user.grantConsent(client.clientId, client.redirectUris[0]);

    // Replayed against the other registered URI: back to the consent page.
    const replayed = await authorizeAs(
      page,
      authorizeUrl(client, { redirectUri: client.redirectUris[1], consent }),
    );
    expect(replayed).toMatch(new RegExp(`^${WEB_URL}/authorize\\?`));

    // Control: the same token on the URI it was granted for does yield a code.
    const granted = await authorizeAs(page, authorizeUrl(client, { consent }));
    expect(granted).toMatch(new RegExp(`^${CALLBACK_ORIGIN}/callback\\?.*code=`));
  });

  test('a consent token is bound to the user who granted it', async ({ page, user, request, browser }) => {
    const client = await registerClient(request);
    const consent = await user.grantConsent(client.clientId, client.redirectUris[0]);

    // Another signed-in user replays it.
    const other = await browser.newContext();
    try {
      await other.request.post(`${API_URL}/api/auth/dev-login`, {
        data: { email: uniqueEmail(), password: 'irrelevant-dev-login' },
        headers: { Origin: WEB_URL },
      });
      const response = await other.request.get(authorizeUrl(client, { consent }), { maxRedirects: 0 });
      expect(response.status()).toBe(302);
      expect(response.headers()['location']).toMatch(new RegExp(`^${WEB_URL}/authorize\\?`));
    } finally {
      await other.close();
    }
    void page;
  });
});
