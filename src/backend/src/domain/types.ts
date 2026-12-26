// Row shapes as the API returns them. DATE columns arrive as 'YYYY-MM-DD'
// strings and NUMERIC as numbers (see db/Database.ts).

import type { AmountType, PaymentKind } from '../lib/bills.ts';
import type { Frequency } from '../lib/money.ts';

export type CreatedVia = 'web' | 'api' | 'mcp';
type PaymentSourceType = 'bank_account' | 'debit_card' | 'credit_card';
export type KeyScope = 'read' | 'write';

export interface PaymentSource {
  id: string;
  user_id: string;
  name: string;
  type: PaymentSourceType;
  identifier: string;
  created_at: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  currency: string;
  frequency: Frequency;
  payment_source_id: string | null;
  start_date: string;
  /** Nothing is charged on this day or after; null while it runs on. */
  end_date: string | null;
  category: string | null;
  /** A subscription, a bill (utilities and the like), or a transfer (a card repayment, savings): never spending. */
  kind: PaymentKind;
  /** 'variable' (never a subscription): amount is then the latest posted bill. */
  amount_type: AmountType;
  /** It charges itself. Otherwise the user pays it and marks each charge paid. */
  autopay: boolean;
  /** The day its free trial began; start_date is then the first charge. null: no trial. */
  trial_start: string | null;
  /** The user decided to keep it after the trial. */
  trial_kept: boolean;
  /** Paid by hand since: charges before this day count as paid. */
  pay_since: string;
  created_via: CreatedVia;
  created_at: string;
}

/** The fields set when a subscription is saved; pay_since is the service's. */
export type SubscriptionFields = Omit<Subscription, 'id' | 'user_id' | 'created_via' | 'created_at'>;

/**
 * One charge, in the payment's billing currency: a posted bill of a variable
 * bill, or a past charge of a fixed payment (recorded automatically).
 */
export interface Charge {
  id: string;
  user_id: string;
  payment_id: string;
  due_date: string;
  amount: number;
  /** False only for a payment made by hand that is not marked paid yet. */
  paid: boolean;
  /** False when ticked in Google Tasks without its bill: amount is the last bill's. */
  amount_confirmed: boolean;
  created_at: string;
}

/** The fields a user sets on a payment source. */
export type PaymentSourceFields = Pick<PaymentSource, 'name' | 'type' | 'identifier'>;

export interface UserPreferences {
  display_currency: string;
}

export interface ApiKey {
  id: string;
  name: string;
  scope: KeyScope;
  key_hint: string;
  last_used_at: string | null;
  created_at: string;
}

/** Who is calling, however they authenticated. */
export interface Principal {
  userId: string;
  via: 'session' | 'api_key' | 'oauth';
  canWrite: boolean;
}

/** The Google account whose task list mirrors the user's charges. */
export interface GoogleConnection {
  user_id: string;
  account_id: string;
  email: string;
  /** Encrypted. */
  refresh_token: string;
  list_id: string | null;
  /** lost: Google no longer accepts the saved access. */
  status: 'connected' | 'lost';
  last_synced_at: string | null;
}

/** The Google task of one charge (or of a trial about to charge), and what it was last told. */
export interface ChargeTask {
  id: string;
  user_id: string;
  payment_id: string;
  /** On the payment's schedule: what identifies the charge. */
  charge_date: string;
  /** trial: asks whether to keep it, before its first charge. */
  kind: 'charge' | 'trial';
  due_date: string;
  task_id: string;
  title: string;
  notes: string;
  url: string | null;
  /** dismissed: the user deleted the task, so it is not created again. */
  state: 'open' | 'done' | 'dismissed';
}

export type ChargeTaskFields = Omit<ChargeTask, 'id' | 'user_id'>;
