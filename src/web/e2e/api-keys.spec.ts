import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, errorBanner, gotoDashboard } from './fixtures';
import { API_URL } from './env';

const KEY_PATTERN = /^recr_[A-Za-z0-9_-]{43}$/;

const keysSection = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'AI access' }) });

const asBearer = (key: string) => ({ Authorization: `Bearer ${key}` });

const newPayment = {
  name: 'Added by a script',
  amount: 99,
  currency: 'INR',
  frequency: 'monthly',
  start_date: '2027-02-20',
};

/** Creates a key through the Settings UI and returns the secret it shows once. */
async function createKeyInUi(page: Page, name: string, access: 'Read and write' | 'Read only') {
  const section = keysSection(page);
  await section.getByRole('button', { name: '+ Create API key' }).click();
  const panel = section.getByRole('region', { name: 'Create an API key' });
  await panel.getByLabel('Name').fill(name);
  await panel.getByRole('radio', { name: access }).click();
  await panel.getByRole('button', { name: 'Create key' }).click();
  await expect(panel).toBeHidden();

  // Shown in place, and it stays until Done: nothing else can hide it.
  const created = section.getByRole('region', { name: 'Your new API key' });
  await expect(created).toBeVisible();
  const key = (await created.locator('code').first().textContent())!.trim();
  expect(key).toMatch(KEY_PATTERN);
  return { key, created };
}

// Requests here carry no cookies: `request` is Playwright's standalone client,
// like a script or an assistant using the key.
async function status(request: APIRequestContext, method: 'GET' | 'POST', key: string, path = '/api/recurring-payments') {
  const response = await request.fetch(`${API_URL}${path}`, {
    method,
    headers: asBearer(key),
    data: method === 'POST' ? newPayment : undefined,
  });
  return { status: response.status(), body: await response.json() };
}

test.describe('API keys', () => {
  test('creates a key, shows it once with the setup command, then only a hint', async ({ page, user }) => {
    void user;
    await gotoDashboard(page, '/dashboard/settings');
    const section = keysSection(page);
    await expect(section).toContainText('No API keys yet.');
    await expect(section.locator('code').first()).toHaveText(`${API_URL}/mcp`);

    const { key, created } = await createKeyInUi(page, 'Claude Code', 'Read and write');
    await expect(created).toContainText('Copy it now. It is not shown again.');
    await expect(created.locator('code').nth(1)).toHaveText(
      `claude mcp add --transport http recr ${API_URL}/mcp --header "Authorization: Bearer ${key}"`,
    );
    await page.keyboard.press('Escape');
    await expect(created).toBeVisible();
    await created.getByRole('button', { name: 'Done' }).click();
    await expect(created).toBeHidden();

    await expect(section).toContainText(`Claude CodeRead and write · recr_••••${key.slice(-4)} · Never used`);
    // The secret is gone from the page for good.
    await expect(page.getByText(key)).toHaveCount(0);
    await page.reload();
    await expect(section).toContainText('Claude Code');
    await expect(page.getByText(key)).toHaveCount(0);
  });

  test('a key needs a name', async ({ page, user }) => {
    void user;
    await gotoDashboard(page, '/dashboard/settings');
    await keysSection(page).getByRole('button', { name: '+ Create API key' }).click();
    const panel = keysSection(page).getByRole('region', { name: 'Create an API key' });
    await panel.getByLabel('Name').fill('   ');
    await panel.getByRole('button', { name: 'Create key' }).click();
    await expect(errorBanner(panel)).toHaveText(
      'Give the key a name, such as the assistant that will use it.',
    );
  });

  test('a read-only key can read but not write', async ({ page, user, request }) => {
    await user.addPayment({ ...newPayment, frequency: 'monthly', name: 'Netflix' });
    await gotoDashboard(page, '/dashboard/settings');
    const { key, created } = await createKeyInUi(page, 'Read-only script', 'Read only');
    await created.getByRole('button', { name: 'Done' }).click();

    const read = await status(request, 'GET', key);
    expect(read.status).toBe(200);
    expect(read.body.data.map((p: { name: string }) => p.name)).toEqual(['Netflix']);

    const write = await status(request, 'POST', key);
    expect(write.status).toBe(403);
    expect(write.body.error.message).toBe('This API key is read-only');
    expect(await user.payments()).toHaveLength(1);

    // Using the key shows up in Settings.
    await page.reload();
    await expect(keysSection(page)).toContainText(/Read-only scriptRead only · recr_••••.{4} · Last used/);
  });

  test('a write key can read and write', async ({ user, request }) => {
    const key = await user.createApiKey('Write script', 'write');
    expect((await status(request, 'GET', key)).status).toBe(200);
    expect((await status(request, 'POST', key)).status).toBe(200);
    expect((await user.payments()).map((p) => p.name)).toEqual(['Added by a script']);
  });

  test('a key cannot manage keys or consent: those need the web session', async ({ user, request }) => {
    const key = await user.createApiKey('Write script', 'write');
    for (const path of ['/api/api-keys', '/api/oauth/connections']) {
      const result = await status(request, 'GET', key, path);
      expect(result.status, path).toBe(403);
      expect(result.body.error.message).toBe('This action requires signing in to the web app');
    }
  });

  test('a bad bearer never falls back to the session cookie', async ({ page, user, request }) => {
    void user;
    // Unknown key, no cookies.
    expect((await status(request, 'GET', 'recr_not-a-real-key')).status).toBe(401);

    // Unknown key alongside a valid session cookie: still refused.
    const withCookie = await page.context().request.get(`${API_URL}/api/recurring-payments`, {
      headers: asBearer('recr_not-a-real-key'),
    });
    expect(withCookie.status()).toBe(401);
    // The cookie on its own works, so it was the bearer that decided.
    expect((await page.context().request.get(`${API_URL}/api/recurring-payments`)).status()).toBe(200);
  });

  test('revoking takes two clicks and cuts the key off at once', async ({ page, user, request }) => {
    const key = await user.createApiKey('Old laptop', 'write');
    expect((await status(request, 'GET', key)).status).toBe(200);

    await gotoDashboard(page, '/dashboard/settings');
    const section = keysSection(page);
    await section.getByRole('button', { name: 'Revoke' }).click();
    await expect(section).toContainText('Old laptop'); // only armed
    await section.getByRole('button', { name: 'Confirm revoke' }).click();
    await expect(section).toContainText('No API keys yet.');

    expect((await status(request, 'GET', key)).status).toBe(401);
  });
});
