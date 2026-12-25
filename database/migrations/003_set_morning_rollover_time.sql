-- Set terminal service-day rollover time to 06:00 EAT (12:00 Ethiopian Local Time / 03:00 UTC).
-- Run once against an existing database if you also want terminal_settings rows updated:
--   psql "$DATABASE_URL" -f database/migrations/003_set_morning_rollover_time.sql
--
-- Fresh installs get '06:00:00' via database/schema.sql.
ALTER TABLE terminal_settings
  ALTER COLUMN service_day_rollover_time SET DEFAULT '06:00:00';

UPDATE terminal_settings
  SET service_day_rollover_time = '06:00:00',
      updated_at = NOW();
