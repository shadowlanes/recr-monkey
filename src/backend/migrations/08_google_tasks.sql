-- Google Tasks: each charge the user pays by hand is a task in their Google
-- account, and ticking it marks the charge paid.

-- One connected Google account per user. Only the refresh token is kept, encrypted.
CREATE TABLE IF NOT EXISTS google_connections (
  user_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL, -- Google's own id of the account
  email TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  list_id TEXT, -- the "recr" task list, once created
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'lost')),
  last_synced_at TIMESTAMP WITH TIME ZONE,
  last_attempt_at TIMESTAMP WITH TIME ZONE,
  -- Held while a sync runs; expires in case its process died.
  locked_until TIMESTAMP WITH TIME ZONE,
  connected_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- The task of each charge, and what it was last told. A payment's id is not a
-- foreign key: its tasks still have to be removed once it is deleted.
CREATE TABLE IF NOT EXISTS charge_tasks (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT NOT NULL REFERENCES google_connections(user_id) ON DELETE CASCADE,
  payment_id TEXT NOT NULL,
  charge_date DATE NOT NULL, -- on the payment's schedule: what identifies the charge
  due_date DATE NOT NULL, -- when it is due: a posted bill can have its own date
  task_id TEXT NOT NULL,
  task_date DATE NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL,
  url TEXT,
  -- dismissed: the user deleted the task, so it is not created again.
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'dismissed')),
  UNIQUE (user_id, payment_id, charge_date)
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'user') THEN
    ALTER TABLE google_connections
      DROP CONSTRAINT IF EXISTS google_connections_user_id_fkey,
      ADD CONSTRAINT google_connections_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
  END IF;
END $$;

-- false: ticked in Google Tasks before its bill came in, so the amount is the
-- last bill's until the user confirms it.
ALTER TABLE charges ADD COLUMN IF NOT EXISTS amount_confirmed BOOLEAN NOT NULL DEFAULT TRUE;
