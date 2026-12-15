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
    await expect(hero).toContainText(
      "In 2027 you'll spend ₹3,68,120 across 5 subscriptions: ₹24,800 so far, ₹3,43,320 still to come.",
    );
    await expect(hero).toContainText('billed as₹25,000/moAED 217/mo$22/mo');

    // Next charge and the 30-day sum
    await expect(hero.getByRole('link', { name: /Next up/ })).toContainText('Gym');
    await expect(hero.getByRole('link', { name: /Next up/ })).toContainText('AED 50');
    await expect(hero).toContainText('Next 30 days · 8 charges₹41,320');

    await hero.getByRole('link', { name: /Next up/ }).click();
    await expect(detailsForm(page).getByLabel('Name')).toHaveValue('Gym');
  });

  test('agenda lists the next 30 days in date order', async ({ page, user }) => {
    await seedPortfolio(user);
    await gotoDashboard(page);

    const rows = page.getByRole('region', { name: 'Coming up' }).getByRole('link');
    // Day + month tile, then the name. Weekly Gym repeats; Rent's 31st clamps
    // to 28 Feb; Insurance (June) is outside the window.
    await expect(rows).toHaveText([
      /^11Feb\s*Gym\s*thu/,
      /^15Feb\s*Spotify/,
      /^18Feb\s*Gym/,
      /^25Feb\s*Gym/,
      /^28Feb\s*Rent/,
      /^01Mar\s*Domain/,
      /^04Mar\s*Gym/,
      /^11Mar\s*Gym/,
    ]);

    // Native amount first, converted estimate only when the currency differs.
    await expect(rows.nth(1)).toContainText('$10≈ ₹800');
    await expect(rows.nth(4)).toContainText('₹24,000');
    await expect(rows.nth(4)).not.toContainText('≈');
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
    await expect(rows).toHaveText([/^10today\s*Newspaper\s*today/, /^10Mar\s*Newspaper\s*wed/]);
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
    await expect(hero).not.toContainText('Next 30 days');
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
      "Domain renews on 1 Mar — $144. That's 28% of the next 30 days.",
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
    await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Rent');
    await expect(page.getByRole('region', { name: 'Big one ahead' })).toHaveCount(0);
  });
});
