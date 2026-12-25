import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, gotoDashboard, signIn, uniqueEmail } from './fixtures';
import { API_URL, CALLBACK_ORIGIN, WEB_URL } from './env';
import {
  authorizeUrl,
  exchangeCode,
  callMcp,
  pkce,
  registerClient,
  waitForCallback,
  type Client,
} from './oauth';

const consentHeading = (page: Page, clientName: string) =>
  page.getByRole('heading', { name: `${clientName} wants to access your account` });

const cantConnect = (page: Page) =>
  page.getByRole('heading', { name: "Can't connect this assistant" });

/** Where the authorization server sends a browser with this context's cookies. */
const authorizeRedirect = async (request: APIRequestContext, url: string) => {
  const response = await request.get(url, { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  return response.headers()['location'];
};

/** Allows the client in the browser and trades the code for tokens; resource null asks for none. */
async function connect(page: Page, request: APIRequestContext, client: Client, resource?: null) {
  const { verifier, challenge } = pkce();
  await page.goto(authorizeUrl(client, { challenge, resource }));
  await expect(consentHeading(page, client.name)).toBeVisible();
  await page.getByRole('button', { name: 'Allow' }).click();
  const code = (await waitForCallback(page)).searchParams.get('code');
  expect(code).toBeTruthy();
  return exchangeCode(request, client, code!, verifier, resource);
}

test.describe('OAuth consent screen', () => {
  test('a Google sign-in that failed does not break the link', async ({ page, request }) => {
    const client = await registerClient(request);
    await page.goto(authorizeUrl(client));
    await expect(page.getByText('Sign in to connect an assistant to your account.')).toBeVisible();
    await page.goto(`${page.url()}&error=access_denied&error_description=x`);
    await expect(page.locator('p[role="alert"]')).toHaveText('Google sign-in was cancelled.');

    await page.getByLabel('Email').fill(uniqueEmail());
    await page.getByLabel('Password').fill('secret-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: 'Allow' }).click();
    expect((await waitForCallback(page)).searchParams.get('code')).toBeTruthy();
  });

  test('a signed-out user signs in and stays on the consent screen', async ({ page, request }) => {
    const client = await registerClient(request);
    const email = uniqueEmail();

    // The assistant's link goes to the backend, which sends the browser here to sign in.
    await page.goto(authorizeUrl(client));
    await expect(page).toHaveURL(new RegExp(`^${WEB_URL}/authorize\\?.*sig=`));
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
    await page.goto('/authorize');
    await expect(cantConnect(page)).toBeVisible();
    await expect(page.getByText('This link is missing the application it is for.')).toBeVisible();
  });

  test('refuses an unknown application', async ({ page, user }) => {
    await page.goto('/authorize?client_id=no-such-client&sig=whatever');
    await expect(cantConnect(page)).toBeVisible();
    await expect(page.getByText('This application is not recognised.')).toBeVisible();
  });

  test('never redirects to a URI the application did not register', async ({ page, user, request }) => {
    const client = await registerClient(request);
    const location = await authorizeRedirect(
      page.context().request,
      authorizeUrl(client, { redirectUri: 'https://attacker.example/steal' }),
    );
    expect(location).toMatch(new RegExp(`^${API_URL}/api/auth/error\\?.*error=invalid_redirect`));
  });

  test('Cancel returns access_denied to the assistant and keeps its state', async ({ page, user, request }) => {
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

    // The assistant swaps the code for a token and can use the API and MCP.
    const { access_token } = await exchangeCode(request, client, code!, verifier);
    const auth = { headers: { Authorization: `Bearer ${access_token}` } };
    const read = await request.get(`${API_URL}/api/recurring-payments`, auth);
    expect(read.status()).toBe(200);
    expect((await read.json()).data.map((p: { name: string }) => p.name)).toEqual(['Netflix']);
    const tools = await callMcp(request, access_token);
    expect(tools.status()).toBe(200);
    expect(await tools.text()).toContain('add_subscription');

    // Settings lists it; disconnecting takes two clicks and kills the token at once.
    await gotoDashboard(page, '/dashboard/settings');
    const connections = page
      .locator('div.card')
      .filter({ hasText: client.name });
    await expect(connections).toContainText(`${client.name}Read and write · Connected`);
    await connections.getByRole('button', { name: 'Disconnect' }).click();
    await connections.getByRole('button', { name: 'Confirm disconnect' }).click();
    await expect(page.getByText('Connected assistants')).toHaveCount(0);

    expect((await request.get(`${API_URL}/api/recurring-payments`, auth)).status()).toBe(401);
    expect((await callMcp(request, access_token)).status()).toBe(401);
  });
});

// Nothing is issued without the user's say-so. These call the authorization
// server directly, as a signed-in browser would, and check where it sends them.
test.describe('OAuth consent guarantees', () => {
  test('a signed-in user who has not consented gets the consent page, not a code', async ({
    page,
    user,
    request,
  }) => {
    const client = await registerClient(request);
    const location = await authorizeRedirect(page.context().request, authorizeUrl(client));
    expect(location).toMatch(new RegExp(`^${WEB_URL}/authorize\\?.*sig=`));
    expect(location).not.toContain('code=');
  });

  test('a tampered consent link cannot be approved', async ({ page, user, request }) => {
    const client = await registerClient(request, [
      `${CALLBACK_ORIGIN}/callback`,
      `${CALLBACK_ORIGIN}/other-callback`,
    ]);
    const location = await authorizeRedirect(page.context().request, authorizeUrl(client));
    const signed = new URL(location).searchParams;

    // Swap the redirect URI after signing, even for one the client registered.
    signed.set('redirect_uri', client.redirectUris[1]);
    const response = await page.context().request.post(`${API_URL}/api/auth/oauth2/consent`, {
      data: { accept: true, oauth_query: signed.toString() },
      headers: { Origin: WEB_URL },
    });
    expect(response.ok()).toBe(false);
    expect(await response.text()).not.toContain('code=');
  });

  test("one user's consent does not cover another user", async ({ page, user, request, browser }) => {
    const client = await registerClient(request);
    await connect(page, request, client);

    const other = await browser.newContext();
    try {
      await signIn(other.request, uniqueEmail());
      const location = await authorizeRedirect(other.request, authorizeUrl(client));
      expect(location).toMatch(new RegExp(`^${WEB_URL}/authorize\\?`));
      expect(location).not.toContain('code=');
    } finally {
      await other.close();
    }
  });

  test('consent is remembered until the assistant is disconnected', async ({ page, user, request }) => {
    const client = await registerClient(request);
    await connect(page, request, client);

    // Reconnecting skips the consent page...
    const again = await authorizeRedirect(page.context().request, authorizeUrl(client));
    expect(again).toMatch(new RegExp(`^${CALLBACK_ORIGIN}/callback\\?.*code=`));

    // ...until the user disconnects it.
    const disconnect = await page.context().request.delete(
      `${API_URL}/api/oauth/connections/${encodeURIComponent(client.clientId)}`,
      { headers: { Origin: WEB_URL } },
    );
    expect(disconnect.status()).toBe(200);
    const afterDisconnect = await authorizeRedirect(page.context().request, authorizeUrl(client));
    expect(afterDisconnect).toMatch(new RegExp(`^${WEB_URL}/authorize\\?`));
  });

  test('a disconnected assistant cannot refresh its way back in', async ({ page, user, request }) => {
    const client = await registerClient(request);
    const { refresh_token } = await connect(page, request, client);
    expect(refresh_token).toBeTruthy();

    await page.context().request.delete(
      `${API_URL}/api/oauth/connections/${encodeURIComponent(client.clientId)}`,
      { headers: { Origin: WEB_URL } },
    );
    const refreshed = await request.post(`${API_URL}/api/auth/oauth2/token`, {
      form: { grant_type: 'refresh_token', refresh_token: refresh_token!, client_id: client.clientId },
    });
    expect(refreshed.ok()).toBe(false);
  });

  test('a token not issued for the MCP resource is refused', async ({ page, user, request }) => {
    const client = await registerClient(request);
    const { access_token } = await connect(page, request, client, null);
    const auth = { headers: { Authorization: `Bearer ${access_token}` } };
    expect((await request.get(`${API_URL}/api/recurring-payments`, auth)).status()).toBe(401);
    expect((await callMcp(request, access_token)).status()).toBe(401);
  });
});
