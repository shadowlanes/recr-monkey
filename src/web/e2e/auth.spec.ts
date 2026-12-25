import { test, expect, errorBanner, gotoDashboard, notice, uniqueEmail } from './fixtures';
import { API_URL } from './env';

test.describe('auth and routing', () => {
  test('signs in with email from the landing page and lands on the dashboard', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('/sign-in');

    await page.getByLabel('Email').fill(uniqueEmail());
    await page.getByLabel('Password').fill('secret-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL('/dashboard');
    await expect(page.getByRole('heading', { name: 'Nothing tracked yet' })).toBeVisible();
  });

  for (const path of ['/', '/sign-in']) {
    test(`redirects a signed-in visitor from ${path} to /dashboard`, async ({ page, user }) => {
      await page.goto(path);
      await expect(page).toHaveURL('/dashboard');
    });
  }

  for (const path of ['/dashboard', '/dashboard/subscriptions', '/dashboard/settings']) {
    test(`sends a signed-out visitor from ${path} to /`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL('/');
      await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    });
  }

  test('sign-up form wants matching passwords, of at least 8 characters', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

    await page.getByLabel('Email').fill(uniqueEmail());
    await page.getByLabel('Password', { exact: true }).fill('abcdefgh');
    await page.getByLabel('Confirm password').fill('abcdefgx');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(errorBanner(page)).toHaveText('Passwords do not match');
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('minlength', '8');

    // The message belongs to the form it was about.
    await page.getByRole('button', { name: 'Already have an account? Sign in' }).click();
    await expect(errorBanner(page)).toHaveCount(0);

    await expect(page).toHaveURL('/sign-in');
  });

  test('account menu shows the email and signs out', async ({ page, user }) => {
    await gotoDashboard(page);

    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.locator('header')).toContainText(user.email);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await page.keyboard.press('Enter'); // focus is back on the account button
    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

    // The session is really gone, not just the client state.
    await page.goto('/dashboard');
    await expect(page).toHaveURL('/');
  });

  test('a sign-out that fails says so and stays signed in', async ({ page, user }) => {
    await page.route(`${API_URL}/api/auth/sign-out`, (route) => route.fulfill({ status: 500, body: 'oops' }));
    await gotoDashboard(page);
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(notice(page)).toContainText('Signing out failed');
    await expect(page).toHaveURL('/dashboard');
  });

  test('says why Google sent the visitor back', async ({ page }) => {
    await page.goto('/sign-in?error=access_denied');
    await expect(errorBanner(page)).toHaveText('Google sign-in was cancelled.');
    await page.goto('/sign-in?error=constructor');
    await expect(errorBanner(page)).toHaveText('Signing in with Google failed. Try again.');
  });
});
