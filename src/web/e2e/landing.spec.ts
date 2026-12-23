import { test, expect } from './fixtures';

test.describe('landing page', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('states the problem and the solution', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Subscriptions renew quietly. recr keeps count.');
    await expect(page.getByRole('heading', { name: 'The problem: every charge looks small' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'The solution: one list, in order' })).toBeVisible();
  });

  test('both Create an account links open the form on creating one', async ({ page }) => {
    await page.goto('/');
    const links = page.getByRole('link', { name: 'Create an account' });
    await expect(links).toHaveCount(2);
    for (const link of await links.all()) await expect(link).toHaveAttribute('href', '/sign-in?new');

    await links.first().click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  });

  test('the sample month switches currency, and stays still with reduced motion', async ({ page }) => {
    await page.goto('/');
    const month = page.getByRole('region', { name: 'A sample month' });
    await expect(month).toContainText(/AED\s1,056/);
    await month.getByRole('button', { name: 'USD' }).click();
    await expect(month).toContainText('$288');
    await month.getByRole('button', { name: 'INR' }).click();
    await expect(month).toContainText('₹25,893');
    await expect(month.getByRole('button', { name: 'Pause animation' })).toHaveCount(0);
  });

  test('ticking a task in the demo marks it paid in recr', async ({ page }) => {
    await page.goto('/');
    const recr = page.getByRole('group', { name: 'recr' });
    await expect(recr).toContainText('5 days late');
    await page.getByRole('checkbox', { name: 'Pay du' }).check();
    await expect(recr).toContainText('Paid');
    await expect(recr).not.toContainText('5 days late');
  });

  for (const width of [360, 1280]) {
    test(`the story follows the scroll and nothing overflows at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      await page.goto('/');
      for (const [title, step] of [
        ['No statement shows them all', 'accounts'],
        ['And the ones you pay yourself slip', 'byHand'],
        ['The solution: one list, in order', 'agenda'],
        ['And one number you can trust', 'total'],
      ]) {
        const heading = page.getByRole('heading', { name: title });
        // Below the stage on a small screen, mid-screen on a large one
        await heading.evaluate((element, share) => {
          window.scrollBy(0, element.getBoundingClientRect().top - window.innerHeight * share);
        }, width < 821 ? 0.65 : 0.5);
        await expect(page.locator('[data-step]')).toHaveAttribute('data-step', step);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });
  }
});

test('the sample month plays, and can be paused', async ({ page }) => {
  await page.goto('/');
  const month = page.getByRole('region', { name: 'A sample month' });
  await month.getByRole('button', { name: 'Pause animation' }).click();
  await expect(month.getByRole('button', { name: 'Play animation' })).toBeVisible();
});
