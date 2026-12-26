import { randomUUID } from 'node:crypto';
import { test as base, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { API_URL, TODAY, WEB_URL } from './env';

// Fixed USD-based rates so every converted number is predictable.
// 1 USD = 80 INR = 4 AED.
const RATES = { USD: 1, INR: 80, AED: 4, EUR: 0.9, GBP: 0.8, JPY: 150, CAD: 1.4, AUD: 1.5 };

type Frequency = 'weekly' | 'monthly' | '4weeks' | 'quarterly' | 'yearly';

export interface PaymentInput {
  name: string;
  amount: number;
  currency: string;
  frequency: Frequency;
  start_date: string;
  category?: string | null;
  payment_source_id?: string | null;
  end_date?: string | null;
  kind?: 'subscription' | 'bill' | 'transfer';
  amount_type?: 'fixed' | 'variable';
  // Left out: here a subscription is on autopay, the rest is paid by hand (the
  // app itself defaults to by hand for all).
  autopay?: boolean;
  trial_start?: string | null;
  trial_kept?: boolean;
}

export interface BillInput {
  payment_id: string;
  amount: number;
  due_date?: string;
  paid?: boolean;
}

export interface SourceInput {
  name: string;
  type: 'credit_card' | 'debit_card' | 'bank_account';
  identifier: string;
}

// A throwaway signed-in user, with helpers that seed data straight through
// the REST API (same cookie jar as the page, so the page sees it).
export class TestUser {
  constructor(
    readonly email: string,
    private readonly request: APIRequestContext,
  ) {}

  private async call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, data?: unknown): Promise<T> {
    const response = await this.request.fetch(`${API_URL}${path}`, {
      method,
      data,
      headers: { Origin: WEB_URL },
    });
    const body = await response.json();
    if (!response.ok() || body.error) {
      throw new Error(`${method} ${path} failed (${response.status()}): ${JSON.stringify(body)}`);
    }
    return body.data as T;
  }

  async addPayment(input: PaymentInput): Promise<{ id: string }> {
    const [row] = await this.call<{ id: string }[]>('POST', '/api/recurring-payments', {
      category: null,
      payment_source_id: null,
      autopay: (input.kind ?? 'subscription') === 'subscription',
      ...input,
    });
    return row;
  }

  /** Posts a variable bill's amount (the payment's amount follows the latest bill). */
  async postBill(input: BillInput): Promise<{ id: string }> {
    return (await this.call<{ bill: { id: string } }>('POST', '/api/bills', input)).bill;
  }

  async bills(): Promise<{ id: string; payment_id: string; due_date: string; amount: number; paid: boolean; amount_confirmed: boolean }[]> {
    return this.call('GET', '/api/bills');
  }

  /**
   * Fixes the past charges the page sees for fixed payments, by payment name
   * (none for the rest). The backend records them by its own, real clock, not
   * the browser's TODAY. Posted bills of variable bills stay live.
   */
  async stubCharges(page: Page, charges: Record<string, [due_date: string, amount: number, paid?: boolean][]>): Promise<void> {
    const payments = await this.payments();
    const variable = new Set(payments.filter((row) => row.amount_type === 'variable').map((row) => row.id));
    const fixed = payments.flatMap((payment) =>
      (charges[payment.name] ?? []).map(([due_date, amount, paid = true]) => ({
        id: `${payment.id}-${due_date}`,
        payment_id: payment.id,
        due_date,
        amount,
        paid,
      })),
    );
    await page.route(`${API_URL}/api/bills`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      const posted = (body.data as { payment_id: string; due_date: string }[]).filter((row) =>
        variable.has(row.payment_id),
      );
      const data = [...posted, ...fixed].sort((a, b) => b.due_date.localeCompare(a.due_date));
      await route.fulfill({ response, json: { ...body, data } });
    });
  }

  /**
   * Fixes the day from which the page asks about payments made by hand. The
   * backend sets it by its real clock, not the browser's TODAY.
   */
  async stubPaySince(page: Page, pay_since: string): Promise<void> {
    await page.route(`${API_URL}/api/recurring-payments`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      const data = (body.data as object[]).map((row) => ({ ...row, pay_since }));
      await route.fulfill({ response, json: { ...body, data } });
    });
  }

  async addSource(input: SourceInput): Promise<{ id: string }> {
    const [row] = await this.call<{ id: string }[]>('POST', '/api/payment-sources', input);
    return row;
  }

  async payments(): Promise<(Required<PaymentInput> & { id: string })[]> {
    return this.call('GET', '/api/recurring-payments');
  }

  async displayCurrency(): Promise<string> {
    return (await this.call<{ display_currency: string }>('GET', '/api/preferences')).display_currency;
  }

  async setDisplayCurrency(currency: string): Promise<void> {
    await this.call('PUT', '/api/preferences', { display_currency: currency });
  }

  /** Creates an API key and returns its secret (shown only once). */
  async createApiKey(name: string, scope: 'read' | 'write'): Promise<string> {
    return (await this.call<{ key: string }>('POST', '/api/api-keys', { name, scope })).key;
  }
}

export function uniqueEmail() {
  return `e2e-${randomUUID()}@test.local`;
}

export async function signIn(request: APIRequestContext, email: string) {
  const response = await request.post(`${API_URL}/api/auth/dev-login`, {
    data: { email, password: 'irrelevant-dev-login' },
    headers: { Origin: WEB_URL },
  });
  if (!response.ok()) {
    throw new Error(
      `dev-login failed (${response.status()}). Is the backend running with DEV_AUTH_BYPASS=true? ${await response.text()}`,
    );
  }
}

interface Fixtures {
  /** A fresh signed-in user, display currency INR. The page shares its session. */
  user: TestUser;
  /** Console errors and uncaught page errors seen during the test. */
  consoleErrors: string[];
}

export const test = base.extend<Fixtures>({
  // Every page: fixed exchange rates and a fixed "today".
  page: async ({ page }, use) => {
    await page.route(`${API_URL}/api/rates`, (route) =>
      route.fulfill({
        json: { data: { base: 'USD', rates: RATES, fetched_at: TODAY }, error: null },
      }),
    );
    await page.clock.setFixedTime(TODAY);
    await use(page);
  },

  user: async ({ page }, use) => {
    const email = uniqueEmail();
    const request = page.context().request;
    await signIn(request, email);
    const user = new TestUser(email, request);
    await user.setDisplayCurrency('INR');
    await use(user);
  },

  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await use(errors);
  },
});

export { expect };

// ---- Page helpers ---------------------------------------------------------

/** The date (YYYY-MM-DD) this many days from the suite's today. */
export function inDays(days: number): string {
  return new Date(Date.parse(TODAY) + days * 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** The app's own notice ("Saved"): Next's dev badge is a role="status" too. */
export function notice(page: Page) {
  return page.locator('main [role="status"][aria-live="polite"]');
}

/** The add page's form, named after its heading (such as "New bill"). */
export function newPaymentForm(page: Page, kind: NonNullable<PaymentInput['kind']> = 'subscription') {
  return page.getByRole('form', { name: `New ${kind}` });
}

/** A payment's own page: its Details form. */
export function detailsForm(page: Page) {
  return page.getByRole('form', { name: 'Details' });
}

/** The agenda's rows on the overview, or the one of a payment. */
export function comingUpRows(page: Page, name?: string) {
  const rows = page.getByRole('region', { name: 'Coming up' }).getByRole('listitem');
  return name ? rows.filter({ has: page.getByText(name, { exact: true }) }) : rows;
}

/** The header's "+ Add" link. */
export function headerAdd(page: Page) {
  return page.locator('header').getByRole('link', { name: 'Add' });
}

/** Saves a payment page's Details through the floating save bar. */
export async function saveDetails(page: Page) {
  const bar = page.getByRole('region', { name: 'Unsaved changes' });
  await bar.getByRole('button', { name: 'Save changes' }).click();
  await expect(bar).toBeHidden();
}

/** The display-currency switch in the dashboard header. */
export function headerCurrency(page: Page) {
  return page.locator('header').getByRole('radiogroup', { name: 'Display currency' });
}

/** Waits until the dashboard shell has rendered for the signed-in user. */
export async function gotoDashboard(page: Page, path = '/dashboard') {
  await page.goto(path);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

/** The app's error banner (Next.js renders its own empty role="alert" route announcer). */
export function errorBanner(scope: Page | Locator) {
  return scope.locator('p[role="alert"]');
}
