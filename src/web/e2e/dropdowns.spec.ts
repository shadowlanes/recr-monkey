import { test, expect, gotoDashboard, newPaymentForm } from './fixtures';

// The open list is drawn by the page (customizable <select>), so these click
// and type in it instead of using selectOption().
test.describe('dropdowns', () => {
  test('picks with the mouse and the keyboard', async ({ page, user }) => {
    void user;
    await gotoDashboard(page, '/dashboard/payment/new');
    const category = newPaymentForm(page).getByLabel('Category');

    await category.click();
    await page.getByRole('option', { name: 'Housing' }).click();
    await expect(category).toHaveValue('Housing');

    await category.press('Space');
    await expect(page.getByRole('option', { name: 'Housing' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(category).toHaveValue('Utilities');
  });

  test('Esc closes the list, not the form around it', async ({ page, user }) => {
    void user;
    await gotoDashboard(page, '/dashboard/settings');
    await page.getByRole('button', { name: '+ Add payment source' }).click();
    const panel = page.getByRole('region', { name: 'New payment source' });
    await panel.getByLabel('Name').fill('HDFC');

    await panel.getByLabel('Type').click();
    const option = page.getByRole('option', { name: 'Bank account' });
    await expect(option).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(option).toBeHidden();
    await expect(panel.getByLabel('Name')).toHaveValue('HDFC');

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

    test('every list fits the screen and takes taps', async ({ page, user }) => {
      await user.addSource({ name: 'A payment source with quite a long name', type: 'bank_account', identifier: '9415' });
      await gotoDashboard(page, '/dashboard/payment/new');
      const form = newPaymentForm(page);

      for (const [label, choice] of [
        ['Currency', 'AED'],
        ['Category', 'Other'],
        ['Payment source', /quite a long name/],
      ] as const) {
        const select = form.getByLabel(label, { exact: true });
        await select.tap();
        const option = select.getByRole('option', { name: choice });
        await option.scrollIntoViewIfNeeded();
        await expect(option).toBeInViewport({ ratio: 1 });
        const box = (await option.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        // Never wider than its field, however long the labels are.
        const field = (await select.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(field.x);
        expect(box.x + box.width).toBeLessThanOrEqual(field.x + field.width);
        await option.tap();
        await expect(option).toBeHidden();
        await expect(select.locator('option:checked')).toHaveText(choice);
      }
    });
  });
});
