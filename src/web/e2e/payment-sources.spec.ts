import { test, expect, detailsForm, errorBanner, gotoDashboard, notice, saveDetails } from './fixtures';
import type { Page } from '@playwright/test';

const sourcesSection = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Payment sources' }) });

test.describe('payment sources', () => {
  test('adds, edits and deletes a source', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/settings');
    const section = sourcesSection(page);
    await expect(section).toContainText('No payment sources yet.');

    // Add, in place at the top of the list
    await section.getByRole('button', { name: '+ Add payment source' }).click();
    let panel = section.getByRole('region', { name: 'New payment source' });
    await expect(panel.getByLabel('Name')).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await panel.getByLabel('Name').fill('HDFC Credit Card');
    await panel.getByLabel('Last 4').fill('4521');
    await panel.getByRole('button', { name: 'Add source' }).click();
    await expect(panel).toBeHidden();
    await expect(notice(page)).toContainText('Added HDFC Credit Card');
    const row = section.getByRole('button', { name: /HDFC Credit Card/ });
    await expect(row).toContainText('Credit card · 0 subscriptions');
    await expect(row).toContainText('···4521');

    // Edit: the row itself becomes the form
    await row.click();
    panel = section.getByRole('region', { name: 'Edit HDFC Credit Card' });
    await expect(panel.getByLabel('Name')).toHaveValue('HDFC Credit Card');
    await panel.getByLabel('Name').fill('HDFC Savings');
    await panel.getByLabel('Type').selectOption('bank_account');
    await panel.getByLabel('Last 4').fill('9876');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel).toBeHidden();
    const edited = section.getByRole('button', { name: /HDFC Savings/ });
    await expect(edited).toContainText('BANK');
    await expect(edited).toContainText('Bank account · 0 subscriptions');
    await expect(edited).toContainText('···9876');

    // Esc closes the row's form without saving
    await edited.click();
    panel = section.getByRole('region', { name: 'Edit HDFC Savings' });
    await panel.getByLabel('Name').fill('Changed my mind');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(section.getByRole('button', { name: /HDFC Savings/ })).toBeVisible();

    // Delete, two clicks
    await section.getByRole('button', { name: /HDFC Savings/ }).click();
    await panel.getByRole('button', { name: 'Delete' }).click();
    await panel.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(panel).toBeHidden();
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

    expect((await user.payments())[0].payment_source_id).toBe(card.id);

    await gotoDashboard(page, '/dashboard/settings');
    await sourcesSection(page).getByRole('button', { name: /Old Visa/ }).click();
    const panel = page.getByRole('region', { name: 'Edit Old Visa' });
    await panel.getByRole('button', { name: 'Delete' }).click();
    await panel.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(panel).toBeHidden();

    await page.getByRole('link', { name: 'Subscriptions' }).click();
    const row = page.getByRole('row', { name: /Netflix/ });
    await expect(row).toBeVisible();

    const [payment] = await user.payments();
    expect(payment.payment_source_id).toBeNull();

    // Without a reload it can still be saved.
    await row.click();
    await detailsForm(page).getByLabel('Amount').fill('699');
    await saveDetails(page);
    expect(Number((await user.payments())[0].amount)).toBe(699);
  });

  test('requires a name and exactly four digits', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/settings');
    await sourcesSection(page).getByRole('button', { name: '+ Add payment source' }).click();
    const dialog = page.getByRole('region', { name: 'New payment source' });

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
  });
});
