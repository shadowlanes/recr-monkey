import { test, expect, gotoDashboard, headerCurrency, notice } from './fixtures';
import { API_URL } from './env';
import { seedPortfolio } from './seed';

// Key invariant: totals convert to the display currency; every subscription
// keeps showing its own billing currency (in the agenda, as a tag).
test.describe('display currency', () => {
  test('switching converts totals but never the billed amounts', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);
    const hero = page.getByRole('region', { name: 'Monthly spend' });
    const rent = page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Rent/ });

    await expect(hero).toContainText('₹31,093a month');
    await expect(rent).toContainText('₹24,000');
    await expect(rent).toHaveText(/Housing\s*₹24,000$/);

    await headerCurrency(page).getByRole('radio', { name: 'USD' }).click();
    await expect(headerCurrency(page).getByRole('radio', { name: 'USD' })).toBeChecked();
    await expect(hero).toContainText('$389a month');
    await expect(rent).toContainText('₹24,000 $300');

    await headerCurrency(page).getByRole('radio', { name: 'AED' }).click();
    await expect(hero).toContainText('AED 1,555a month');
    await expect(rent).toContainText('₹24,000 AED 1,200');

    // Table: "Billed" stays native, "/ month" converts.
    await page.getByRole('link', { name: 'Subscriptions' }).click();
    const spotify = page.getByRole('row', { name: /Spotify/ });
    await expect(spotify.getByRole('cell').nth(3)).toHaveText('$10 /mo');
    await expect(spotify.getByRole('cell').nth(4)).toHaveText('AED 40');
  });

  test('the choice is saved to the account and survives a reload', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);

    await headerCurrency(page).getByRole('radio', { name: 'AED' }).click();
    await expect.poll(() => user.displayCurrency()).toBe('AED');

    // Drop the local warm-start copy: the server value alone must win.
    await page.evaluate(() => localStorage.removeItem('displayCurrency'));
    await page.reload();
    await expect(headerCurrency(page).getByRole('radio', { name: 'AED' })).toBeChecked();
    await expect(page.getByRole('region', { name: 'Monthly spend' })).toContainText('AED 1,555a month');
  });

  test('settings and header switch stay in sync', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/settings');
    const settingsSwitch = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Display currency' }) })
      .getByRole('radiogroup', { name: 'Display currency' });

    await settingsSwitch.getByRole('radio', { name: 'AED' }).click();
    await expect(headerCurrency(page).getByRole('radio', { name: 'AED' })).toBeChecked();

    await headerCurrency(page).getByRole('radio', { name: 'USD' }).click();
    await expect(settingsSwitch.getByRole('radio', { name: 'USD' })).toBeChecked();
    await expect(page.getByText(/Rates refresh daily \(1 USD = ₹80\.00/)).toBeVisible();
  });

  test('a choice that could not be saved goes back', async ({ page, user }) => {
    await page.route(`${API_URL}/api/preferences`, (route) =>
      route.request().method() === 'PUT' ? route.fulfill({ status: 502, body: 'oops' }) : route.fallback(),
    );
    await gotoDashboard(page);
    await expect(headerCurrency(page).getByRole('radio', { name: 'INR' })).toBeChecked();
    await headerCurrency(page).getByRole('radio', { name: 'AED' }).click();
    await expect(notice(page)).toContainText('Changing the display currency failed');
    await expect(headerCurrency(page).getByRole('radio', { name: 'INR' })).toBeChecked();
  });

  test('the arrow keys pick a currency', async ({ page, user }) => {
    await gotoDashboard(page);
    await expect(headerCurrency(page).getByRole('radio', { name: 'INR' })).toBeChecked();
    await headerCurrency(page).getByRole('radio', { name: 'INR' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(headerCurrency(page).getByRole('radio', { name: 'USD' })).toBeChecked();
  });
});
