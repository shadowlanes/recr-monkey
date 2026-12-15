-- When a payment ends: nothing is charged on this day or after. NULL: it runs on.
ALTER TABLE recurring_payments ADD COLUMN IF NOT EXISTS end_date DATE;
