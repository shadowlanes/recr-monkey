import { test, expect, detailsForm, gotoDashboard } from './fixtures';
import { PAST_CHARGES, seedPortfolio } from './seed';

// The numbers below are worked out in seed.ts.
test.describe('overview', () => {
  test('spend hero totals every currency into the display currency', async ({ page, user }) => {
    await seedPortfolio(user);
    await user.stubCharges(page, PAST_CHARGES);
    await gotoDashboard(page);

    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹31,093a month');
    await expect(hero).toContainText('₹3,68,120 in 2027, with ₹3,43,320 still to come');

    // The details stay closed until asked for, with only the groups that apply
    const currencies = hero.getByRole('region', { name: 'Billed each month in' });
    await expect(currencies).toBeHidden();
    await hero.getByText("What's in this number").click();
    await expect(currencies).toBeVisible();
    await expect(currencies).toContainText('Indian Rupee₹25,000United Arab Emirates DirhamAED 217US Dollar$22');
    await expect(hero.getByRole('region')).toHaveCount(1);

    // Next charge
    await expect(hero.getByRole('link', { name: /Next up/ })).toContainText('Gym');
    await expect(hero.getByRole('link', { name: /Next up/ })).toContainText('₹1,000');

    await hero.getByRole('link', { name: /Next up/ }).click();
    await expect(detailsForm(page).getByLabel('Name')).toHaveValue('Gym');
  });

  test('agenda lists the next 30 days in date order', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);

    const rows = page.getByRole('region', { name: 'Coming up' }).getByRole('link');
    // Day, weekday, name, category. Weekly Gym repeats; Rent's 31st clamps to
    // 28 Feb; Insurance (June) is outside the window.
    await expect(rows).toHaveText([
      /^11 Thu\s*Gym\s*Health/,
      /^15 Mon\s*Spotify\s*Entertainment/,
      /^18 Thu\s*Gym/,
      /^25 Thu\s*Gym/,
      /^28 Sun\s*Rent/,
      /^1 Mon\s*Domain/,
      /^4 Thu\s*Gym/,
      /^11 Thu\s*Gym/,
    ]);

    // Everything in the display currency; the billed amount is noted
    // only when the currency differs. "Monthly" goes without saying.
    await expect(rows.nth(1)).toHaveText(/Entertainment\s*\$10\s*₹800$/);
    await expect(rows.nth(1)).not.toContainText('monthly');
    await expect(rows.nth(0)).toHaveText(/Health\s*weekly · AED\s50\s*₹1,000$/);
    await expect(rows.nth(4)).toHaveText(/Housing\s*₹24,000$/);

    // One card per month: Feb 3 × ₹1,000 + ₹800 + ₹24,000; Mar ₹11,520 + 2 × ₹1,000.
    const comingUp = page.getByRole('region', { name: 'Coming up' });
    await expect(comingUp).toContainText('Februaryautopay ₹27,800');
    await expect(comingUp).toContainText('Marchautopay ₹13,520');
  });

  test('hovering the category dot names the category', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);

    const rent = page.getByRole('region', { name: 'Coming up' }).getByRole('listitem').filter({ hasText: 'Rent' });
    const label = rent.getByText('Housing', { exact: true });
    await expect(label).toHaveCSS('opacity', '0');
    await label.locator('..').hover();
    await expect(label).toHaveCSS('opacity', '1');
  });

  test('a charge due today is labelled today', async ({ page, user }) => {
    await user.addPayment({
      name: 'Newspaper',
      amount: 300,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2027-01-10',
    });
    await gotoDashboard(page);
    // Today's charge, then the next one a month later, still inside the window.
    const rows = page.getByRole('region', { name: 'Coming up' }).getByRole('link');
    await expect(rows).toHaveText([/^10 Today\s*Newspaper/, /^10 Wed\s*Newspaper/]);
  });

  test('says so when nothing is due in the next 30 days', async ({ page, user }) => {
    await user.addPayment({
      name: 'Insurance',
      amount: 12000,
      currency: 'INR',
      frequency: 'yearly',
      start_date: '2026-06-01',
    });
    await gotoDashboard(page);

    await expect(page.getByRole('region', { name: 'Coming up' })).toContainText(
      'No charges in the next 30 days.',
    );
    const hero = page.getByRole('region', { name: 'Monthly spend' });
    await expect(hero).toContainText('₹1,000a month');
    await expect(hero.getByRole('link')).toHaveCount(0);
    // One currency, no bills, transfers or trials: nothing to explain.
    await expect(hero.getByText("What's in this number")).toHaveCount(0);
  });

  test('breaks the monthly total down by category', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);

    const categories = page.getByRole('region', { name: 'Where it goes' }).getByRole('listitem');
    await expect(categories).toHaveText([
      'Housing77%₹24,000',
      'Health14%₹4,333',
      'Insurance3%₹1,000',
      'Subscription3%₹960',
      'Entertainment3%₹800',
    ]);
  });

  test('warns about a big yearly renewal in the window', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);

    await expect(page.getByRole('region', { name: 'Big one ahead' })).toContainText(
      "Domain renews on 1 Mar — ₹11,520. That's 28% of the next 30 days.",
    );
  });

  test('warns about a big quarterly renewal too', async ({ page, user }) => {
    await user.addPayment({ name: 'Rent', amount: 1000, currency: 'INR', frequency: 'monthly', start_date: '2027-02-20' });
    await user.addPayment({ name: 'Property tax', amount: 3000, currency: 'INR', frequency: 'quarterly', start_date: '2026-12-01' });
    await gotoDashboard(page);

    await expect(page.getByRole('region', { name: 'Big one ahead' })).toContainText(
      "Property tax renews on 1 Mar — ₹3,000. That's 75% of the next 30 days.",
    );
  });

  test('no renewal warning without a yearly charge in the window', async ({ page, user }) => {
    await user.addPayment({
      name: 'Rent',
      amount: 24000,
      currency: 'INR',
      frequency: 'monthly',
      start_date: '2027-02-20',
    });
    await gotoDashboard(page);
    await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('autopay ₹24,000');
    await expect(page.getByRole('region', { name: 'Big one ahead' })).toHaveCount(0);
  });
});
