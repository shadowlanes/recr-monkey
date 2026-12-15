import { Frequency } from '../lib/money';
import { AmountType, PaymentKind } from '../lib/bills';

// Types for payment sources
export interface PaymentSource {
  id: string;
  user_id: string;
  name: string;
  type: 'bank_account' | 'debit_card' | 'credit_card';
  identifier: string;
  created_at?: string;
}

// Types for recurring payments.
// payment_source_id and category are optional metadata.
export interface RecurringPayment {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  currency: string;
  frequency: Frequency;
  payment_source_id: string | null;
  start_date: string;
  // Nothing is charged on this day or after; null while it runs on.
  end_date?: string | null;
  category: string | null;
  // A subscription, or a bill (utilities). Only bills vary: a variable
  // bill's amount is its latest posted bill.
  kind: PaymentKind;
  amount_type: AmountType;
  created_via?: string;
  created_at?: string;
}

// One charge, in the payment's billing currency: a posted bill of a variable
// bill, or a past charge of a fixed payment (the backend records those).
export interface BillAmount {
  id: string;
  user_id: string;
  payment_id: string;
  due_date: string;
  amount: number;
  created_at?: string;
}
