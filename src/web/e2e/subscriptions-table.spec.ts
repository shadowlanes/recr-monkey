import { test, expect, detailsForm, gotoDashboard, type TestUser } from './fixtures';
import type { Page } from '@playwright/test';
import { seedPortfolio } from './seed';

const names = (page: Page) => page.locator('tbody tr td:first-child');

async function open(page: Page, user: TestUser) {
  await seedPortfolio(user);
  await gotoDashboard(page, '/dashboard/subscriptions');
  await expect(page.getByRole('heading', { name: 'All subscriptions' })).toBeVisible();
}

test.describe('subscriptions table', () => {
  test('sorts by next charge, soonest first, by default', async ({ page, user }) => {
    await open(page, user);
    await expect(names(page)).toHaveText(['Gym', 'Spotify', 'Rent', 'Domain', 'Insurance']);
    await expect(page.getByRole('columnheader', { name: 'Next charge' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.locator('tfoot')).toContainText('₹31,093 /mo');
  });

  test('header buttons sort and reverse each column', async ({ page, user }) => {
    await open(page, user);
    const header = (name: string) => page.getByRole('columnheader', { name });
    const sortBy = (name: string) => header(name).getByRole('button').click();

    await sortBy('/ month');
    await expect(names(page)).toHaveText(['Rent', 'Gym', 'Insurance', 'Domain', 'Spotify']);
    await expect(header('/ month')).toHaveAttribute('aria-sort', 'descending');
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

  test('clicking a row opens its page, and back returns to the table', async ({ page, user }) => {
    await open(page, user);
    await page.getByRole('row', { name: /Insurance/ }).click();
    await expect(page.getByRole('heading', { name: 'Insurance', level: 1 })).toBeVisible();
    const form = detailsForm(page);
    await expect(form.getByLabel('Name')).toHaveValue('Insurance');
    await expect(form.getByLabel('Amount')).toHaveValue('12000');
    await expect(form.getByRole('radio', { name: 'Yearly' })).toHaveAttribute('aria-checked', 'true');
    await expect(form.getByLabel('First charge date')).toHaveValue('2026-06-01');

    await page.goBack();
    await expect(page.getByRole('row', { name: /Insurance/ })).toBeVisible();
    await page.getByRole('link', { name: 'Insurance' }).click();
    await page.getByRole('link', { name: 'Subscriptions' }).last().click();
    await expect(page).toHaveURL(/\/dashboard\/subscriptions$/);
  });

  test('a row’s name is a link, so the keyboard can open it', async ({ page, user }) => {
    await open(page, user);
    await page.getByRole('link', { name: 'Rent' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Rent', level: 1 })).toBeVisible();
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
