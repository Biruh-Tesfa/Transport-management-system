-- Allow the Check.et online payment method on bookings.
-- Run once against an existing database after schema.sql:
--   psql "$DATABASE_URL" -f database/migrations/002_allow_check_et_payment_method.sql
--
-- The original constraint only allowed 'PAYO_CBE' and 'CASH'. The Check.et
-- booking flow writes payment_method = 'CHECK_ET', which previously failed the
-- CHECK constraint and aborted every online booking. Fresh installs already
-- accept 'CHECK_ET' via database/schema.sql.
ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS bookings_payment_method_check;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_payment_method_check
  CHECK (payment_method IN ('CHECK_ET', 'PAYO_CBE', 'CASH'));
