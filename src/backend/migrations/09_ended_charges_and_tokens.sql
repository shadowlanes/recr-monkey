-- true: the charge falls on or after its payment's end date, so it never
-- happened. Kept, unlisted, so a corrected end date brings it back as it was.
ALTER TABLE charges ADD COLUMN IF NOT EXISTS ended BOOLEAN NOT NULL DEFAULT FALSE;

-- Written since migration 08 but never read.
ALTER TABLE charge_tasks DROP COLUMN IF EXISTS task_date;

-- Google sign-in tokens were saved with the account and never used. They are
-- no longer saved (AuthFactory).
UPDATE account SET "accessToken" = NULL, "refreshToken" = NULL, "idToken" = NULL
WHERE COALESCE("accessToken", "refreshToken", "idToken") IS NOT NULL;
