-- bill_amounts becomes charges: it now holds the charges of every payment,
-- the posted bills of variable bills, as before, and one row per past charge
-- of a fixed payment. The backend records the latter as their dates pass
-- (BillService).
ALTER TABLE IF EXISTS bill_amounts RENAME TO charges;
ALTER INDEX IF EXISTS bill_amounts_pkey RENAME TO charges_pkey;
ALTER INDEX IF EXISTS bill_amounts_payment_id_due_date_key RENAME TO charges_payment_id_due_date_key;
ALTER INDEX IF EXISTS bill_amounts_user_id_idx RENAME TO charges_user_id_idx;

-- charges_through is the last day a fixed payment's charges are recorded for.
-- NULL: none yet, start from its first charge date.
ALTER TABLE recurring_payments ADD COLUMN IF NOT EXISTS charges_through DATE;

-- One-time backfill: payments that already exist get their charges from
-- 1 Jan 2026, whatever their start date (it may be a recent or next charge).
UPDATE recurring_payments SET charges_through = '2025-12-31';
