import { test, expect, errorBanner, gotoDashboard } from './fixtures';
import type { Page } from '@playwright/test';

const sourcesSection = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Payment sources' }) });

test.describe('payment sources', () => {
  test('adds, edits and deletes a source', async ({ page, user }) => {
    void user;
    await gotoDashboard(page, '/dashboard/settings');
    const section = sourcesSection(page);
    await expect(section).toContainText('No payment sources yet.');

    // Add
    await section.getByRole('button', { name: '+ Add payment source' }).click();
    let dialog = page.getByRole('dialog', { name: 'Add a payment source' });
    await dialog.getByLabel('Name').fill('HDFC Credit Card');
    await dialog.getByLabel('Last 4').fill('4521');
    await dialog.getByRole('button', { name: 'Add source' }).click();
    await expect(dialog).toBeHidden();
    const row = section.getByRole('button', { name: /HDFC Credit Card/ });
    await expect(row).toContainText('Credit card · 0 subscriptions');
    await expect(row).toContainText('···4521');

    // Edit
    await row.click();
    dialog = page.getByRole('dialog', { name: 'Edit payment source' });
    await expect(dialog.getByLabel('Name')).toHaveValue('HDFC Credit Card');
    await dialog.getByLabel('Name').fill('HDFC Savings');
    await dialog.getByLabel('Type').selectOption('bank_account');
    await dialog.getByLabel('Last 4').fill('9876');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toBeHidden();
    const edited = section.getByRole('button', { name: /HDFC Savings/ });
    await expect(edited).toContainText('BANK');
    await expect(edited).toContainText('Bank account · 0 subscriptions');
    await expect(edited).toContainText('···9876');

    // Delete, two clicks
    await edited.click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(dialog).toBeHidden();
    await expect(section).toContainText('No payment sources yet.');
  });

  test('counts the subscriptions that use each source', async ({ page, user }) => {
    const card = await user.addSource({ name: 'Amex', type: 'credit_card', identifier: '1001' });
    for (const name of ['Netflix', 'Spotify']) {
      await user.addPayment({
        name,
        amount: 100,
        currency: 'INR',
        frequency: 'monthly',
        start_date: '2027-02-20',
        payment_source_id: card.id,
      });
    }
    await gotoDashboard(page, '/dashboard/settings');
    await expect(sourcesSection(page).getByRole('button', { name: /Amex/ })).toContainText(
      'Credit card · 2 subscriptions',
    );
  });

  test('deleting a source keeps its subscriptions, just detached', async ({ page, user }) => {
    const card = await user.addSource({ name: 'Old Visa', type: 'debit_card', identifier: '1111' });
    await user.addPayment({
      name: 'Netflix',
      amount: 649,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2027-02-20',
      payment_source_id: card.id,
    });

    await gotoDashboard(page, '/dashboard/subscriptions');
    await expect(page.getByRole('row', { name: /Netflix/ })).toContainText('Old Visa ···1111');

    await page.getByRole('link', { name: 'Settings' }).click();
    await sourcesSection(page).getByRole('button', { name: /Old Visa/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit payment source' });
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('link', { name: 'Subscriptions' }).click();
    const row = page.getByRole('row', { name: /Netflix/ });
    await expect(row).toBeVisible();
    await expect(row.getByRole('cell').nth(2)).toHaveText('—');

    const [payment] = await user.payments();
    expect(payment.payment_source_id).toBeNull();
  });

  test('requires a name and exactly four digits', async ({ page, user }) => {
    void user;
    await gotoDashboard(page, '/dashboard/settings');
    await sourcesSection(page).getByRole('button', { name: '+ Add payment source' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a payment source' });

    // Lift the browser's own checks to reach the app's validation.
    await dialog.locator('input').evaluateAll((inputs) =>
      inputs.forEach((input) => {
        input.removeAttribute('required');
        input.removeAttribute('pattern');
      }),
    );
    await dialog.getByLabel('Name').fill('Card');
    await dialog.getByLabel('Last 4').fill('12a4');
    await dialog.getByRole('button', { name: 'Add source' }).click();
    await expect(errorBanner(dialog)).toHaveText('A name and the last 4 digits are required.');

    await dialog.getByLabel('Name').fill('   ');
    await dialog.getByLabel('Last 4').fill('1234');
    await dialog.getByRole('button', { name: 'Add source' }).click();
    await expect(errorBanner(dialog)).toHaveText('A name and the last 4 digits are required.');
    await expect(dialog).toBeVisible();
  });
});
