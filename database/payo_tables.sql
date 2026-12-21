-- Payo payment integration tables
-- Run against: menaheriya_transport
-- PostgreSQL 19
-- Only the tables needed for the Payo booking + payment flow.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Enums ──────────────────────────────────────────────────────────────────

CREATE TYPE booking_status AS ENUM (
  'PENDING_PAYMENT',
  'PAID',
  'PARTIALLY_BOARDED',
  'BOARDED',
  'EXPIRED',
  'CANCELLED',
  'NO_SHOW',
  'REFUNDED'
);

CREATE TYPE payment_status AS ENUM (
  'INITIATED',
  'CONFIRMED',
  'LATE_CONFIRMED',
  'AMOUNT_MISMATCH',
  'FAILED'
);

CREATE TYPE refund_status AS ENUM (
  'REFUND_PENDING',
  'REFUNDED',
  'FAILED'
);

-- ── Core tables (minimal stubs — full definitions are in schema.sql) ───────
-- These are created here only as foreign-key targets.
-- When you add the full schema later, DROP these stubs first and run schema.sql.

CREATE TABLE IF NOT EXISTS terminals (
  terminal_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code         VARCHAR(40)  NOT NULL UNIQUE,
  name         VARCHAR(120) NOT NULL,
  city         VARCHAR(80)  NOT NULL,
  region       VARCHAR(80)  NOT NULL,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS corridors (
  corridor_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code         VARCHAR(60)  NOT NULL UNIQUE,
  name         VARCHAR(160) NOT NULL,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS routes (
  route_id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  corridor_id              UUID         NOT NULL REFERENCES corridors(corridor_id),
  origin_terminal_id       UUID         NOT NULL REFERENCES terminals(terminal_id),
  destination_terminal_id  UUID         NOT NULL REFERENCES terminals(terminal_id),
  name                     VARCHAR(160) NOT NULL,
  distance_km              NUMERIC(8,2) NOT NULL CHECK (distance_km > 0),
  default_fare_bus_etb     NUMERIC(10,2) NOT NULL CHECK (default_fare_bus_etb >= 0),
  default_fare_minibus_etb NUMERIC(10,2) NOT NULL CHECK (default_fare_minibus_etb >= 0),
  is_active                BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CHECK (origin_terminal_id <> destination_terminal_id),
  UNIQUE (origin_terminal_id, destination_terminal_id)
);

CREATE TABLE IF NOT EXISTS mahberats (
  mahberat_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 VARCHAR(120) NOT NULL UNIQUE,
  contact_phone        VARCHAR(30),
  settlement_account_ref TEXT,
  is_active            BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  user_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role          VARCHAR(30)  NOT NULL,
  username      VARCHAR(80)  UNIQUE,
  email         VARCHAR(254) UNIQUE,
  phone         VARCHAR(30),
  password_hash TEXT,
  terminal_id   UUID         REFERENCES terminals(terminal_id),
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicles (
  vehicle_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  corridor_id      UUID        NOT NULL REFERENCES corridors(corridor_id),
  home_terminal_id UUID        REFERENCES terminals(terminal_id),
  plate_number     VARCHAR(25) NOT NULL UNIQUE,
  type             VARCHAR(10) NOT NULL CHECK (type IN ('BUS','MINIBUS')),
  seat_capacity    INTEGER     NOT NULL CHECK (seat_capacity > 0),
  mahberat_id      UUID        NOT NULL REFERENCES mahberats(mahberat_id),
  is_active        BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trip_schedules (
  trip_id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id             UUID         NOT NULL REFERENCES routes(route_id),
  vehicle_id           UUID         REFERENCES vehicles(vehicle_id),
  departure_at         TIMESTAMPTZ  NOT NULL,
  booking_opens_at     TIMESTAMPTZ,
  booking_closes_at    TIMESTAMPTZ,
  fare_etb             NUMERIC(10,2) NOT NULL CHECK (fare_etb >= 0),
  total_seats          INTEGER      NOT NULL DEFAULT 0 CHECK (total_seats >= 0),
  remaining_seats      INTEGER      NOT NULL DEFAULT 0 CHECK (remaining_seats >= 0),
  status               VARCHAR(20)  NOT NULL DEFAULT 'SCHEDULED',
  delay_minutes        INTEGER      CHECK (delay_minutes IS NULL OR delay_minutes > 0),
  auto_assigned        BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CHECK (remaining_seats <= total_seats)
);

-- ── Payo tables ─────────────────────────────────────────────────────────────

CREATE TABLE bookings (
  booking_id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key         UUID         UNIQUE,
  trip_id             UUID         NOT NULL REFERENCES trip_schedules(trip_id),
  buyer_name          VARCHAR(120) NOT NULL,
  buyer_phone         VARCHAR(30)  NOT NULL,
  ticket_quantity     INTEGER      NOT NULL CHECK (ticket_quantity BETWEEN 1 AND 4),
  unit_fare_etb       NUMERIC(10,2) NOT NULL CHECK (unit_fare_etb >= 0),
  total_etb           NUMERIC(10,2) NOT NULL CHECK (total_etb >= 0),
  booking_channel     VARCHAR(20)  NOT NULL CHECK (booking_channel IN ('ONLINE','STATION_ADMIN')),
  payment_method      VARCHAR(20)  NOT NULL CHECK (payment_method IN ('CHECK_ET','PAYO_CBE','CASH')),
  certificate_code    VARCHAR(12)  UNIQUE,
  qr_token_hash       TEXT         UNIQUE,
  lock_expires_at     TIMESTAMPTZ,
  payo_order_id       VARCHAR(120) UNIQUE,
  created_by_user_id  UUID         REFERENCES users(user_id),
  status              booking_status NOT NULL DEFAULT 'PENDING_PAYMENT',
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CHECK (total_etb = unit_fare_etb * ticket_quantity)
);

CREATE TABLE booking_passengers (
  passenger_entry_id    UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id            UUID         NOT NULL REFERENCES bookings(booking_id) ON DELETE CASCADE,
  full_name             VARCHAR(120) NOT NULL,
  boarded_status        VARCHAR(10)  NOT NULL DEFAULT 'WAITING'
                                     CHECK (boarded_status IN ('WAITING','BOARDED')),
  checked_in_at         TIMESTAMPTZ,
  checked_in_by_user_id UUID         REFERENCES users(user_id),
  device_id             VARCHAR(120)
);

CREATE TABLE payment_transactions (
  payment_id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          UUID         NOT NULL REFERENCES bookings(booking_id),
  gateway             VARCHAR(30)  NOT NULL DEFAULT 'PAYO_CBE',
  payo_order_id       VARCHAR(120),
  provider_reference  VARCHAR(100) UNIQUE,
  checkout_url        TEXT,
  amount_etb          NUMERIC(10,2) NOT NULL CHECK (amount_etb >= 0),
  status              payment_status NOT NULL DEFAULT 'INITIATED',
webhook_event_id VARCHAR(120) UNIQUE,
  webhook_verified_at TIMESTAMPTZ,
  paid_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE refunds (
  refund_id    UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id   UUID         REFERENCES payment_transactions(payment_id),
  booking_id   UUID         NOT NULL REFERENCES bookings(booking_id),
  amount_etb   NUMERIC(10,2) NOT NULL CHECK (amount_etb >= 0),
  reason       VARCHAR(40)  NOT NULL CHECK (
    reason IN ('CANCELLED_BY_PASSENGER','TRIP_CANCELLED','LATE_PAYMENT','FARE_DIFFERENCE','DELAY')
  ),
  status       refund_status NOT NULL DEFAULT 'REFUND_PENDING',
  processed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── Indexes ──────────────────────────────────────────────────────────────────

CREATE INDEX idx_bookings_trip        ON bookings(trip_id);
CREATE INDEX idx_bookings_phone_trip  ON bookings(buyer_phone, trip_id);
CREATE INDEX idx_bookings_lock_expiry ON bookings(lock_expires_at) WHERE status = 'PENDING_PAYMENT';
CREATE INDEX idx_bookings_payo_order  ON bookings(payo_order_id);
CREATE INDEX idx_payment_booking      ON payment_transactions(booking_id, created_at DESC);
CREATE INDEX idx_payment_payo_order   ON payment_transactions(payo_order_id);
