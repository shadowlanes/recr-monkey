import { test, expect, detailsForm, gotoDashboard, notice, saveDetails, type TestUser } from './fixtures';

// TODAY = Wed 10 Feb 2027. Netflix ₹649 and Rent ₹1,000, both on the 5th,
// charged in January and February.
async function seed(user: TestUser) {
  const base = { currency: 'INR', frequency: 'monthly' as const, start_date: '2027-01-05' };
  const netflix = await user.addPayment({ ...base, name: 'Netflix', amount: 649 });
  await user.addPayment({ ...base, name: 'Rent', amount: 1000 });
  return netflix;
}

const PAST_CHARGES: Record<string, [string, number][]> = {
  Netflix: [['2027-01-05', 649], ['2027-02-05', 649]],
  Rent: [['2027-01-05', 1000], ['2027-02-05', 1000]],
};

test.describe('ending a subscription', () => {
  test('ends at the next charge by default, and counts until then', async ({ page, user }) => {
    const { id } = await seed(user);
    await user.stubCharges(page, PAST_CHARGES);
    await gotoDashboard(page, `/dashboard/payment?id=${id}&from=/dashboard/subscriptions`);

    const section = page.getByRole('region', { name: 'End this subscription' });
    await expect(section.getByLabel('End date')).toHaveValue('2027-03-05');
    await section.getByRole('button', { name: 'End subscription' }).click();
    await expect(notice(page)).toContainText('Netflix ends on 5 Mar 2027');
    await expect(page.getByRole('region', { name: 'Ends on 5 Mar 2027' })).toBeVisible();
    await expect(page.locator('dl > div').filter({ hasText: /^Next charge/ })).toContainText('—');
    expect((await user.payments()).find((row) => row.id === id)?.end_date).toBe('2027-03-05');

    // Still in the table and the monthly total, labelled.
    await page.getByRole('link', { name: 'Subscriptions' }).first().click();
    await expect(page.getByRole('row', { name: /Netflix/ })).toContainText('ends 5 Mar');
    await expect(page.locator('tfoot')).toContainText('₹1,649 /mo');
    await expect(page.getByRole('region', { name: 'Ended' })).toHaveCount(0);

    // The year keeps its two charges: 2 × 649 + 12 × 1,000.
    await page.getByRole('link', { name: 'Overview' }).first().click();
    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹1,649a month');
    await expect(hero).toContainText("In 2027 you'll spend ₹13,298 across 2 subscriptions: ₹3,298 so far, ₹10,000 still to come.");
    await expect(page.getByRole('region', { name: 'Coming up' }).getByRole('link')).toHaveText([/Rent/]);
  });

  test('once ended it moves to Ended and leaves the monthly total, and can be resumed', async ({ page, user }) => {
    const { id } = await seed(user);
    await user.stubCharges(page, PAST_CHARGES);
    await gotoDashboard(page, `/dashboard/payment?id=${id}&from=/dashboard/subscriptions`);

    // Today: over at once.
    await page.getByLabel('End date').fill('2027-02-10');
    await page.getByRole('button', { name: 'End subscription' }).click();
    await expect(notice(page)).toContainText('Netflix ended on 10 Feb 2027');

    await page.getByRole('link', { name: 'Overview' }).first().click();
    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹1,000a month');
    await expect(hero).toContainText("In 2027 you'll spend ₹13,298 across 2 subscriptions");

    await page.getByRole('link', { name: 'Subscriptions' }).first().click();
    await expect(page.locator('tfoot')).toContainText('₹1,000 /mo');
    const ended = page.getByRole('region', { name: 'Ended' });
    await expect(ended.getByRole('listitem')).toHaveText([/Netflix₹649 \/moended 10 Feb 2027/]);

    // Its page still lists what was charged; Resume brings it back.
    await ended.getByRole('link', { name: /Netflix/ }).click();
    await expect(page.getByRole('region', { name: 'Past charges' }).getByRole('listitem')).toHaveCount(2);
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(notice(page)).toContainText('Resumed Netflix');
    await expect(page.locator('dl > div').filter({ hasText: /^Next charge/ })).toContainText('5 Mar');
    await page.getByRole('link', { name: 'Subscriptions' }).first().click();
    await expect(page.getByRole('row', { name: /Netflix/ })).toBeVisible();
    await expect(ended).toHaveCount(0);
  });

  test('editing the details of an ending subscription keeps its end date', async ({ page, user }) => {
    const { id } = await user.addPayment({
      name: 'Gym', amount: 500, currency: 'INR', frequency: 'monthly', start_date: '2027-01-20', end_date: '2027-04-20',
    });
    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    await detailsForm(page).getByLabel('Amount').fill('550');
    await saveDetails(page);
    await expect(notice(page)).toContainText('Saved');
    expect((await user.payments())[0]).toMatchObject({ amount: 550, end_date: '2027-04-20' });
  });

  test('when everything has ended the overview still works', async ({ page, user }) => {
    await user.addPayment({
      name: 'Old gym', amount: 500, currency: 'INR', frequency: 'monthly', start_date: '2026-01-20', end_date: '2026-06-20',
    });
    await gotoDashboard(page);
    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹0a month');
    await expect(hero).toContainText('across 0 subscriptions: ₹0 so far, ₹0 still to come.');
    await page.getByRole('link', { name: 'Subscriptions' }).first().click();
    await expect(page.getByRole('region', { name: 'Ended' })).toContainText('Old gym');
  });

  test('from a page that is behind, it leaves a newer bill alone', async ({ page, user }) => {
    const { id } = await user.addPayment({
      name: 'DEWA', amount: 400, currency: 'AED', frequency: 'monthly', start_date: '2027-01-17', kind: 'bill', amount_type: 'variable',
    });
    await gotoDashboard(page, `/dashboard/payment?id=${id}`);
    await expect(detailsForm(page).getByLabel('Latest bill amount')).toHaveValue('400');
    await user.postBill({ payment_id: id, amount: 500, due_date: '2027-02-17' });

    await page.getByLabel('End date').fill('2027-06-01');
    await page.getByRole('button', { name: 'End bill' }).click();
    await expect(notice(page)).toContainText('DEWA ends on 1 Jun 2027');
    expect((await user.bills()).map((bill) => Number(bill.amount))).toEqual([500, 400]);
    // And the page has caught up.
    await expect(detailsForm(page).getByLabel('Latest bill amount')).toHaveValue('500');
  });
});
