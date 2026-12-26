-- A free trial: the day it began, for a subscription whose first charge
-- (start_date) comes a whole number of billing cycles later. NULL: no trial.
-- trial_kept: the user said they keep it. Cancelled, end_date is start_date.
ALTER TABLE recurring_payments
  ADD COLUMN IF NOT EXISTS trial_start DATE,
  ADD COLUMN IF NOT EXISTS trial_kept BOOLEAN NOT NULL DEFAULT FALSE;

-- A trial has a task of its own (keep or cancel?), beside the one to pay its
-- first charge.
ALTER TABLE charge_tasks
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'charge' CHECK (kind IN ('charge', 'trial'));
ALTER TABLE charge_tasks DROP CONSTRAINT IF EXISTS charge_tasks_user_id_payment_id_charge_date_key;
ALTER TABLE charge_tasks DROP CONSTRAINT IF EXISTS charge_tasks_one_per_charge;
ALTER TABLE charge_tasks
  ADD CONSTRAINT charge_tasks_one_per_charge UNIQUE (user_id, payment_id, charge_date, kind);
