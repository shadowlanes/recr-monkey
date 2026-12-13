import { test, expect, editDialog, gotoDashboard, type TestUser } from './fixtures';
import type { Page } from '@playwright/test';
import { seedPortfolio } from './seed';

const names = (page: Page) => page.locator('tbody tr td:first-child');

async function open(page: Page, user: TestUser) {
  await seedPortfolio(user);
  await gotoDashboard(page, '/dashboard/subscriptions');
  await expect(page.getByRole('heading', { name: 'All subscriptions' })).toBeVisible();
}

test.describe('subscriptions table', () => {
  test('sorts by monthly cost, largest first, by default', async ({ page, user }) => {
    await open(page, user);
    await expect(names(page)).toHaveText(['Rent', 'Gym', 'Insurance', 'Domain', 'Spotify']);
    await expect(page.getByRole('columnheader', { name: '/ month' })).toHaveAttribute('aria-sort', 'descending');
    await expect(page.locator('tfoot')).toContainText('₹31,093 /mo');
  });

  test('header buttons sort and reverse each column', async ({ page, user }) => {
    await open(page, user);
    const header = (name: string) => page.getByRole('columnheader', { name });
    const sortBy = (name: string) => header(name).getByRole('button').click();

    await sortBy('/ month');
    await expect(names(page)).toHaveText(['Spotify', 'Domain', 'Insurance', 'Gym', 'Rent']);
    await expect(header('/ month')).toHaveAttribute('aria-sort', 'ascending');

    await sortBy('Name');
    await expect(names(page)).toHaveText(['Domain', 'Gym', 'Insurance', 'Rent', 'Spotify']);
    await expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    await expect(header('/ month')).not.toHaveAttribute('aria-sort');
    await sortBy('Name');
    await expect(names(page)).toHaveText(['Spotify', 'Rent', 'Insurance', 'Gym', 'Domain']);

    await sortBy('Next charge');
    await expect(names(page)).toHaveText(['Gym', 'Spotify', 'Rent', 'Domain', 'Insurance']);
    await expect(page.getByRole('row', { name: /Insurance/ })).toContainText('1 Jun');
  });

  test('sorting works from the keyboard', async ({ page, user }) => {
    await open(page, user);
    await page.getByRole('columnheader', { name: 'Name' }).getByRole('button').focus();
    await page.keyboard.press('Enter');
    await expect(names(page)).toHaveText(['Domain', 'Gym', 'Insurance', 'Rent', 'Spotify']);
  });

  test('clicking a row opens it for editing', async ({ page, user }) => {
    await open(page, user);
    await page.getByRole('row', { name: /Insurance/ }).click();
    const dialog = editDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('Insurance');
    await expect(dialog.getByLabel('Amount')).toHaveValue('12000');
    await expect(dialog.getByRole('radio', { name: 'Yearly' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByLabel('First / next charge date')).toHaveValue('2026-06-01');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('shows the next charge with its year, highlighting the next 30 days', async ({ page, user }) => {
    // Clock: 10 Feb 2027, so the window ends 12 Mar 2027.
    await user.addPayment({ name: 'Soon', amount: 100, currency: 'INR', frequency: 'yearly', start_date: '2027-03-12' });
    await user.addPayment({ name: 'Later', amount: 100, currency: 'INR', frequency: 'yearly', start_date: '2027-03-13' });
    await gotoDashboard(page, '/dashboard/subscriptions');

    await expect(page.getByRole('columnheader', { name: 'Source' })).toHaveCount(0);
    const nextCell = (name: string) => page.getByRole('row', { name: new RegExp(name) }).locator('td').last();
    await expect(nextCell('Soon')).toHaveText('12 Mar 2027');
    await expect(nextCell('Soon')).toHaveClass(/text-accent/);
    await expect(nextCell('Later')).toHaveText('13 Mar 2027');
    await expect(nextCell('Later')).not.toHaveClass(/text-accent/);
  });
});
