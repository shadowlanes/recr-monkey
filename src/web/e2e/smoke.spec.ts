import { test, expect, gotoDashboard } from './fixtures';
import { seedPortfolio } from './seed';

test.describe('smoke', () => {
  test('landing page has its title and no console errors', async ({ page, consoleErrors }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveTitle(/recr/);
    expect(consoleErrors).toEqual([]);
  });

  for (const [path, title, heading] of [
    ['/dashboard', 'Overview · recr', 'Coming up'],
    ['/dashboard/subscriptions', 'Subscriptions · recr', 'All subscriptions'],
    ['/dashboard/settings', 'Settings · recr', 'Payment sources'],
  ] as const) {
    test(`${path} has its title and no console errors`, async ({ page, user, consoleErrors }) => {
      await seedPortfolio(user);
      await gotoDashboard(page, path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await expect(page).toHaveTitle(title);
      expect(consoleErrors).toEqual([]);
    });
  }
});
