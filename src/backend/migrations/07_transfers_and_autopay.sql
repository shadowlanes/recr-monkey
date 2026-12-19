-- A transfer is the user's own money moving (a card repayment, savings): it is
-- due like a bill, but never counts as spending.
ALTER TABLE recurring_payments DROP CONSTRAINT IF EXISTS recurring_payments_kind_check;
ALTER TABLE recurring_payments
  ADD CONSTRAINT recurring_payments_kind_check CHECK (kind IN ('subscription', 'bill', 'transfer'));

-- autopay: it charges itself. Otherwise the user pays it, and each charge from
-- pay_since on stays due until marked paid. Existing bills start from today, so
-- nothing older turns up as late.
ALTER TABLE recurring_payments
  ADD COLUMN IF NOT EXISTS autopay BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS pay_since DATE NOT NULL DEFAULT CURRENT_DATE;
UPDATE recurring_payments SET autopay = FALSE WHERE kind = 'bill';

-- Whether a charge is paid. Everything recorded so far is.
ALTER TABLE charges ADD COLUMN IF NOT EXISTS paid BOOLEAN NOT NULL DEFAULT TRUE;
