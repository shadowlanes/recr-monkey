import {
  test,
  expect,
  addDialog,
  editDialog,
  errorBanner,
  gotoDashboard,
} from './fixtures';

test.describe('subscription dialog', () => {
  test('empty state opens the add dialog', async ({ page, user }) => {
    void user;
    await gotoDashboard(page);
    await expect(page.getByRole('heading', { name: 'Nothing tracked yet' })).toBeVisible();

    await page.getByRole('button', { name: 'Add your first subscription' }).click();
    await expect(addDialog(page)).toBeVisible();
    await expect(addDialog(page).getByLabel('Name')).toBeFocused();
  });

  test('adds a subscription with just the basics', async ({ page, user }) => {
    await gotoDashboard(page);

    await page.locator('header').getByRole('button', { name: 'Add' }).click();
    const dialog = addDialog(page);
    await dialog.getByLabel('Name').fill('Claude Pro');
    await dialog.getByLabel('Amount').fill('20');
    await dialog.getByLabel('Currency').selectOption('USD');
    await dialog.getByRole('radio', { name: 'Yearly' }).click();
    await dialog.getByRole('button', { name: 'Add subscription' }).click();
    await expect(dialog).toBeHidden();

    // Shows on the overview (native currency, starts today) ...
    const comingUp = page.getByRole('region', { name: 'Coming up' });
    await expect(comingUp.getByRole('button', { name: /Claude Pro/ })).toContainText('$20');
    await expect(comingUp).toContainText('today');

    // ... and in the table, and was really saved.
    await page.getByRole('link', { name: 'Subscriptions' }).click();
    const row = page.getByRole('row', { name: /Claude Pro/ });
    await expect(row).toContainText('$20');
    await expect(row).toContainText('/yr');

    const [saved] = await user.payments();
    expect(saved).toMatchObject({
      name: 'Claude Pro',
      currency: 'USD',
      frequency: 'yearly',
      start_date: expect.stringMatching(/^2027-02-10/),
    });
    expect(Number(saved.amount)).toBe(20);
  });

  test('adds a quarterly payment, a third of it per month', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/subscriptions');

    await page.locator('header').getByRole('button', { name: 'Add' }).click();
    const dialog = addDialog(page);
    await dialog.getByLabel('Name').fill('Property tax');
    await dialog.getByLabel('Amount').fill('3000');
    await dialog.getByLabel('Currency').selectOption('INR');
    await dialog.getByRole('radio', { name: 'Quarterly' }).click();
    await dialog.getByRole('button', { name: 'Add subscription' }).click();
    await expect(dialog).toBeHidden();

    const row = page.getByRole('row', { name: /Property tax/ });
    await expect(row).toContainText('₹3,000 /qtr');
    await expect(row).toContainText('₹1,000');
    await expect(page.locator('tfoot')).toContainText('₹1,000 /mo');

    const [saved] = await user.payments();
    expect(saved).toMatchObject({ name: 'Property tax', frequency: 'quarterly' });
  });

  test('suggests a category from the name until one is picked by hand', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('button', { name: 'Add your first subscription' }).click();
    const dialog = addDialog(page);

    await dialog.getByLabel('Name').fill('Netflix');
    await expect(dialog.getByText('Category: Entertainment (auto, change under details)')).toBeVisible();

    await dialog.getByText('+ Add details').click();
    await expect(dialog.getByLabel('Category')).toHaveValue('Entertainment');
    await dialog.getByLabel('Category').selectOption('Other');

    // A manual choice sticks, even when the name changes again.
    await dialog.getByLabel('Name').fill('Spotify');
    await expect(dialog.getByLabel('Category')).toHaveValue('Other');
    await expect(dialog.getByText(/\(auto, change under details\)/)).toBeHidden();

    await dialog.getByLabel('Amount').fill('119');
    await dialog.getByRole('button', { name: 'Add subscription' }).click();
    await expect(dialog).toBeHidden();
    const [saved] = await user.payments();
    expect(saved).toMatchObject({ name: 'Spotify', category: 'Other' });
  });

  test('requires a name and a positive amount', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('button', { name: 'Add your first subscription' }).click();
    const dialog = addDialog(page);
    const submit = dialog.getByRole('button', { name: 'Add subscription' });

    // Whitespace passes the browser's `required` but not the app's check.
    await dialog.getByLabel('Name').fill('   ');
    await dialog.getByLabel('Amount').fill('10');
    await submit.click();
    await expect(errorBanner(dialog)).toHaveText('A name and a positive amount are required.');

    // Zero passes the browser if its min is lifted; the app still refuses.
    await dialog.getByLabel('Amount').evaluate((input) => input.removeAttribute('min'));
    await dialog.getByLabel('Name').fill('Gym');
    await dialog.getByLabel('Amount').fill('0');
    await submit.click();
    await expect(errorBanner(dialog)).toHaveText('A name and a positive amount are required.');

    await expect(dialog).toBeVisible();
    expect(await user.payments()).toHaveLength(0);
  });

  test('remembers the last billing currency for the next add', async ({ page, user }) => {
    void user;
    await gotoDashboard(page);
    await page.getByRole('button', { name: 'Add your first subscription' }).click();
    let dialog = addDialog(page);
    await expect(dialog.getByLabel('Currency')).toHaveValue('INR');
    await dialog.getByLabel('Name').fill('Gym');
    await dialog.getByLabel('Amount').fill('250');
    await dialog.getByLabel('Currency').selectOption('AED');
    await dialog.getByRole('button', { name: 'Add subscription' }).click();
    await expect(dialog).toBeHidden();

    await page.locator('header').getByRole('button', { name: 'Add' }).click();
    dialog = addDialog(page);
    await expect(dialog.getByLabel('Currency')).toHaveValue('AED');
  });

  test('creates a payment source inline and selects it', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('button', { name: 'Add your first subscription' }).click();
    const dialog = addDialog(page);
    await dialog.getByLabel('Name').fill('Internet');
    await dialog.getByLabel('Amount').fill('1180');
    await dialog.getByText('+ Add details').click();
    await dialog.getByLabel('Payment source').selectOption({ label: '+ New payment source…' });

    const sourceDialog = page.getByRole('dialog', { name: 'Add a payment source' });
    await sourceDialog.getByLabel('Name').fill('HDFC Credit Card');
    await sourceDialog.getByLabel('Last 4').fill('4521');
    await sourceDialog.getByRole('button', { name: 'Add source' }).click();
    await expect(sourceDialog).toBeHidden();

    await expect(dialog.getByLabel('Payment source')).toHaveValue(/.+/);
    await expect(dialog.getByLabel('Payment source').locator('option:checked')).toHaveText(
      'HDFC Credit Card ···4521',
    );
    await dialog.getByRole('button', { name: 'Add subscription' }).click();
    await expect(dialog).toBeHidden();

    const [saved] = await user.payments();
    expect(saved.payment_source_id).toBeTruthy();
  });

  test('edits a subscription', async ({ page, user }) => {
    await user.addPayment({
      name: 'Netflix',
      amount: 649,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2027-02-20',
      category: 'Entertainment',
    });
    await gotoDashboard(page, '/dashboard/subscriptions');

    await page.getByRole('row', { name: /Netflix/ }).click();
    const dialog = editDialog(page);
    await expect(dialog.getByLabel('Name')).toHaveValue('Netflix');
    await expect(dialog.getByLabel('Amount')).toHaveValue('649');
    await expect(dialog.getByLabel('Category')).toHaveValue('Entertainment');

    await dialog.getByLabel('Amount').fill('7788');
    await dialog.getByRole('radio', { name: 'Yearly' }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toBeHidden();

    const row = page.getByRole('row', { name: /Netflix/ });
    await expect(row).toContainText('₹7,788');
    await expect(row).toContainText('/yr');
    await expect(row).toContainText('₹649'); // 7788 / 12 per month
  });

  test('deletes a subscription after a second confirming click', async ({ page, user }) => {
    await user.addPayment({
      name: 'Old gym',
      amount: 1500,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2027-02-20',
    });
    await gotoDashboard(page, '/dashboard/subscriptions');

    await page.getByRole('row', { name: /Old gym/ }).click();
    const dialog = editDialog(page);
    await dialog.getByRole('button', { name: 'Delete' }).click();
    // First click only arms the button.
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('heading', { name: 'Nothing tracked yet' })).toBeVisible();
    expect(await user.payments()).toHaveLength(0);
  });

  test("hides 'every 4 weeks' when adding but keeps it for legacy payments", async ({ page, user }) => {
    await user.addPayment({
      name: 'Legacy plan',
      amount: 300,
      currency: 'INR',
      frequency: '4weeks',
      start_date: '2027-02-20',
    });
    await gotoDashboard(page, '/dashboard/subscriptions');

    await page.locator('header').getByRole('button', { name: 'Add' }).click();
    await expect(addDialog(page).getByRole('radio', { name: 'Every 4 weeks' })).toHaveCount(0);
    await addDialog(page).getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('row', { name: /Legacy plan/ }).click();
    const frequency = editDialog(page).getByRole('radio', { name: 'Every 4 weeks' });
    await expect(frequency).toBeVisible();
    await expect(frequency).toHaveAttribute('aria-checked', 'true');
  });
});
