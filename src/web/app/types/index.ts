import { Frequency } from '../lib/money';
import { AmountType, PaymentKind } from '../lib/bills';

export interface PaymentSource {
  id: string;
  name: string;
  type: 'bank_account' | 'debit_card' | 'credit_card';
  identifier: string;
}

// payment_source_id and category are optional metadata.
export interface RecurringPayment {
  id: string;
  name: string;
  amount: number;
  currency: string;
  frequency: Frequency;
  payment_source_id: string | null;
  start_date: string;
  // Nothing is charged on this day or after; null while it runs on.
  end_date?: string | null;
  category: string | null;
  // A subscription, a bill (utilities), or a transfer (a card repayment, never
  // spending). A subscription never varies; what varies has its latest posted
  // bill as amount.
  kind: PaymentKind;
  amount_type: AmountType;
  // It charges itself; false: the user pays it and marks each charge paid.
  autopay: boolean;
  // The day its free trial began; start_date is then the first charge.
  trial_start?: string | null;
  // The user keeps it after the trial.
  trial_kept?: boolean;
  // Charges before this day are not asked about. Set by the backend.
  pay_since?: string;
}

// One charge, in the payment's billing currency: a posted bill of a variable
// bill, or a past charge of a fixed payment (the backend records those).
export interface BillAmount {
  id: string;
  payment_id: string;
  due_date: string;
  amount: number;
  // false: the user still has to pay it.
  paid: boolean;
  // false: ticked in Google Tasks without its bill, so amount is the last bill's.
  amount_confirmed?: boolean;
}
