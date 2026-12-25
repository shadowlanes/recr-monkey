import { test, expect, gotoDashboard } from './fixtures';
import { seedPortfolio } from './seed';

test.describe('smoke', () => {
  test('landing page has its title and no console errors', async ({ page, consoleErrors }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveTitle('recr — know what your subscriptions cost');
    await page.waitForLoadState('networkidle');
    expect(consoleErrors).toEqual([]);
  });

  test('/sign-in has its title and no console errors', async ({ page, consoleErrors }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveTitle('Sign in · recr');
    await page.waitForLoadState('networkidle');
    expect(consoleErrors).toEqual([]);
  });

  for (const [path, title, heading] of [
    ['/dashboard', 'Overview · recr', 'Coming up'],
    ['/dashboard/subscriptions', 'Subscriptions · recr', 'All subscriptions'],
    ['/dashboard/settings', 'Settings · recr', 'Payment sources'],
    ['/dashboard/payment/new', 'Add · recr', 'New subscription'],
  ] as const) {
    test(`${path} has its title and no console errors`, async ({ page, user, consoleErrors }) => {
      await seedPortfolio(user);
      await gotoDashboard(page, path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await expect(page).toHaveTitle(title);
      await page.waitForLoadState('networkidle');
      expect(consoleErrors).toEqual([]);
    });
  }

  test("a payment's page has its title and no console errors", async ({ page, user, consoleErrors }) => {
    const gas = await user.addPayment({
      name: 'Gas',
      amount: 120,
      currency: 'AED',
      frequency: 'monthly',
      start_date: '2027-01-09',
      kind: 'bill',
      amount_type: 'variable',
    });
    await gotoDashboard(page, `/dashboard/payment?id=${gas.id}`);
    await expect(page.getByRole('heading', { name: 'Gas', level: 1 })).toBeVisible();
    await expect(page).toHaveTitle('Payment · recr');
    await page.waitForLoadState('networkidle');
    expect(consoleErrors).toEqual([]);
  });

  for (const [link, path, title] of [
    ['Privacy', '/privacy', 'Privacy policy'],
    ['Terms', '/terms', 'Terms of service'],
  ] as const) {
    test(`${path} is linked from the landing page and needs no sign-in`, async ({ page, request, consoleErrors }) => {
      await page.goto('/');
      await page.getByRole('link', { name: link }).click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
      await expect(page).toHaveTitle(`${title} · recr`);
      await page.waitForLoadState('networkidle');
      expect(consoleErrors).toEqual([]);
      // Google reads it without running scripts.
      expect(await (await request.get(path)).text()).toContain('Last updated');
    });
  }
});
