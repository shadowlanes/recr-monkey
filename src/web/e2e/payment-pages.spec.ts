import {
  test,
  expect,
  detailsForm,
  errorBanner,
  gotoDashboard,
  headerAdd,
  inDays,
  newPaymentForm,
  notice,
  saveDetails,
} from './fixtures';
import { API_URL } from './env';

test.describe('add and edit pages', () => {
  test('empty state opens the add page', async ({ page, user }) => {
    await gotoDashboard(page);
    await expect(page.getByRole('heading', { name: 'Nothing tracked yet' })).toBeVisible();

    await page.getByRole('link', { name: 'Add your first subscription' }).click();
    await expect(page.getByRole('heading', { name: 'New subscription', level: 1 })).toBeVisible();
    await expect(newPaymentForm(page).getByLabel('Name')).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('adds a subscription with just the basics, then returns to the overview', async ({ page, user }) => {
    await gotoDashboard(page);

    await headerAdd(page).click();
    const form = newPaymentForm(page);
    await form.getByLabel('Name').fill('Claude Pro');
    await form.getByLabel('Amount').fill('20');
    await form.getByLabel('Currency').selectOption('USD');
    await form.getByRole('radio', { name: 'Yearly' }).click();
    await form.getByLabel('First charge date').fill('2027-02-10');
    await form.getByRole('button', { name: 'Add subscription' }).click();

    // Back where it started, with a notice.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(notice(page)).toContainText('Added Claude Pro');

    // Shows on the overview (native currency, starts today) ...
    const comingUp = page.getByRole('region', { name: 'Coming up' });
    await expect(comingUp.getByRole('link', { name: /Claude Pro/ })).toContainText('$20');
    await expect(comingUp).toContainText('Today');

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

  test('adds a quarterly payment from the table and comes back to it', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/subscriptions');

    await headerAdd(page).click();
    const form = newPaymentForm(page);
    await expect(form).toContainText('Not sure? Any past charge date works. Leave it empty to use 1 January 2027.');
    await form.getByLabel('Name').fill('Property tax');
    await form.getByLabel('Amount').fill('3000');
    await form.getByLabel('Currency').selectOption('INR');
    await form.getByRole('radio', { name: 'Quarterly' }).click();
    await form.getByRole('button', { name: 'Add subscription' }).click();

    await expect(page).toHaveURL(/\/dashboard\/subscriptions$/);
    const row = page.getByRole('row', { name: /Property tax/ });
    await expect(row).toContainText('₹3,000 /qtr');
    await expect(row).toContainText('₹1,000');
    await expect(page.locator('tfoot')).toContainText('₹1,000 /mo');

    // No date given: 1 January this year.
    const [saved] = await user.payments();
    expect(saved).toMatchObject({ name: 'Property tax', frequency: 'quarterly', start_date: '2027-01-01' });
  });

  test('Cancel goes back without saving', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/subscriptions');
    await headerAdd(page).click();
    await newPaymentForm(page).getByLabel('Name').fill('Never mind');
    await newPaymentForm(page).getByRole('link', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/dashboard\/subscriptions$/);
    expect(await user.payments()).toHaveLength(0);
  });

  test('suggests a category from the name until one is picked by hand', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('link', { name: 'Add your first subscription' }).click();
    const form = newPaymentForm(page);

    // Other until something is suggested or picked.
    const category = form.getByLabel('Category');
    await expect(category).toHaveValue('Other');

    await form.getByLabel('Name').fill('Netflix');
    await expect(form.getByText('Category: Entertainment (picked from the name)')).toBeVisible();
    await expect(category).toHaveValue('Entertainment');
    await form.getByLabel('Name').fill('Xyzzy');
    await expect(category).toHaveValue('Other');
    await expect(form.getByText(/\(picked from the name\)/)).toBeHidden();
    await category.selectOption('Other');

    // A manual choice sticks, even when the name changes again.
    await form.getByLabel('Name').fill('Spotify');
    await expect(form.getByLabel('Category')).toHaveValue('Other');
    await expect(form.getByText(/\(picked from the name\)/)).toBeHidden();

    await form.getByLabel('Amount').fill('119');
    await form.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const [saved] = await user.payments();
    expect(saved).toMatchObject({ name: 'Spotify', category: 'Other' });
  });

  test('requires a name and a positive amount', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('link', { name: 'Add your first subscription' }).click();
    const form = newPaymentForm(page);
    const submit = form.getByRole('button', { name: 'Add subscription' });

    // Whitespace passes the browser's `required` but not the app's check.
    await form.getByLabel('Name').fill('   ');
    await form.getByLabel('Amount').fill('10');
    await submit.click();
    await expect(errorBanner(form)).toHaveText('A name and a positive amount are required.');

    // Zero passes the browser if its min is lifted; the app still refuses.
    await form.getByLabel('Amount').evaluate((input) => input.removeAttribute('min'));
    await form.getByLabel('Name').fill('Gym');
    await form.getByLabel('Amount').fill('0');
    await submit.click();
    await expect(errorBanner(form)).toHaveText('A name and a positive amount are required.');

    expect(await user.payments()).toHaveLength(0);
  });

  test('remembers the last billing currency for the next add', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('link', { name: 'Add your first subscription' }).click();
    const form = newPaymentForm(page);
    await expect(form.getByLabel('Currency')).toHaveValue('INR');
    await form.getByLabel('Name').fill('Gym');
    await form.getByLabel('Amount').fill('250');
    await form.getByLabel('Currency').selectOption('AED');
    await form.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await headerAdd(page).click();
    await expect(form.getByLabel('Currency')).toHaveValue('AED');
  });

  test('creates a payment source in place and selects it', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.getByRole('link', { name: 'Add your first subscription' }).click();
    const form = newPaymentForm(page);
    await form.getByLabel('Name', { exact: true }).fill('Internet');
    await form.getByLabel('Amount').fill('1180');
    await form.getByLabel('Payment source').selectOption({ label: '+ New payment source…' });

    // Opens right under the select, inside the same page.
    const panel = form.getByRole('region', { name: 'New payment source' });
    await expect(panel.getByLabel('Name')).toBeFocused();
    await panel.getByLabel('Name').fill('HDFC Credit Card');
    await panel.getByLabel('Last 4').fill('4521');
    await panel.getByRole('button', { name: 'Add source' }).click();
    await expect(panel).toBeHidden();

    await expect(form.getByLabel('Payment source').locator('option:checked')).toHaveText(
      'HDFC Credit Card ···4521',
    );
    await form.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const [saved] = await user.payments();
    expect(saved.payment_source_id).toBeTruthy();
  });

  test('edits a subscription on its page through the save bar', async ({ page, user }) => {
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
    await expect(page.getByRole('heading', { name: 'Netflix', level: 1 })).toBeVisible();
    const form = detailsForm(page);
    await expect(form.getByLabel('Name')).toHaveValue('Netflix');
    await expect(form.getByLabel('Amount')).toHaveValue('649');
    await expect(form.getByLabel('Category')).toHaveValue('Entertainment');

    // No save bar until something changes; Discard puts it back.
    const bar = page.getByRole('region', { name: 'Unsaved changes' });
    await expect(bar).toHaveCount(0);
    await form.getByLabel('Amount').fill('1');
    await bar.getByRole('button', { name: 'Discard' }).click();
    await expect(form.getByLabel('Amount')).toHaveValue('649');
    await expect(bar).toHaveCount(0);

    await form.getByLabel('Amount').fill('7788');
    await form.getByRole('radio', { name: 'Yearly' }).click();
    await saveDetails(page);
    await expect(notice(page)).toContainText('Saved');

    await page.getByRole('link', { name: 'Subscriptions' }).first().click();
    const row = page.getByRole('row', { name: /Netflix/ });
    await expect(row).toContainText('₹7,788');
    await expect(row).toContainText('/yr');
    await expect(row).toContainText('₹649'); // 7788 / 12 per month
  });

  test('shows the last and next charge, and past charges can be removed', async ({ page, user }) => {
    // Weekly from 8 days ago: two have passed.
    const { id } = await user.addPayment({
      name: 'Veg box',
      amount: 450,
      currency: 'INR',
      frequency: 'weekly',
      start_date: inDays(-8),
    });
    const recorded = await user.bills();
    expect(recorded.map((charge) => Number(charge.amount))).toEqual([450, 450]);

    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    const term = (name: RegExp) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: name }) });
    await expect(term(/^Last charge · /)).toContainText('₹450');
    await expect(term(/^Next charge · /)).toContainText('₹450');

    await expect(detailsForm(page)).toContainText('charges before the new date are removed');
    const past = page.getByRole('region', { name: 'Past charges' });
    await expect(past.getByRole('listitem')).toHaveCount(2);
    await past.getByRole('button', { name: /^Remove the .* charge$/ }).first().click();
    await past.getByRole('button', { name: /^Confirm removing the .* charge$/ }).click();
    await expect(past.getByRole('listitem')).toHaveCount(1);

    // It stays removed, and the price is untouched.
    await page.reload();
    await expect(past.getByRole('listitem')).toHaveCount(1);
    expect((await user.bills()).map((charge) => charge.id)).toEqual([recorded[1].id]);
    expect(Number((await user.payments())[0].amount)).toBe(450);
  });

  test('changing the first charge date redoes the past charges', async ({ page, user }) => {
    // Weekly from 8 days ago, then corrected to yesterday.
    const { id } = await user.addPayment({
      name: 'Veg box',
      amount: 450,
      currency: 'INR',
      frequency: 'weekly',
      start_date: inDays(-8),
    });
    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    const past = page.getByRole('region', { name: 'Past charges' });
    await expect(past.getByRole('listitem')).toHaveCount(2);

    await detailsForm(page).getByLabel('First charge date').fill(inDays(-1));
    await saveDetails(page);
    await expect(past.getByRole('listitem')).toHaveCount(1);
    expect((await user.bills()).map((charge) => charge.due_date)).toEqual([inDays(-1)]);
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
    const section = page.getByRole('region', { name: 'Delete this subscription' });
    await section.getByRole('button', { name: 'Delete' }).click();
    // First click only arms the button.
    await section.getByRole('button', { name: 'Confirm delete' }).click();

    await expect(page).toHaveURL(/\/dashboard\/subscriptions$/);
    await expect(notice(page)).toContainText('Deleted Old gym');
    await expect(page.getByRole('heading', { name: 'Nothing tracked yet' })).toBeVisible();
    expect(await user.payments()).toHaveLength(0);
  });

  test('an unknown payment says so and links back', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/payment?id=00000000-0000-0000-0000-000000000000&from=/dashboard/settings');
    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page).toHaveURL(/\/dashboard\/settings$/);
  });

  test('ignores a "from" that is not one of our pages', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/payment/new?from=https://example.com');
    await expect(page.getByRole('link', { name: 'Overview' }).first()).toHaveAttribute('href', '/dashboard');
    await expect(newPaymentForm(page).getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/dashboard');
    // Nor a name every object has.
    await gotoDashboard(page, '/dashboard/payment/new?from=__proto__');
    await expect(newPaymentForm(page).getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/dashboard');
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

    await headerAdd(page).click();
    await expect(newPaymentForm(page).getByRole('radio', { name: 'Monthly' })).toBeVisible();
    await expect(newPaymentForm(page).getByRole('radio', { name: 'Every 4 weeks' })).toHaveCount(0);
    await newPaymentForm(page).getByRole('link', { name: 'Cancel' }).click();

    await page.getByRole('row', { name: /Legacy plan/ }).click();
    const frequency = detailsForm(page).getByRole('radio', { name: 'Every 4 weeks' });
    await expect(frequency).toBeVisible();
    await expect(frequency).toBeChecked();
  });

  test('a link does not take unsaved changes away at the first click', async ({ page, user }) => {
    const { id } = await user.addPayment({ name: 'Gym', amount: 500, currency: 'INR', frequency: 'monthly', start_date: '2027-02-20' });
    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    await detailsForm(page).getByLabel('Amount').fill('550');

    const overview = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' });
    await overview.click();
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toContainText('Click again to leave without saving');
    await expect(detailsForm(page).getByLabel('Amount')).toHaveValue('550');
    await overview.click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(Number((await user.payments())[0].amount)).toBe(500);
  });

  test('keeps what is typed while a save is on its way', async ({ page, user }) => {
    const { id } = await user.addPayment({ name: 'Gym', amount: 500, currency: 'INR', frequency: 'monthly', start_date: '2027-02-20' });
    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(`${API_URL}/api/recurring-payments/${id}`, async (route) => {
      await held;
      await route.fallback();
    });
    const form = detailsForm(page);
    await form.getByLabel('Amount').fill('550');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await form.getByLabel('Name').fill('City gym');
    answer();
    await expect(notice(page)).toContainText('Saved');
    await expect(form.getByLabel('Name')).toHaveValue('City gym');
    await expect(form.getByLabel('Amount')).toHaveValue('550');
    await saveDetails(page);
    expect((await user.payments())[0]).toMatchObject({ name: 'City gym', amount: 550 });
  });

  test('shows a currency only an assistant can add', async ({ page, user }) => {
    const { id } = await user.addPayment({ name: 'Netflix', amount: 20, currency: 'SGD', frequency: 'monthly', start_date: '2027-02-20' });
    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    await expect(detailsForm(page).getByLabel('Currency').locator('option:checked')).toHaveText('SGD');
  });

  test('a failed load is not "not found", and can be tried again', async ({ page, user }) => {
    const { id } = await user.addPayment({ name: 'Gym', amount: 500, currency: 'INR', frequency: 'monthly', start_date: '2027-02-20' });
    let down = true;
    await page.route(`${API_URL}/api/recurring-payments`, (route) => (down ? route.abort() : route.fallback()));
    for (const path of ['/dashboard', '/dashboard/subscriptions', `/dashboard/payment?id=${id}`]) {
      await gotoDashboard(page, path);
      await expect(page.getByRole('heading', { name: 'Couldn’t load your payments' })).toBeVisible();
      await expect(page.getByText(/Nothing tracked yet|Not found/)).toHaveCount(0);
    }
    down = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Gym', level: 1 })).toBeVisible();
  });
});
