-- Bills: a recurring payment can be a subscription or a bill. A bill's amount
-- is fixed (same every time) or variable (posted per bill). For a variable
-- bill, recurring_payments.amount always holds the latest posted bill.
ALTER TABLE recurring_payments
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'subscription'
    CHECK (kind IN ('subscription', 'bill')),
  ADD COLUMN IF NOT EXISTS amount_type TEXT NOT NULL DEFAULT 'fixed'
    CHECK (amount_type IN ('fixed', 'variable'));

-- One posted amount per bill per due date, in the payment's billing currency.
CREATE TABLE IF NOT EXISTS bill_amounts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT NOT NULL,
  payment_id TEXT NOT NULL REFERENCES recurring_payments(id) ON DELETE CASCADE,
  due_date DATE NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount > 0),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (payment_id, due_date)
);

CREATE INDEX IF NOT EXISTS bill_amounts_user_id_idx ON bill_amounts(user_id, due_date);

DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'user') THEN
    ALTER TABLE bill_amounts
      DROP CONSTRAINT IF EXISTS bill_amounts_user_id_fkey,
      ADD CONSTRAINT bill_amounts_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
  END IF;
END $$;
