-- Add the normalized payment instant to payment_transactions.
-- Run once against an existing database after schema.sql:
--   psql "$DATABASE_URL" -f database/migrations/001_add_payment_timestamp.sql
--
-- Fresh installs get paid_at from database/schema.sql. Existing rows keep
-- NULL until their next webhook event; backfill from provider records if needed.
ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_payment_paid_at
  ON payment_transactions (paid_at);