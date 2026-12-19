import {
  test,
  expect,
  detailsForm,
  gotoDashboard,
  headerAdd,
  newPaymentForm,
  saveDetails,
  type TestUser,
} from './fixtures';

// Bills, on TODAY = Wed 10 Feb 2027 with 1 USD = 80 INR = 4 AED (AED 1 = ₹20).
//
//  name   kind               billed                       per month (INR)
//  Rent   subscription       ₹24,000 / month (31st)       24,000
//  du     bill, fixed        AED 300 / month (3rd)        6,000
//  Gas    bill, varies       bills AED 120 (9 Jan),       2,200
//                            AED 100 (9 Feb)
//
//  Gas in 2027: AED 220 posted + 10 more charges at the AED 110 average
//               = AED 1,320 (₹26,400), so AED 110 (₹2,200) a month.
//  Monthly  ₹32,200; 2027 ₹3,86,400 = subscriptions ₹2,88,000
//           + bills ₹76,400 (du ₹72,000 + Gas posted ₹4,400) + est. ₹22,000
//           So far ₹40,400: Rent 31 Jan, du 3 Jan and 3 Feb, both Gas bills.
//  Next 30 days  Rent 28 Feb ₹24,000 · du 3 Mar ₹6,000 · Gas 9 Mar AED 100
//                (last bill, ₹2,000) = ≈ ₹32,000
async function seedBills(user: TestUser) {
  await user.addPayment({
    name: 'Rent',
    amount: 24000,
    currency: 'INR',
    frequency: 'monthly',
    start_date: '2026-10-31',
    category: 'Housing',
  });
  await user.addPayment({
    name: 'du',
    amount: 300,
    currency: 'AED',
    frequency: 'monthly',
    start_date: '2027-01-03',
    category: 'Utilities',
    kind: 'bill',
    amount_type: 'fixed',
  });
  // Recorded with its first bill, AED 120 on 9 Jan.
  const gas = await user.addPayment({
    name: 'Gas',
    amount: 120,
    currency: 'AED',
    frequency: 'monthly',
    start_date: '2027-01-09',
    category: 'Utilities',
    kind: 'bill',
    amount_type: 'variable',
  });
  await user.postBill({ payment_id: gas.id, amount: 100, due_date: '2027-02-09' });
  return gas;
}

const PAST_CHARGES: Record<string, [string, number][]> = {
  Rent: [['2027-01-31', 24000]],
  du: [['2027-01-03', 300], ['2027-02-03', 300]],
};

/** An agenda row: its link, and the amount button when the bill is an estimate. */
function comingUpRow(page: import('@playwright/test').Page, name: string) {
  return page
    .getByRole('region', { name: 'Coming up' })
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
}

test.describe('bills', () => {
  test('the hero counts posted bills and estimates the rest of the year', async ({ page, user }) => {
    await seedBills(user);
    await user.stubCharges(page, PAST_CHARGES);
    await gotoDashboard(page);

    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹32,200a month');
    await expect(hero).toContainText(
      "In 2027 you'll spend ₹3,86,400 across 1 subscription and 2 bills: ₹40,400 so far, ₹3,46,000 still to come.",
    );
    await expect(hero).toContainText('Subscriptions ₹2,88,000');
    await expect(hero).toContainText('Bills ₹76,400');
    await expect(hero).toContainText('Bills still to come, est. ₹22,000');
    await expect(hero).toContainText('billed as₹24,000/moAED 410/mo');
    await expect(hero).toContainText('Next 30 days · 3 charges≈ ₹32,000');
  });

  test('upcoming charges use the last bill for a bill that varies', async ({ page, user }) => {
    await seedBills(user);
    await gotoDashboard(page);

    const gas = comingUpRow(page, 'Gas');
    await expect(gas).toContainText('last bill AED 100');
    await expect(gas.getByRole('button')).toHaveText('₹2,000');

    const du = comingUpRow(page, 'du');
    await expect(du).toContainText('AED 300 ₹6,000');
    await expect(du).not.toContainText('last bill');

    // Only the estimate can be posted.
    const comingUp = page.getByRole('region', { name: 'Coming up' });
    await expect(comingUp.getByRole('button', { name: /^Post a bill for/ })).toHaveCount(1);
  });

  test('breaks the year down per bill', async ({ page, user }) => {
    await seedBills(user);
    await user.stubCharges(page, PAST_CHARGES);
    await gotoDashboard(page);

    const card = page.getByRole('region', { name: 'Bills in 2027' });
    await expect(card.getByRole('listitem')).toHaveText([
      'du₹72,000Fixed · AED 300 monthly',
      'Gas₹26,400Varies · 2 posted, 10 est. at avg AED 110₹22,000 est.',
    ]);
    await expect(card).toContainText('All bills₹98,400');

    // Categories use the projected month too.
    await expect(page.getByRole('region', { name: 'Where it goes' }).getByRole('listitem')).toHaveText([
      'Housing75%₹24,000',
      'Utilities25%₹8,200',
    ]);
  });

  test('posts a new bill in place, from the agenda row', async ({ page, user }) => {
    const gas = await seedBills(user);
    await gotoDashboard(page);

    const toggle = page.getByRole('button', { name: 'Post a bill for Gas' });
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Cancel posting a bill for Gas' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const panel = page.getByRole('region', { name: 'Post a bill: Gas' });
    await expect(panel.getByLabel('Due on')).toHaveValue('2027-03-09');
    await expect(panel.getByLabel('Amount on this bill (AED)')).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Esc closes it; opening again starts fresh.
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await toggle.click();

    await panel.getByLabel('Amount on this bill (AED)').fill('95');
    await panel.getByRole('button', { name: 'Post bill' }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Bill posted for 9 Mar');

    // Posted means dealt with: the charge leaves the list and its total...
    await expect(comingUpRow(page, 'Gas')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Monthly spend' })).toContainText('Next 30 days · 2 charges₹30,000');

    // ...and the year: AED 315 posted + 9 × AED 105 = AED 1,260 → ₹2,100 a month.
    await expect(page.getByRole('region', { name: 'Monthly spend' })).toContainText('₹32,100a month');

    const bills = (await user.bills()).filter((bill) => bill.payment_id === gas.id);
    expect(bills.map((bill) => [bill.due_date, Number(bill.amount)])).toEqual([
      ['2027-03-09', 95],
      ['2027-02-09', 100],
      ['2027-01-09', 120],
    ]);
    const saved = (await user.payments()).find((payment) => payment.id === gas.id);
    expect(Number(saved?.amount)).toBe(95);
  });

  test('a bill posted before its charge date settles that charge', async ({ page, user }) => {
    // Charged on the 25th; February's bill came, and was posted, on the 9th.
    const ista = await user.addPayment({
      name: 'ista',
      amount: 300,
      currency: 'AED',
      frequency: 'monthly',
      start_date: '2027-01-25',
      category: 'Utilities',
      kind: 'bill',
      amount_type: 'variable',
    });
    await gotoDashboard(page);
    await expect(comingUpRow(page, 'ista')).toContainText('last bill AED 300');

    await user.postBill({ payment_id: ista.id, amount: 361, due_date: '2027-02-09' });
    await page.reload();
    await expect(page.getByText('No charges in the next 30 days.')).toBeVisible();

    await gotoDashboard(page, `/dashboard/payment?id=${ista.id}`);
    await expect(page.locator('dl > div').filter({ hasText: /^Next charge/ })).toContainText('25 Mar');
    await expect(page.getByRole('region', { name: 'Post a bill' }).getByLabel('Due on')).toHaveValue('2027-03-25');
  });

  test('a yearly bill paid years ahead is not pending, and charts by year', async ({ page, user }) => {
    const vpn = await user.addPayment({
      name: 'VPN',
      amount: 60,
      currency: 'USD',
      frequency: 'yearly',
      start_date: '2027-02-20',
      category: 'Tech',
      kind: 'bill',
      amount_type: 'variable',
    });
    await user.postBill({ payment_id: vpn.id, amount: 70, due_date: '2028-02-20' });
    await gotoDashboard(page);
    await expect(page.getByText('No charges in the next 30 days.')).toBeVisible();

    await gotoDashboard(page, '/dashboard/subscriptions');
    await expect(page.getByRole('row').filter({ hasText: 'VPN' })).toContainText('20 Feb 2029');

    await page.getByRole('link', { name: 'VPN' }).click();
    await expect(page.locator('dl > div').filter({ hasText: /^Next charge/ })).toContainText('20 Feb, 2029');
    const stats = page.getByRole('region', { name: '2024 to 2028' });
    await expect(stats.getByRole('img')).toHaveAccessibleName('2 years with bills, from $60 to $70');
    await expect(stats).toContainText('Average a year$65');
    await expect(stats).toContainText('5-year total$130');
    await expect(page.getByRole('region', { name: 'Post a bill' }).getByLabel('Due on')).toHaveValue('2029-02-20');
  });

  test("a bill's page shows its numbers and every bill, and posts too", async ({ page, user }) => {
    const gas = await seedBills(user);
    for (const [due_date, amount] of [
      ['2026-10-09', 90],
      ['2026-11-09', 95],
      ['2026-12-09', 110],
    ] as const) {
      await user.postBill({ payment_id: gas.id, amount, due_date });
    }
    await gotoDashboard(page);
    await comingUpRow(page, 'Gas').getByRole('link').click();

    await expect(page.getByRole('heading', { name: 'Gas', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Overview' }).last()).toHaveAttribute('href', '/dashboard');
    await expect(page.getByText('estimate from your last bill')).toBeVisible();
    await expect(page.locator('dl > div').filter({ hasText: /^Last charge/ })).toContainText('9 FebAED 100');

    const stats = page.getByRole('region', { name: 'Last 12 months' });
    await expect(stats).toContainText('Last billAED 100');
    await expect(stats).toContainText('2027 averageAED 110');
    await expect(stats).toContainText('2027 so farAED 220');
    await expect(stats.getByRole('img')).toHaveAccessibleName('5 months with bills, from AED 90 to AED 120');

    // Every bill, not just the latest few, by year.
    const all = page.getByRole('region', { name: 'All bills' });
    await expect(all.getByRole('region', { name: 'Bills in 2027' }).getByRole('listitem')).toHaveText([
      /^9\sFeb\s2027\s*AED\s100/,
      /^9\sJan\s2027\s*AED\s120/,
    ]);
    await expect(all.getByRole('region', { name: 'Bills in 2026' }).getByRole('listitem')).toHaveText([
      /^9\sDec\s2026/,
      /^9\sNov\s2026/,
      /^9\sOct\s2026/,
    ]);

    const post = page.getByRole('region', { name: 'Post a bill' });
    await expect(post.getByLabel('Due on')).toHaveValue('2027-03-09');
    await post.getByLabel('Amount on this bill (AED)').fill('97');
    await post.getByRole('button', { name: 'Post bill' }).click();
    await expect(all.getByRole('region', { name: 'Bills in 2027' }).getByRole('listitem').first()).toHaveText(
      /^9\sMar\s2027\s*AED\s97/,
    );
    await expect(stats).toContainText('Last billAED 97');
  });

  test('removing a bill falls back to the one before', async ({ page, user }) => {
    await seedBills(user);
    await gotoDashboard(page);
    await comingUpRow(page, 'Gas').getByRole('link').click();

    const all = page.getByRole('region', { name: 'All bills' });
    await all.getByRole('button', { name: 'Remove the 9 Feb 2027 bill' }).click();
    await all.getByRole('button', { name: 'Confirm removing the 9 Feb 2027 bill' }).click();
    await expect(all.getByRole('listitem')).toHaveText([/^9\sJan\s2027\s*AED\s120/]);
    await expect(page.getByRole('region', { name: 'Last 12 months' })).toContainText('Last billAED 120');

    await page.getByRole('link', { name: 'Overview' }).last().click();
    await expect(comingUpRow(page, 'Gas')).toContainText('last bill AED 120');
  });

  test('adds a bill that varies, then opens its page', async ({ page, user }) => {
    await gotoDashboard(page);
    await headerAdd(page).click();
    await newPaymentForm(page).getByRole('radio', { name: 'Bill' }).click();

    const form = newPaymentForm(page, 'bill');
    await expect(page.getByRole('heading', { name: 'New bill', level: 1 })).toBeVisible();
    await expect(form.getByRole('radio', { name: /^Fixed/ })).toBeChecked();
    await form.getByRole('radio', { name: /^Varies/ }).check();

    await expect(form.getByLabel('Name')).toHaveAttribute('placeholder', 'Phone, internet, gas…');
    await form.getByLabel('Name').fill('Brothers Gas');
    await form.getByLabel('Latest bill amount').fill('116.14');
    await form.getByLabel('Currency').selectOption('AED');
    await expect(form).toContainText('Upcoming charges use it until you post the next one.');
    // Bills default to Utilities.
    await expect(form.getByLabel('Category')).toHaveValue('Utilities');
    await form.getByLabel('Latest bill due on').fill('2027-02-09');
    await expect(form).toContainText('Next, its page opens');
    await form.getByRole('button', { name: 'Add bill' }).click();

    // A bill that varies lands on its own page, ready for earlier bills.
    await expect(page).toHaveURL(/\/dashboard\/payment\?id=/);
    await expect(page.getByRole('heading', { name: 'Brothers Gas', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Post a bill' })).toBeVisible();
    // By its text: Next's dev "Rendering…" badge is a status too.
    await expect(page.getByRole('status').filter({ hasText: 'Added Brothers Gas' })).toBeVisible();

    await page.getByRole('link', { name: 'Overview' }).last().click();
    await expect(comingUpRow(page, 'Brothers Gas')).toContainText('last bill AED 116');

    const [saved] = await user.payments();
    expect(saved).toMatchObject({
      name: 'Brothers Gas',
      currency: 'AED',
      kind: 'bill',
      amount_type: 'variable',
      category: 'Utilities',
      start_date: '2027-02-09',
    });
    const bills = await user.bills();
    expect(bills.map((bill) => [bill.due_date, Number(bill.amount)])).toEqual([['2027-02-09', 116.14]]);
  });

  test('a fixed bill goes back where it started', async ({ page, user }) => {
    await gotoDashboard(page, '/dashboard/subscriptions');
    await headerAdd(page).click();
    await newPaymentForm(page).getByRole('radio', { name: 'Bill' }).click();
    const form = newPaymentForm(page, 'bill');
    await form.getByLabel('Name').fill('Phone');
    await form.getByLabel('Amount', { exact: true }).fill('499');
    await form.getByRole('button', { name: 'Add bill' }).click();
    await expect(page).toHaveURL(/\/dashboard\/subscriptions$/);
    expect((await user.payments())[0]).toMatchObject({ kind: 'bill', amount_type: 'fixed' });
  });

  test('a subscription never varies, whatever was picked on the way', async ({ page, user }) => {
    await gotoDashboard(page);
    await headerAdd(page).click();
    await newPaymentForm(page).getByRole('radio', { name: 'Bill' }).click();
    const bill = newPaymentForm(page, 'bill');
    await bill.getByRole('radio', { name: /^Varies/ }).check();
    await bill.getByRole('radio', { name: 'Subscription' }).click();

    const subscription = newPaymentForm(page);
    await expect(subscription.getByRole('radio', { name: /^Varies/ })).toHaveCount(0);
    await subscription.getByLabel('Name').fill('Netflix');
    await subscription.getByLabel('Amount').fill('649');
    await subscription.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const [saved] = await user.payments();
    expect(saved).toMatchObject({ name: 'Netflix', kind: 'subscription', amount_type: 'fixed' });
  });

  test('editing a variable bill corrects its latest bill', async ({ page, user }) => {
    const gas = await seedBills(user);
    await gotoDashboard(page);

    await comingUpRow(page, 'Gas').getByRole('link').click();
    const form = detailsForm(page);
    await expect(form.getByRole('radio', { name: /^Varies/ })).toBeChecked();
    await expect(form.getByLabel('Latest bill amount')).toHaveValue('100');
    // The date is still where the bill started, not its latest bill.
    await expect(form.getByLabel('First charge date')).toHaveValue('2027-01-09');
    await expect(form.getByLabel('Latest bill due on')).toHaveCount(0);
    await expect(form).toContainText('To add a new bill, use Post a bill on this page.');
    await form.getByLabel('Latest bill amount').fill('104');
    await saveDetails(page);

    await expect
      .poll(async () =>
        (await user.bills())
          .filter((bill) => bill.payment_id === gas.id)
          .map((bill) => [bill.due_date, Number(bill.amount)]),
      )
      .toEqual([
        ['2027-02-09', 104],
        ['2027-01-09', 120],
      ]);
    await expect(page.getByRole('region', { name: 'All bills' }).getByRole('listitem').first()).toHaveText(
      /^9\sFeb\s2027\s*AED\s104/,
    );
  });

  test('posting a bill keeps unsaved edits and follows the new amount', async ({ page, user }) => {
    await seedBills(user);
    await gotoDashboard(page);
    await comingUpRow(page, 'Gas').getByRole('link').click();

    const form = detailsForm(page);
    await form.getByLabel('Name').fill('Gas (DEWA)');
    const post = page.getByRole('region', { name: 'Post a bill' });
    await post.getByLabel('Amount on this bill (AED)').fill('130');
    await post.getByRole('button', { name: 'Post bill' }).click();

    // The amount follows the latest bill; the name edit is still pending.
    await expect(form.getByLabel('Latest bill amount')).toHaveValue('130');
    await expect(form.getByLabel('Name')).toHaveValue('Gas (DEWA)');
    await saveDetails(page);
    const gas = (await user.payments()).find((payment) => payment.name === 'Gas (DEWA)');
    expect(Number(gas?.amount)).toBe(130);
  });

  test('the API only takes bills for bills that vary', async ({ user }) => {
    const rent = await user.addPayment({
      name: 'Rent',
      amount: 24000,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2026-10-31',
    });
    await expect(user.postBill({ payment_id: rent.id, amount: 100 })).rejects.toThrow(
      /only bills whose amount varies take posted bills/,
    );
  });
});
