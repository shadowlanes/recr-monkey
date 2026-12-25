import type { Page } from '@playwright/test';
import {
  test,
  expect,
  comingUpRows,
  detailsForm,
  errorBanner,
  gotoDashboard,
  headerAdd,
  inDays,
  newPaymentForm,
  saveDetails,
  type TestUser,
} from './fixtures';
import { callMcp } from './oauth';

// Who makes the payment, and transfers, on TODAY = Wed 10 Feb 2027 with
// 1 USD = 80 INR = 4 AED (AED 1 = ₹20).
//
//  name       kind              who      billed                    on the list
//  Spotify    subscription      autopay  $10 / month (15th)        15 Feb ₹800
//  Landlord   bill, fixed       you pay  ₹20,000 / month (5th)     5 Feb, late; 5 Mar
//  DEWA       bill, varies      you pay  AED 400 (17 Jan, paid)    17 Feb ₹8,000, last bill
//  Visa card  transfer, varies  you pay  AED 1,000 (20 Jan, paid)  20 Feb ₹20,000, last bill
//
//  You pay in 30 days  20,000 + 20,000 + 8,000 + 20,000 = ₹68,000, autopay ₹800
//  Monthly             800 + 20,000 + 8,000 = ₹28,800; transfers ₹20,000 apart
async function seedPaying(page: Page, user: TestUser) {
  await user.addPayment({
    name: 'Spotify', amount: 10, currency: 'USD', frequency: 'monthly', start_date: '2027-01-15', category: 'Entertainment',
  });
  const landlord = await user.addPayment({
    name: 'Landlord', amount: 20000, currency: 'INR', frequency: 'monthly', start_date: '2027-01-05', category: 'Housing', kind: 'bill',
  });
  const dewa = await user.addPayment({
    name: 'DEWA', amount: 400, currency: 'AED', frequency: 'monthly', start_date: '2027-01-17', category: 'Utilities',
    kind: 'bill', amount_type: 'variable',
  });
  await user.postBill({ payment_id: dewa.id, amount: 400, due_date: '2027-01-17', paid: true });
  const visa = await user.addPayment({
    name: 'Visa card', amount: 1000, currency: 'AED', frequency: 'monthly', start_date: '2027-01-20',
    kind: 'transfer', amount_type: 'variable',
  });
  await user.postBill({ payment_id: visa.id, amount: 1000, due_date: '2027-01-20', paid: true });
  await user.stubPaySince(page, '2027-02-01');
  return { landlord, dewa, visa };
}

const LATE_RENT: Record<string, [string, number, boolean?][]> = {
  Spotify: [['2027-01-15', 10]],
  Landlord: [['2027-01-05', 20000], ['2027-02-05', 20000, false]],
};

const hero = (page: Page) => page.getByRole('region', { name: 'Monthly spend' });
const dueSection = (page: Page) => page.getByRole('region', { name: /^(Due|Late|Paid)/ });

test.describe('overview', () => {
  test('tells what the user pays from autopay, late first', async ({ page, user }) => {
    await seedPaying(page, user);
    await user.stubCharges(page, LATE_RENT);
    await gotoDashboard(page);

    const rows = comingUpRows(page);
    await expect(rows).toHaveText([
      /^5 Late\s*Landlord\s*Housing\s*5 days late\s*₹20,000$/,
      /^15 Mon\s*Spotify\s*Entertainment\s*\$10\s*₹800$/,
      /^17 Wed\s*DEWA\s*Utilities\s*last bill · AED\s400\s*₹8,000$/,
      /^20 Sat\s*Visa card\s*Transfer\s*not spending · last bill · AED\s1,000\s*₹20,000$/,
      /^5 Fri\s*Landlord\s*Housing\s*₹20,000$/,
    ]);
    for (const [index, label] of ['You pay', 'Autopay', 'You pay', 'You pay', 'You pay'].entries()) {
      await expect(rows.nth(index).getByRole('img', { name: label })).toBeVisible();
    }

    await expect(rows.getByRole('button')).toHaveCount(0);
    const comingUp = page.getByRole('region', { name: 'Coming up' });
    await expect(comingUp).toContainText('Februaryyou pay ₹48,000 · autopay ₹800');
    await expect(comingUp).toContainText('Marchyou pay ₹20,000');

    await expect(hero(page).getByLabel('Next 30 days')).toHaveText(
      'You pay in 30 days≈ ₹68,000Autopay in 30 days₹800',
    );
    const next = hero(page).getByRole('link', { name: /Next for you to pay/ });
    await expect(next).toContainText('Landlord5 days late');
  });

  test('filters by who pays', async ({ page, user }) => {
    await seedPaying(page, user);
    await user.stubCharges(page, LATE_RENT);
    await gotoDashboard(page);

    const filter = page.getByRole('group', { name: 'Show' });
    await expect(filter.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await filter.getByRole('button', { name: 'You pay 4' }).click();
    await expect(comingUpRows(page)).toHaveCount(4);
    await expect(comingUpRows(page, 'Spotify')).toHaveCount(0);
    await filter.getByRole('button', { name: 'Autopay' }).click();
    await expect(comingUpRows(page)).toHaveText([/Spotify/]);
    await filter.getByRole('button', { name: 'All' }).click();
    await expect(comingUpRows(page)).toHaveCount(5);
  });

  test('no filter when everything is paid the same way', async ({ page, user }) => {
    await user.addPayment({ name: 'Spotify', amount: 10, currency: 'USD', frequency: 'monthly', start_date: '2027-02-15' });
    await gotoDashboard(page);
    await expect(comingUpRows(page)).toHaveCount(1);
    await expect(page.getByRole('group', { name: 'Show' })).toHaveCount(0);
    await expect(hero(page).getByRole('link', { name: /Next up/ })).toContainText('Spotify');
  });

  test('transfers are due, but in no spending number', async ({ page, user }) => {
    await seedPaying(page, user);
    await user.stubCharges(page, LATE_RENT);
    await gotoDashboard(page);

    await expect(hero(page)).toContainText('₹28,800a month');
    await expect(hero(page)).toContainText('across 1 subscription and 2 bills');
    await expect(hero(page)).toContainText('Not counted: ₹20,000 a month in transfers');

    const where = page.getByRole('region', { name: 'Where it goes' });
    await expect(where.getByRole('listitem')).toHaveText([
      'Housing69%₹20,000',
      'Utilities28%₹8,000',
      'Entertainment3%₹800',
    ]);
    await expect(where).toContainText('TransfersNot spending, so not in the bar₹20,000');
    await expect(page.getByRole('region', { name: 'Bills in 2027' }).getByRole('listitem')).toHaveText([/^Landlord/, /^DEWA/]);
  });
});

test.describe("a payment's page", () => {
  test('marks a bill paid with its last amount, and undoes it', async ({ page, user }) => {
    const { dewa } = await seedPaying(page, user);
    await gotoDashboard(page);
    await comingUpRows(page, 'DEWA').getByRole('link').click();

    const due = dueSection(page);
    await expect(due.getByRole('heading')).toHaveText('Due Wednesday, 17 February');
    await expect(due).toContainText('AED 400 is your last bill');
    const amount = due.getByLabel('Amount on this bill (AED)');
    await expect(amount).toHaveValue('400');
    await amount.fill('412.5');
    await due.getByRole('button', { name: 'Mark paid' }).click();

    await expect(due.getByRole('heading')).toHaveText(/^Paid: AED\s413/);
    await expect(due).toContainText('The next one is due Wednesday, 17 March.');
    const february = async () =>
      (await user.bills())
        .filter((bill) => bill.payment_id === dewa.id && bill.due_date === '2027-02-17')
        .map((bill) => [Number(bill.amount), bill.paid]);
    expect(await february()).toEqual([[412.5, true]]);
    // It is the latest bill now, so the next estimate uses it.
    await expect(detailsForm(page).getByLabel('Latest bill amount')).toHaveValue('412.5');

    await due.getByRole('button', { name: 'Undo' }).click();
    await expect(due.getByRole('heading')).toHaveText('Due Wednesday, 17 February');
    await expect(due).toContainText('It stays on your list until you mark it paid.');
    expect(await february()).toEqual([[412.5, false]]);

    await due.getByRole('button', { name: 'Mark paid' }).click();
    await expect(due.getByRole('heading')).toHaveText(/^Paid/);
    await page.getByRole('link', { name: 'Overview' }).last().click();
    await expect(comingUpRows(page, 'Visa card')).toHaveCount(1);
    await expect(comingUpRows(page, 'DEWA')).toHaveCount(0);
  });

  test('saves a bill that is not paid yet: it stays on the list, no longer an estimate', async ({ page, user }) => {
    const { dewa } = await seedPaying(page, user);
    await gotoDashboard(page);
    await comingUpRows(page, 'DEWA').getByRole('link').click();

    const due = dueSection(page);
    await due.getByLabel('Amount on this bill (AED)').fill('450');
    await due.getByRole('button', { name: 'Not paid yet, save amount' }).click();
    await expect(due).toContainText('The bill is in.');
    await expect(due.getByLabel('Due on')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'All bills' }).getByRole('listitem').first()).toHaveText(
      /^17\sFeb\s2027\s*not paid\s*AED\s450/,
    );

    await page.getByRole('link', { name: 'Overview' }).last().click();
    await expect(comingUpRows(page, 'DEWA')).toHaveText(/Utilities\s*AED\s450\s*₹9,000$/);

    await comingUpRows(page, 'DEWA').getByRole('link').click();
    await due.getByRole('button', { name: 'Mark paid' }).click();
    await expect(due.getByRole('heading')).toHaveText(/^Paid: AED\s450/);
    expect((await user.bills()).filter((bill) => bill.payment_id === dewa.id)).toHaveLength(2);
  });

  test('a bill that came in at the last amount can still be marked paid', async ({ page, user }) => {
    const { dewa } = await seedPaying(page, user);
    await gotoDashboard(page, `/dashboard/payment?id=${dewa.id}`);
    const due = dueSection(page);
    await due.getByRole('button', { name: 'Not paid yet, save amount' }).click();
    await expect(due).toContainText('The bill is in.');
    await due.getByRole('button', { name: 'Mark paid' }).click();
    await expect(due.getByRole('heading')).toHaveText(/^Paid: AED\s400/);

    // Removed below, it is no longer "Paid" up here.
    const bills = page.getByRole('region', { name: 'All bills' });
    await bills.getByRole('button', { name: 'Remove the 17 Feb 2027 bill' }).click();
    await bills.getByRole('button', { name: 'Confirm removing the 17 Feb 2027 bill' }).dblclick();
    await expect(due.getByRole('heading')).toHaveText('Due Wednesday, 17 February');
    await expect(errorBanner(bills)).toHaveCount(0);
  });

  test('a bill that never came in is late until it is dealt with', async ({ page, user }) => {
    const { dewa } = await seedPaying(page, user);
    await page.clock.setFixedTime(new Date('2027-02-19T10:00:00+05:30'));
    await gotoDashboard(page);
    await expect(comingUpRows(page, 'DEWA')).toHaveText([
      /^17 Late\s*DEWA\s*Utilities\s*2 days late · last bill/,
      /^17 Wed\s*DEWA/,
    ]);

    await comingUpRows(page, 'DEWA').first().getByRole('link').click();
    await expect(page.locator('dl > div').filter({ hasText: /^Late/ })).toContainText('17 Feb');
    const due = dueSection(page);
    await expect(due.getByRole('heading')).toHaveText('Late: was due Wednesday, 17 February');
    await due.getByRole('button', { name: 'Mark paid' }).click();
    await expect(due.getByRole('heading')).toHaveText(/^Paid: AED\s400/);
    expect((await user.bills()).find((b) => b.payment_id === dewa.id)).toMatchObject({ due_date: '2027-02-17', paid: true });
  });

  test('a fixed payment needs no amount; undoing one paid early forgets it', async ({ page, user }) => {
    const { landlord } = await seedPaying(page, user);
    const bills = async () => (await user.bills()).filter((bill) => bill.payment_id === landlord.id);
    await gotoDashboard(page);
    await comingUpRows(page, 'Landlord').getByRole('link').click();

    const due = dueSection(page);
    await expect(due.getByRole('heading')).toHaveText('Due Friday, 5 March');
    await expect(due.getByRole('spinbutton')).toHaveCount(0);
    await due.getByRole('button', { name: 'Mark paid' }).click();
    await expect(due).toContainText('The next one is due Monday, 5 April.');
    expect((await bills()).map((bill) => [bill.due_date, Number(bill.amount), bill.paid])).toContainEqual(['2027-03-05', 20000, true]);

    await due.getByRole('button', { name: 'Undo' }).click();
    await expect(due.getByRole('heading')).toHaveText('Due Friday, 5 March');
    expect((await bills()).map((bill) => bill.due_date)).not.toContain('2027-03-05');
  });

  test('refuses an amount of zero', async ({ page, user }) => {
    const { dewa } = await seedPaying(page, user);
    await gotoDashboard(page, `/dashboard/payment?id=${dewa.id}`);
    const due = dueSection(page);
    await due.getByLabel('Amount on this bill (AED)').fill('0');
    await due.getByRole('button', { name: 'Not paid yet, save amount' }).click();
    await expect(errorBanner(due)).toHaveText('A positive amount and a due date are required.');
  });

  test('switching to autopay stops asking', async ({ page, user }) => {
    const { landlord } = await seedPaying(page, user);
    await gotoDashboard(page, `/dashboard/payment?id=${landlord.id}`);
    await expect(dueSection(page)).toBeVisible();
    const form = detailsForm(page);
    await expect(form.getByRole('radio', { name: /^I pay it/ })).toBeChecked();
    await form.getByRole('radio', { name: /^Autopay/ }).check();
    await saveDetails(page);

    await expect(dueSection(page)).toHaveCount(0);
    await expect(page.locator('header').last()).toContainText('Autopay');
    await page.getByRole('link', { name: 'Overview' }).last().click();
    await expect(comingUpRows(page, 'Landlord').getByRole('img', { name: 'Autopay' })).toBeVisible();
    expect((await user.payments()).find((payment) => payment.id === landlord.id)?.autopay).toBe(true);
  });
});

test.describe('adding', () => {
  test('a transfer: no category, paid by hand, opens its page when it varies', async ({ page, user }) => {
    await gotoDashboard(page);
    await headerAdd(page).click();
    await newPaymentForm(page).getByRole('radio', { name: 'Transfer' }).click();

    const form = newPaymentForm(page, 'transfer');
    await expect(form).toContainText('never counted as spending');
    await expect(form.getByLabel('Category')).toHaveCount(0);
    await expect(form.getByRole('radio', { name: /^I pay it/ })).toBeChecked();
    await form.getByRole('radio', { name: /^Varies/ }).check();
    await form.getByLabel('Name').fill('Visa card');
    await form.getByLabel('Latest bill amount').fill('3000');
    await form.getByLabel('Currency').selectOption('AED');
    await form.getByLabel('Latest bill due on').fill('2027-02-20');
    await form.getByRole('button', { name: 'Add transfer' }).click();

    await expect(page.getByRole('heading', { name: 'Visa card', level: 1 })).toBeVisible();
    await expect(page.getByText('not counted as spending')).toBeVisible();
    expect((await user.payments())[0]).toMatchObject({
      kind: 'transfer', amount_type: 'variable', autopay: false, category: null,
    });
  });

  test('the user pays unless autopay is picked, whatever the kind', async ({ page, user }) => {
    await gotoDashboard(page);
    await headerAdd(page).click();
    const subscription = newPaymentForm(page);
    await expect(subscription.getByRole('radio', { name: /^I pay it/ })).toBeChecked();
    await expect(subscription.getByRole('radio', { name: /^Varies/ })).toHaveCount(0);
    await subscription.getByRole('radio', { name: 'Bill' }).click();
    const bill = newPaymentForm(page, 'bill');
    await expect(bill.getByRole('radio', { name: /^I pay it/ })).toBeChecked();
    await bill.getByRole('radio', { name: /^Autopay/ }).check();
    await bill.getByRole('radio', { name: 'Transfer' }).click();
    const transfer = newPaymentForm(page, 'transfer');
    await expect(transfer.getByRole('radio', { name: /^Autopay/ })).toBeChecked();

    await transfer.getByLabel('Name').fill('Savings');
    await transfer.getByLabel('Amount', { exact: true }).fill('5000');
    await transfer.getByRole('button', { name: 'Add transfer' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect((await user.payments())[0]).toMatchObject({ kind: 'transfer', amount_type: 'fixed', autopay: true });
  });
});

test('the list says who pays, and keeps transfers apart from the total', async ({ page, user }) => {
  await seedPaying(page, user);
  await user.stubCharges(page, LATE_RENT);
  await gotoDashboard(page, '/dashboard/subscriptions');

  const [main, transfers] = [page.getByRole('table').first(), page.getByRole('region', { name: 'Transfers' })];
  await expect(main.getByRole('row', { name: /Spotify/ })).toContainText('Autopay');
  await expect(main.getByRole('row', { name: /Landlord/ })).toContainText('You pay');
  await expect(main.getByRole('row', { name: /Landlord/ })).toContainText('5 Feb 2027 · late');
  await expect(main.getByRole('row', { name: /Total/ })).toContainText('₹28,800 /mo');
  await expect(main).not.toContainText('Visa card');
  await expect(transfers.getByRole('row', { name: /Visa card/ })).toContainText(/transfer · varies.*not counted/);
  await expect(transfers).toContainText('Not in the total above');
});

test.describe('over MCP', () => {
  test('an assistant adds a transfer, marks it paid and sees the split', async ({ user, request }) => {
    const write = await user.createApiKey('e2e assistant', 'write');
    const rpc = async (key: string, method: string, params: object = {}) => {
      const response = await callMcp(request, key, method, params);
      expect(response.status()).toBe(200);
      const text = await response.text();
      return JSON.parse(text.startsWith('{') ? text : text.split('data: ')[1]).result;
    };
    const call = async (name: string, args: object = {}) => {
      const result = await rpc(write, 'tools/call', { name, arguments: args });
      const text = result.content[0].text as string;
      return result.isError ? text : JSON.parse(text);
    };

    const due = inDays(5);
    await call('add_subscription', {
      name: 'Visa card', amount: 3000, currency: 'INR', frequency: 'monthly', start_date: due, kind: 'transfer',
    });
    await call('add_subscription', { name: 'Netflix', amount: 649, currency: 'INR', frequency: 'monthly', start_date: due, autopay: true });
    const rows = await user.payments();
    const visa = rows.find((row) => row.name === 'Visa card')!;
    const netflix = rows.find((row) => row.name === 'Netflix')!;
    expect([visa.kind, visa.autopay, netflix.autopay]).toEqual(['transfer', false, true]);

    const upcoming = await call('get_upcoming_charges', { days: 10 });
    expect(upcoming).toMatchObject({ to_pay_in_display_currency: 3000, autopay_in_display_currency: 649 });
    const summary = await call('get_spend_summary');
    expect(summary).toMatchObject({ monthly_total: 649, transfers: { count: 1, monthly_total: 3000 } });

    expect(await call('mark_paid', { payment_id: netflix.id })).toMatch(/autopay/);
    await call('mark_paid', { payment_id: visa.id });
    expect((await user.bills()).map((bill) => [bill.payment_id, bill.due_date, bill.paid])).toEqual([[visa.id, due, true]]);
    expect(await call('get_upcoming_charges', { days: 10 })).toMatchObject({ to_pay_in_display_currency: 0 });

    await call('update_subscription', { id: visa.id, autopay: true });
    expect((await user.payments()).find((row) => row.id === visa.id)?.autopay).toBe(true);

    // A read-only key does not get the tool.
    const tools = async (key: string) =>
      (await rpc(key, 'tools/list')).tools.map((tool: { name: string }) => tool.name);
    expect(await tools(write)).toContain('mark_paid');
    expect(await tools(await user.createApiKey('e2e reader', 'read'))).not.toContain('mark_paid');
  });
});
