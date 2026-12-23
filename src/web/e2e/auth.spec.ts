import { test, expect, uniqueEmail, gotoDashboard, errorBanner } from './fixtures';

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
      void user;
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

  test('sign-up form validates password match and length', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

    await page.getByLabel('Email').fill(uniqueEmail());
    await page.getByLabel('Password', { exact: true }).fill('abcdef');
    await page.getByLabel('Confirm password').fill('abcdeg');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(errorBanner(page)).toHaveText('Passwords do not match');

    // Under 6 characters: the browser's minLength check would block submit,
    // so lift it to reach the app's own validation.
    await page.locator('#auth-password, #auth-confirm').evaluateAll((inputs) =>
      inputs.forEach((input) => input.removeAttribute('minlength')),
    );
    await page.getByLabel('Password', { exact: true }).fill('abc');
    await page.getByLabel('Confirm password').fill('abc');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(errorBanner(page)).toHaveText('Password must be at least 6 characters long');
    await expect(page).toHaveURL('/sign-in');
  });

  test('account menu shows the email and signs out', async ({ page, user }) => {
    await gotoDashboard(page);

    await page.getByRole('button', { name: 'Account' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toContainText(user.email);
    await menu.getByRole('menuitem', { name: 'Sign out' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

    // The session is really gone, not just the client state.
    await page.goto('/dashboard');
    await expect(page).toHaveURL('/');
  });
});
