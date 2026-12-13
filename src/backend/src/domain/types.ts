// Row shapes as the API returns them. DATE columns arrive as 'YYYY-MM-DD'
// strings and NUMERIC as numbers (see db/Database.ts).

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
  category: string | null;
  created_via: CreatedVia;
  created_at: string;
}

/** The fields a user sets on a subscription. */
export type SubscriptionFields = Pick<
  Subscription,
  'name' | 'amount' | 'currency' | 'frequency' | 'start_date' | 'payment_source_id' | 'category'
>;

/** The fields a user sets on a payment source. */
export type PaymentSourceFields = Pick<PaymentSource, 'name' | 'type' | 'identifier'>;

export interface UserPreferences {
  user_id: string;
  display_currency: string;
  updated_at?: string;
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
