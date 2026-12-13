import { test, expect, addDialog, gotoDashboard, type TestUser } from './fixtures';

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
//  Next 30 days  Rent 28 Feb ₹24,000 · du 3 Mar ₹6,000 · Gas 9 Mar ~AED 100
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

function comingUpRow(page: import('@playwright/test').Page, name: string) {
  // Accessible names read "09 Mar Gas tue …": the date tile, then the name.
  return page
    .getByRole('region', { name: 'Coming up' })
    .getByRole('button', { name: new RegExp(`^\\d+\\s*\\w+\\s+${name}\\s`) });
}

test.describe('bills', () => {
  test('the hero counts posted bills and estimates the rest of the year', async ({ page, user }) => {
    await seedBills(user);
    await gotoDashboard(page);

    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹32,200a month');
    await expect(hero).toContainText('In 2027 that comes to ₹3,86,400 across 1 subscription and 2 bills.');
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
    await expect(gas).toContainText('bill · varies');
    await expect(gas).toContainText('~AED 100');
    await expect(gas).toContainText('last bill · ≈ ₹2,000');

    const du = comingUpRow(page, 'du');
    await expect(du).toContainText('bill · fixed');
    await expect(du).toContainText('AED 300≈ ₹6,000');
    await expect(du).not.toContainText('~');

    // Only the estimate can be posted.
    const comingUp = page.getByRole('region', { name: 'Coming up' });
    await expect(comingUp.getByRole('button', { name: /^Post a bill for/ })).toHaveCount(1);
    await expect(comingUp).toContainText('use your last bill until the new one is posted');
  });

  test('breaks the year down per bill', async ({ page, user }) => {
    await seedBills(user);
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

  test('posts a new bill from the agenda', async ({ page, user }) => {
    const gas = await seedBills(user);
    await gotoDashboard(page);

    await page.getByRole('button', { name: 'Post a bill for Gas' }).click();
    const dialog = page.getByRole('dialog', { name: 'Post a bill: Gas' });
    await expect(dialog.getByLabel('Due on')).toHaveValue('2027-03-09');
    await expect(dialog.getByLabel('Amount on this bill (AED)')).toBeFocused();

    // This year so far, and the history
    const year = dialog.getByRole('region', { name: '2027 bills' });
    await expect(year).toContainText('Last billAED 100');
    await expect(year).toContainText('2027 averageAED 110');
    await expect(year).toContainText('2027 so farAED 220');
    await expect(year.getByRole('img')).toHaveAccessibleName('2 bills posted in 2027, averaging AED 110');
    await expect(dialog.getByRole('region', { name: 'Recent bills' }).getByRole('listitem')).toHaveText([
      /^9\sFeb\s2027\s*AED\s100/,
      /^9\sJan\s2027\s*AED\s120/,
    ]);

    await dialog.getByLabel('Amount on this bill (AED)').fill('95');
    await dialog.getByRole('button', { name: 'Post bill' }).click();
    await expect(dialog).toBeHidden();

    // The posted amount replaces the estimate...
    const row = comingUpRow(page, 'Gas');
    await expect(row).toContainText('AED 95');
    await expect(row).toContainText('posted · ≈ ₹1,900');
    await expect(row).not.toContainText('~');
    await expect(page.getByRole('button', { name: 'Post a bill for Gas' })).toHaveCount(0);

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

  test('removing a bill falls back to the one before', async ({ page, user }) => {
    await seedBills(user);
    await gotoDashboard(page);

    await page.getByRole('button', { name: 'Post a bill for Gas' }).click();
    const dialog = page.getByRole('dialog', { name: 'Post a bill: Gas' });
    await dialog.getByRole('button', { name: 'Remove the 9 Feb 2027 bill' }).click();
    await dialog.getByRole('button', { name: 'Confirm removing the 9 Feb 2027 bill' }).click();
    await expect(dialog.getByRole('region', { name: 'Recent bills' }).getByRole('listitem')).toHaveText([
      /^9\sJan\s2027\s*AED\s120/,
    ]);
    await expect(dialog.getByRole('region', { name: '2027 bills' })).toContainText('Last billAED 120');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await expect(comingUpRow(page, 'Gas')).toContainText('~AED 120');
  });

  test('recent bills lists the latest four', async ({ page, user }) => {
    const gas = await seedBills(user);
    for (const [due_date, amount] of [
      ['2026-10-09', 90],
      ['2026-11-09', 95],
      ['2026-12-09', 110],
    ] as const) {
      await user.postBill({ payment_id: gas.id, amount, due_date });
    }
    await gotoDashboard(page);

    await page.getByRole('button', { name: 'Post a bill for Gas' }).click();
    const dialog = page.getByRole('dialog', { name: 'Post a bill: Gas' });
    await expect(dialog.getByRole('region', { name: 'Recent bills' }).getByRole('listitem')).toHaveText([
      /^9\sFeb\s2027/,
      /^9\sJan\s2027/,
      /^9\sDec\s2026/,
      /^9\sNov\s2026/,
    ]);
  });

  test('adds a bill that varies with its latest bill', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.locator('header').getByRole('button', { name: 'Add' }).click();
    await addDialog(page).getByRole('radio', { name: 'Bill' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add a bill' });
    await expect(dialog.getByRole('radio', { name: /^Fixed/ })).toBeChecked();
    await dialog.getByRole('radio', { name: /^Varies/ }).check();

    await expect(dialog.getByLabel('Name')).toHaveAttribute('placeholder', 'Phone, internet, gas…');
    await dialog.getByLabel('Name').fill('Brothers Gas');
    await dialog.getByLabel('Latest bill amount').fill('116.14');
    await dialog.getByLabel('Currency').selectOption('AED');
    await expect(dialog).toContainText('Upcoming charges use it until you post the next one.');
    // Bills default to Utilities; the due date sits under the opened details.
    await expect(dialog.getByLabel('Category')).toHaveValue('Utilities');
    await dialog.getByLabel('Latest bill due on').fill('2027-02-09');
    await dialog.getByRole('button', { name: 'Add bill' }).click();
    await expect(dialog).toBeHidden();

    await expect(comingUpRow(page, 'Brothers Gas')).toContainText('~AED 116');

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

  test('a subscription never varies, whatever was picked on the way', async ({ page, user }) => {
    await gotoDashboard(page);
    await page.locator('header').getByRole('button', { name: 'Add' }).click();
    await addDialog(page).getByRole('radio', { name: 'Bill' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a bill' });
    await dialog.getByRole('radio', { name: /^Varies/ }).check();
    await dialog.getByRole('radio', { name: 'Subscription' }).click();

    const subscription = addDialog(page);
    await expect(subscription.getByRole('radio', { name: /^Varies/ })).toHaveCount(0);
    await subscription.getByLabel('Name').fill('Netflix');
    await subscription.getByLabel('Amount').fill('649');
    await subscription.getByRole('button', { name: 'Add subscription' }).click();
    await expect(subscription).toBeHidden();

    const [saved] = await user.payments();
    expect(saved).toMatchObject({ name: 'Netflix', kind: 'subscription', amount_type: 'fixed' });
    expect(await user.bills()).toEqual([]);
  });

  test("editing a variable bill corrects its latest bill or posts a new one", async ({ page, user }) => {
    const gas = await seedBills(user);
    await gotoDashboard(page);

    await comingUpRow(page, 'Gas').click();
    const edit = page.getByRole('dialog', { name: 'Edit bill' });
    await expect(edit.getByRole('radio', { name: /^Varies/ })).toBeChecked();
    await expect(edit.getByLabel('Latest bill amount')).toHaveValue('100');
    // The date is still where the bill started, not its latest bill.
    await expect(edit.getByLabel('First / next charge date')).toHaveValue('2027-01-09');
    await expect(edit.getByLabel('Latest bill due on')).toHaveCount(0);
    await edit.getByLabel('Latest bill amount').fill('104');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(edit).toBeHidden();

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

    // "Post a new bill" hands over to the post dialog.
    await comingUpRow(page, 'Gas').click();
    await page.getByRole('dialog', { name: 'Edit bill' }).getByRole('button', { name: 'Post a new bill' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit bill' })).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Post a bill: Gas' })).toBeVisible();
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
