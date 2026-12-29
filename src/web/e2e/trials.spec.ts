import {
  test,
  expect,
  comingUpRows,
  detailsForm,
  gotoDashboard,
  newPaymentForm,
  notice,
  saveDetails,
  type TestUser,
} from './fixtures';

// TODAY = Wed 10 Feb 2027. Netflix ₹649 a month, next on 20 Feb. Audible ₹199
// a month, three months free, ends in two days.
const monthly = { currency: 'INR', frequency: 'monthly' as const };

async function seed(user: TestUser, audible: object = {}) {
  await user.addPayment({ ...monthly, name: 'Netflix', amount: 649, start_date: '2027-02-20' });
  return user.addPayment({
    ...monthly, name: 'Audible', amount: 199, trial_start: '2026-11-12', start_date: '2027-02-12', ...audible,
  });
}

const saved = async (user: TestUser) => (await user.payments()).find((row) => row.name === 'Audible');

test('adding a trial works out its dates and puts it on autopay', async ({ page, user }) => {
  await gotoDashboard(page, '/dashboard/payment/new?from=/dashboard/subscriptions');
  const form = newPaymentForm(page);
  await form.getByLabel('Name').fill('Apple Music');
  await form.getByLabel('Amount').fill('119');
  await form.getByRole('radio', { name: /Yes, it’s free at first/ }).check();
  await expect(form.getByRole('radio', { name: /Autopay/ })).toBeChecked();
  const trial = form.getByRole('group', { name: 'Free trial' });
  await expect(trial.getByLabel('Free for')).toHaveValue('1');
  await expect(trial.getByLabel('Trial length unit')).toHaveValue('month');
  await trial.getByLabel('Free for').fill('3');
  await trial.getByLabel('Trial started on').fill('2027-01-31');
  // 31 January + 3 months; the reminder is two days before.
  await expect(trial.locator('dl')).toHaveText(/Reminder.*28 Apr.*Last day to cancel.*29 Apr.*First charge.*30 Apr/);
  await form.getByRole('button', { name: 'Add free trial' }).click();

  await expect(notice(page)).toContainText('Added Apple Music');
  await expect(page.getByRole('region', { name: 'Free trials' }).getByRole('listitem')).toHaveText([
    /Apple Music79 days left of 3 months.*30 Apr.*₹119/,
  ]);
  expect((await user.payments())[0]).toMatchObject({
    trial_start: '2027-01-31', start_date: '2027-04-30', trial_kept: false, autopay: true,
  });
});

test('a yearly plan can be free for 30 days, and editing it keeps its dates', async ({ page, user }) => {
  await gotoDashboard(page, '/dashboard/payment/new?from=/dashboard/subscriptions');
  const form = newPaymentForm(page);
  await form.getByLabel('Name').fill('Strava');
  await form.getByLabel('Amount').fill('999');
  await form.getByRole('radio', { name: /Yes, it’s free at first/ }).check();
  const trial = form.getByRole('group', { name: 'Free trial' });
  await trial.getByLabel('Free for').fill('30');
  await trial.getByLabel('Trial length unit').selectOption('day');
  // The billing cycle has no say in it.
  await form.getByRole('radio', { name: 'Yearly' }).check();
  await expect(trial.locator('dl')).toHaveText(/Last day to cancel.*11 Mar.*First charge.*12 Mar/);
  await form.getByRole('button', { name: 'Add free trial' }).click();

  await expect(page.getByRole('region', { name: 'Free trials' }).getByRole('listitem')).toHaveText([
    /Strava30 days left of 30 days.*12 Mar.*₹999/,
  ]);
  const dates = { trial_start: '2027-02-10', start_date: '2027-03-12', frequency: 'yearly' };
  const [added] = await user.payments();
  expect(added).toMatchObject(dates);

  await gotoDashboard(page, `/dashboard/payment?id=${added.id}`);
  await expect(detailsForm(page).getByLabel('Free for')).toHaveValue('30');
  await expect(detailsForm(page).getByLabel('Trial length unit')).toHaveValue('day');
  await detailsForm(page).getByLabel('Amount').fill('1099');
  await saveDetails(page);
  expect((await user.payments())[0]).toMatchObject({ ...dates, amount: 1099 });
});

test('a trial is in no total until it is kept, from the overview', async ({ page, user }) => {
  await seed(user);
  await gotoDashboard(page);
  const hero = page.getByRole('region', { name: 'Monthly spend' });
  await expect(hero).toContainText('₹649a month');
  await hero.getByText("What's in this number").click();
  await expect(hero.getByRole('region', { name: 'Not counted, a month' })).toContainText('1 free trial, if you keep it₹199');
  // 12 February and 12 March
  await expect(comingUpRows(page, 'Audible')).toHaveText([/trial ends, first charge if you keep it/, /if you keep it/]);
  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('autopay ₹649');

  const card = page.getByRole('region', { name: 'Free trial: Audible' });
  await expect(card).toContainText('cancel by Thu, 11 Feb');
  await card.getByRole('button', { name: 'Keep it' }).click();
  await expect(card).toContainText('You’re keeping Audible');
  await expect(hero).toContainText('₹848a month');
  await expect(hero).not.toContainText('free trial');
  expect(await saved(user)).toMatchObject({ trial_kept: true, end_date: null });

  await card.getByRole('button', { name: 'Undo' }).click();
  await expect(card.getByRole('button', { name: 'Keep it' })).toBeVisible();
  await expect(hero).toContainText('₹649a month');
});

test('cancelling says to cancel with the provider first, then never charges', async ({ page, user }) => {
  const { id } = await seed(user);
  await gotoDashboard(page, `/dashboard/payment?id=${id}`);
  const section = page.getByRole('region', { name: 'Free trial', exact: true });
  await expect(section).toContainText('2 days left');
  await expect(page.getByRole('region', { name: 'End this subscription' })).toHaveCount(0);
  await section.getByRole('button', { name: 'Cancel it' }).click();
  await expect(section).toContainText('Cancel it with Audible first');
  expect((await saved(user))?.end_date).toBeNull();
  await section.getByRole('button', { name: 'I’ve cancelled it' }).click();
  await expect(section).toContainText('nothing will be charged');
  expect((await saved(user))?.end_date).toBe('2027-02-12');

  await page.getByRole('link', { name: 'Overview' }).first().click();
  await expect(comingUpRows(page, 'Netflix')).toHaveCount(1);
  await expect(comingUpRows(page, 'Audible')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Monthly spend' })).not.toContainText('free trial');
  await page.getByRole('link', { name: 'Subscriptions' }).first().click();
  await expect(page.getByRole('region', { name: 'Free trials' })).toContainText('cancelled');
  await expect(page.locator('tfoot')).toContainText('₹649 /mo');
});

test('a trial that ended without an answer counts, and asks what happened', async ({ page, user }) => {
  await seed(user, { trial_start: '2026-11-05', start_date: '2027-02-05' });
  await gotoDashboard(page);
  const hero = page.getByRole('region', { name: 'Monthly spend' });
  await expect(hero).toContainText('₹848a month');
  const card = page.getByRole('region', { name: 'Free trial: Audible' });
  await expect(card).toContainText('Did Audible charge you?');
  await card.getByRole('button', { name: 'No, I had cancelled' }).click();
  await expect(card).toHaveCount(0);
  await expect(hero).toContainText('₹649a month');
  expect((await user.bills()).length).toBe(0);
});

test('the length of a running trial can be changed', async ({ page, user }) => {
  const { id } = await seed(user);
  await gotoDashboard(page, `/dashboard/payment?id=${id}`);
  await detailsForm(page).getByLabel('Free for').fill('4');
  await saveDetails(page);
  await expect(page.getByRole('region', { name: 'Free trial', exact: true })).toContainText('30 days left');
  expect(await saved(user)).toMatchObject({ trial_start: '2026-11-12', start_date: '2027-03-12' });

  // Not far enough along to ask on the overview.
  await gotoDashboard(page);
  await expect(comingUpRows(page, 'Audible')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Free trial: Audible' })).toHaveCount(0);
});

test('the trials line up in columns, whatever the width of their amounts', async ({ page, user }) => {
  await seed(user);
  await user.addPayment({
    name: 'Strava', amount: 12999, currency: 'AED', frequency: 'yearly',
    trial_start: '2027-02-10', start_date: '2027-03-12',
  });
  await gotoDashboard(page, '/dashboard/subscriptions');
  const trials = page.getByRole('region', { name: 'Free trials' });
  for (const column of [/days left/, /^first charge/]) {
    const cells = trials.getByText(column);
    await expect(cells).toHaveCount(2);
    const [first, second] = await cells.evaluateAll((all) => all.map((cell) => cell.getBoundingClientRect().left));
    expect(second).toBeCloseTo(first, 0);
  }
});
