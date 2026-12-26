import type { Page } from '@playwright/test';
import {
  test,
  expect,
  comingUpRows,
  detailsForm,
  errorBanner,
  gotoDashboard,
  inDays,
  saveDetails,
  signIn,
  uniqueEmail,
  type TestUser,
} from './fixtures';
import { API_URL, GOOGLE_URL, WEB_URL } from './env';

// Google is e2e/google-server.mjs.

interface Task {
  title: string;
  notes: string;
  due: string;
  status: 'needsAction' | 'completed';
}

const section = (page: Page) => page.getByRole('region', { name: 'Google Tasks' });

/** The fake Google account, seen and changed as its owner would. */
class Google {
  constructor(
    private readonly page: Page,
    readonly email: string,
  ) {}

  private async test(data?: object): Promise<{ blocked: boolean; tasks: Task[] }> {
    const url = `${GOOGLE_URL}/test/${encodeURIComponent(this.email)}`;
    return (await this.page.request.fetch(url, { method: data ? 'POST' : 'GET', data })).json();
  }

  tasks = async () => (await this.test()).tasks;
  titles = async () => (await this.tasks()).map((task) => `${task.status === 'completed' ? '✓ ' : ''}${task.title.split(',')[0]}`).sort();
  change = (title: string, change: object) => this.test({ title, change });
  tick = (title: string) => this.change(title, { status: 'completed' });
  block = () => this.test({ block: true });
  blocked = async () => (await this.test()).blocked;
}

async function connect(page: Page, email = uniqueEmail()) {
  await gotoDashboard(page, '/dashboard/settings');
  await section(page).getByRole('button', { name: /^(Connect Google Tasks|Reconnect)$/ }).click();
  await page.getByLabel('Google account').fill(email);
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(section(page)).toContainText(email);
  await expect(section(page)).toContainText('Last synced');
  return new Google(page, email);
}

/** Landlord: fixed, ₹20,000. DEWA: varies, last bill AED 400. Both paid by hand and due in 5 days; Spotify is on autopay. */
async function seed(user: TestUser) {
  const monthly = { currency: 'INR', frequency: 'monthly', start_date: inDays(5) } as const;
  const landlord = await user.addPayment({ ...monthly, name: 'Landlord', amount: 20000, kind: 'bill' });
  const dewa = await user.addPayment({
    name: 'DEWA', amount: 400, currency: 'AED', frequency: 'weekly', start_date: inDays(-2), kind: 'bill', amount_type: 'variable',
    end_date: inDays(6),
  });
  await user.addPayment({ ...monthly, name: 'Spotify', amount: 100 });
  return { landlord, dewa };
}

test('connecting turns what you pay into tasks, and ticking one marks it paid', async ({ page, user }) => {
  const { landlord } = await seed(user);
  const google = await connect(page);
  await expect.poll(google.titles).toEqual(['Pay DEWA', 'Pay Landlord']);
  const [task] = (await google.tasks()).filter((t) => t.title.includes('Landlord'));
  expect(task.due.slice(0, 10)).toBe(inDays(3));
  expect(task.notes).toContain('Amount: INR 20,000');
  expect(task.notes).toContain(`${WEB_URL}/dashboard/payment?id=${landlord.id}`);

  await google.tick('Pay Landlord');
  // Opening the app picks it up, and shows it.
  await gotoDashboard(page);
  await expect(comingUpRows(page, 'Spotify')).toHaveCount(1);
  await expect(comingUpRows(page, 'Landlord')).toHaveCount(0);
  expect((await user.bills()).find((bill) => bill.payment_id === landlord.id)).toMatchObject({
    due_date: inDays(5), amount: 20000, paid: true, amount_confirmed: true,
  });

  // Unticked, it is due again; by Sync now this time.
  await google.change('Pay Landlord', { status: 'needsAction' });
  await gotoDashboard(page, '/dashboard/settings');
  await section(page).getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(async () => (await user.bills()).some((bill) => bill.payment_id === landlord.id)).toBe(false);
});

test('what you do in recr reaches the tasks right away', async ({ page, user }) => {
  await seed(user);
  const google = await connect(page);
  await gotoDashboard(page);
  await comingUpRows(page, 'Landlord').getByRole('link').click();

  const due = page.getByRole('region', { name: /^(Due|Paid)/ });
  await expect(due.getByRole('link', { name: 'Google Tasks' })).toHaveAttribute('href', new RegExp(`^${GOOGLE_URL}/task/`));
  await expect(detailsForm(page)).toContainText('and in your Google Tasks');
  await due.getByRole('button', { name: 'Mark paid' }).click();
  await expect.poll(google.titles).toEqual(['Pay DEWA', '✓ Pay Landlord']);
  await due.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(google.titles).toEqual(['Pay DEWA', 'Pay Landlord']);

  await detailsForm(page).getByLabel('Name').fill('Flat');
  await saveDetails(page);
  await expect.poll(google.titles).toEqual(['Pay DEWA', 'Pay Flat']);
  await detailsForm(page).getByRole('radio', { name: /^Autopay/ }).check();
  await saveDetails(page);
  await expect.poll(google.titles).toEqual(['Pay DEWA']);
});

test('a bill ticked before it came in asks for its amount', async ({ page, user }) => {
  const { dewa } = await seed(user);
  const google = await connect(page);
  await google.tick('Pay DEWA');
  await gotoDashboard(page);

  const note = page.getByRole('list', { name: 'Google Tasks' });
  await expect(note).toContainText("DEWA was marked paid with your last bill's amount.");
  await note.getByRole('link', { name: 'Check it' }).click();

  const bills = page.getByRole('region', { name: 'All bills' });
  await expect(bills).toContainText('amount not confirmed');
  const form = bills.getByRole('form', { name: /^Confirm the/ });
  await expect(form.getByRole('spinbutton')).toHaveValue('400');
  await form.getByRole('spinbutton').fill('431');
  await form.getByRole('button', { name: 'Confirm' }).click();
  await expect(bills).not.toContainText('amount not confirmed');
  expect((await user.bills()).find((bill) => bill.payment_id === dewa.id)).toMatchObject({
    due_date: inDays(5), amount: 431, paid: true, amount_confirmed: true,
  });
  await page.getByRole('link', { name: 'Overview' }).last().click();
  await expect(comingUpRows(page)).not.toHaveCount(0);
  await expect(note).toHaveCount(0);
});

test("a bill's amount can be typed in its task, before or with the tick", async ({ page, user }) => {
  const { dewa } = await seed(user);
  const google = await connect(page);
  const notes = async () => (await google.tasks()).find((task) => task.title.startsWith('Pay DEWA'))!.notes;
  const type = async (amount: string, change: object = {}) =>
    google.change('Pay DEWA', { notes: (await notes()).replace(/^Amount.*$/m, `Amount (AED): ${amount}`), ...change });
  const bill = async () => (await user.bills()).find((b) => b.payment_id === dewa.id && b.due_date === inDays(5));
  expect(await notes()).toMatch(/^Amount \(AED\): 400\nLast bill\./);

  // Not ticked: the bill is in, and still to pay.
  await type('1,250.50');
  await gotoDashboard(page);
  await expect(comingUpRows(page, 'DEWA')).toContainText('AED 1,251');
  expect(await bill()).toMatchObject({ amount: 1250.5, paid: false, amount_confirmed: true });
  expect(await notes()).toMatch(/^Amount \(AED\): 1,250.50\nTick this task/);

  // Ticked with a correction: paid, and nothing to check.
  await type('1,260', { status: 'completed' });
  await gotoDashboard(page);
  await expect(comingUpRows(page, 'Landlord')).toHaveCount(1);
  await expect(comingUpRows(page, 'DEWA')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Google Tasks' })).toHaveCount(0);
  expect(await bill()).toMatchObject({ amount: 1260, paid: true, amount_confirmed: true });
});

test('Sync now shows a tick the server had already picked up by itself', async ({ page, user }) => {
  await seed(user);
  const google = await connect(page);
  await page.getByRole('link', { name: 'Overview' }).first().click();
  await expect(comingUpRows(page, 'Landlord')).toHaveCount(1);
  await page.getByRole('link', { name: 'Settings' }).first().click();

  await google.tick('Pay Landlord');
  // As after a change made elsewhere: this page hears nothing of it.
  await page.request.post(`${API_URL}/api/google-tasks/sync`, { headers: { Origin: WEB_URL } });
  await section(page).getByRole('button', { name: 'Sync now' }).click();
  await expect(section(page).getByRole('button', { name: 'Sync now' })).toBeEnabled();
  await page.getByRole('link', { name: 'Overview' }).first().click();
  await expect(comingUpRows(page, 'Spotify')).toHaveCount(1);
  await expect(comingUpRows(page, 'Landlord')).toHaveCount(0);
});

test('a deleted task stays deleted, and the charge stays due', async ({ page, user }) => {
  await seed(user);
  const google = await connect(page);
  await google.change('Pay Landlord', { deleted: true });
  await gotoDashboard(page, '/dashboard/settings');
  await section(page).getByRole('button', { name: 'Sync now' }).click();
  await expect(section(page).getByRole('button', { name: 'Sync now' })).toBeEnabled();
  expect(await google.titles()).toEqual(['Pay DEWA']);
  await gotoDashboard(page);
  await expect(comingUpRows(page, 'Landlord')).toHaveCount(1);
});

test('disconnecting takes two clicks, removes open tasks and the access', async ({ page, user }) => {
  const { landlord } = await seed(user);
  const google = await connect(page);
  await google.tick('Pay Landlord');
  await section(page).getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(async () => (await user.bills()).some((bill) => bill.payment_id === landlord.id)).toBe(true);

  await section(page).getByRole('button', { name: 'Disconnect' }).click();
  await expect(section(page)).toContainText(google.email);
  await section(page).getByRole('button', { name: 'Confirm disconnect' }).click();
  await expect(section(page).getByRole('button', { name: 'Connect Google Tasks' })).toBeVisible();
  expect(await google.titles()).toEqual(['✓ Pay Landlord']);
  expect(await google.blocked()).toBe(true);
  expect(await user.payments()).toHaveLength(3);
});

test('lost access is shown, and reconnecting carries on with the same tasks', async ({ page, user }) => {
  await seed(user);
  const google = await connect(page);
  await google.block();
  await gotoDashboard(page);
  const note = page.getByRole('list', { name: 'Google Tasks' });
  await expect(note).toContainText('Google Tasks is disconnected.');
  await note.getByRole('link', { name: 'Reconnect' }).click();
  await expect(section(page)).toContainText('Connection lost');

  await connect(page, google.email);
  expect(await google.titles()).toEqual(['Pay DEWA', 'Pay Landlord']);
});

test('says why it did not connect', async ({ page, user }) => {
  await gotoDashboard(page, '/dashboard/settings');
  await section(page).getByRole('button', { name: 'Connect Google Tasks' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(errorBanner(section(page))).toContainText('you cancelled');

  await section(page).getByRole('button', { name: 'Connect Google Tasks' }).click();
  await page.getByLabel('Google account').fill(uniqueEmail());
  await page.getByLabel('Manage your tasks').uncheck();
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(errorBanner(section(page))).toContainText('tick the box');
  await expect(section(page).getByRole('button', { name: 'Connect Google Tasks' })).toBeVisible();
});

test("a consent link only works for who asked for it, and keys can't touch the connection", async ({ page, user, request, browser }) => {
  // Started by this user, opened in someone else's session.
  const started = await page.request.post(`${API_URL}/api/google-tasks/connect`, { headers: { Origin: WEB_URL } });
  const state = new URL((await started.json()).data.url).searchParams.get('state')!;
  const code = JSON.stringify({ email: 'attacker@test.local', tasks: true });
  const callback = `${API_URL}/api/google-tasks/callback?${new URLSearchParams({ state, code })}`;

  const other = await browser.newContext();
  await signIn(other.request, uniqueEmail());
  const refused = await other.request.get(callback, { maxRedirects: 0 });
  expect(refused.headers().location).toBe(`${WEB_URL}/dashboard/settings?google-tasks=failed`);
  expect((await (await other.request.get(`${API_URL}/api/google-tasks`)).json()).data.connection).toBeNull();
  await other.close();

  const headers = { Authorization: `Bearer ${await user.createApiKey('script', 'write')}` };
  for (const [method, path] of [['GET', ''], ['POST', '/connect'], ['POST', '/sync'], ['DELETE', '']]) {
    const response = await request.fetch(`${API_URL}/api/google-tasks${path}`, { method, headers });
    expect(response.status(), `${method} ${path}`).toBe(403);
  }
  expect((await request.get(callback)).status()).toBe(401);
});

test('a free trial on autopay has a task to decide, ticked by the answer in recr', async ({ page, user }) => {
  await user.addPayment({
    name: 'Audible', amount: 199, currency: 'INR', frequency: 'monthly', trial_start: '2026-11-15', start_date: '2027-02-15',
  });
  const google = await connect(page);
  await expect.poll(google.titles).toEqual(['Keep or cancel Audible? Trial ends 15 Feb']);
  expect((await google.tasks())[0].due.slice(0, 10)).toBe(inDays(3));

  const [{ id }] = await user.payments();
  await gotoDashboard(page, `/dashboard/payment?id=${id}`);
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect.poll(google.titles).toEqual(['✓ Keep or cancel Audible? Trial ends 15 Feb']);
});
