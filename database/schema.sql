-- Menaheriya transport management system
-- PostgreSQL 16. Connect to a new database named menaheriya_transport first.
-- Run this file once; it creates objects in the public schema.
-- This DDL defines storage only. The application still needs repositories,
-- authorization, and a scheduled job to perform the daily rollover.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role AS ENUM (
  'PASSENGER',
  'STATION_ADMIN',
  'TERMINAL_SUPER_ADMIN',
  'DRIVER',
  'MAHBERAT_ADMIN',
  'SYS_ADMIN'
);

CREATE TYPE vehicle_type AS ENUM ('BUS', 'MINIBUS');
CREATE TYPE vehicle_queue_status AS ENUM ('WAITING', 'ASSIGNED', 'MAINTENANCE', 'OFF_QUEUE');
CREATE TYPE trip_status AS ENUM ('SCHEDULED', 'OPEN', 'FULL', 'DELAYED', 'DEPARTED', 'CANCELLED');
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
CREATE TYPE payment_status AS ENUM ('INITIATED', 'CONFIRMED', 'LATE_CONFIRMED', 'AMOUNT_MISMATCH', 'FAILED');
CREATE TYPE refund_status AS ENUM ('REFUND_PENDING', 'REFUNDED', 'FAILED');
CREATE TYPE daily_job_status AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

CREATE TABLE terminals (
  terminal_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  city VARCHAR(80) NOT NULL,
  region VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE corridors (
  corridor_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE routes (
  route_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code VARCHAR(60) UNIQUE,
  corridor_id UUID NOT NULL REFERENCES corridors(corridor_id),
  origin_terminal_id UUID NOT NULL REFERENCES terminals(terminal_id),
  destination_terminal_id UUID NOT NULL REFERENCES terminals(terminal_id),
  name VARCHAR(160) NOT NULL,
  distance_km NUMERIC(8, 2) NOT NULL CHECK (distance_km > 0),
  default_fare_bus_etb NUMERIC(10, 2) NOT NULL CHECK (default_fare_bus_etb >= 0),
  default_fare_minibus_etb NUMERIC(10, 2) NOT NULL CHECK (default_fare_minibus_etb >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (origin_terminal_id <> destination_terminal_id),
  UNIQUE (origin_terminal_id, destination_terminal_id)
);

CREATE TABLE mahberats (
  mahberat_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL UNIQUE,
  contact_phone VARCHAR(30),
  settlement_account_ref TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role user_role NOT NULL,
  username VARCHAR(80) UNIQUE,
  email VARCHAR(254) UNIQUE,
  phone VARCHAR(30),
  password_hash TEXT,
  auth_provider VARCHAR(40),
  auth_subject VARCHAR(200),
  terminal_id UUID REFERENCES terminals(terminal_id),
  language_pref VARCHAR(5) NOT NULL DEFAULT 'EN' CHECK (language_pref IN ('EN', 'AM')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (auth_provider, auth_subject),
  CHECK (
    (auth_provider IS NULL AND auth_subject IS NULL)
    OR (auth_provider IS NOT NULL AND auth_subject IS NOT NULL)
  )
);

-- Route-level access for station admins. Terminal super-admin access is scoped
-- by users.terminal_id and must also be enforced by server-side authorization.
CREATE TABLE user_route_access (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  route_id UUID NOT NULL REFERENCES routes(route_id) ON DELETE CASCADE,
  granted_by_user_id UUID REFERENCES users(user_id),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, route_id)
);

CREATE TABLE terminal_settings (
  terminal_id UUID PRIMARY KEY REFERENCES terminals(terminal_id) ON DELETE CASCADE,
  time_zone TEXT NOT NULL DEFAULT 'Africa/Addis_Ababa',
  service_day_rollover_time TIME NOT NULL DEFAULT '06:00:00',
  base_lock_seconds INTEGER NOT NULL DEFAULT 300 CHECK (base_lock_seconds BETWEEN 90 AND 900),
  scarcity_threshold_seats INTEGER NOT NULL DEFAULT 3 CHECK (scarcity_threshold_seats >= 0),
  scarcity_lock_seconds INTEGER NOT NULL DEFAULT 180 CHECK (scarcity_lock_seconds BETWEEN 90 AND 900),
  max_tickets_per_booking INTEGER NOT NULL DEFAULT 4 CHECK (max_tickets_per_booking BETWEEN 1 AND 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE daily_configs (
  config_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  terminal_id UUID NOT NULL REFERENCES terminals(terminal_id),
  operational_date DATE NOT NULL,
  base_lock_seconds INTEGER NOT NULL DEFAULT 300 CHECK (base_lock_seconds BETWEEN 90 AND 900),
  scarcity_threshold_seats INTEGER NOT NULL DEFAULT 3 CHECK (scarcity_threshold_seats >= 0),
  scarcity_lock_seconds INTEGER NOT NULL DEFAULT 180 CHECK (scarcity_lock_seconds BETWEEN 90 AND 900),
  max_tickets_per_booking INTEGER NOT NULL DEFAULT 4 CHECK (max_tickets_per_booking BETWEEN 1 AND 4),
  created_by_user_id UUID REFERENCES users(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (terminal_id, operational_date)
);

-- One row per terminal/service date makes a scheduled rollover idempotent.
-- A Vercel Cron or equivalent worker must claim and complete these rows.
CREATE TABLE daily_rollovers (
  rollover_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  terminal_id UUID NOT NULL REFERENCES terminals(terminal_id),
  service_date DATE NOT NULL,
  status daily_job_status NOT NULL DEFAULT 'RUNNING',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts > 0),
  error_message TEXT,
  UNIQUE (terminal_id, service_date)
);

CREATE TABLE vehicles (
  vehicle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code VARCHAR(40) UNIQUE,
  corridor_id UUID NOT NULL REFERENCES corridors(corridor_id),
  home_terminal_id UUID REFERENCES terminals(terminal_id),
  plate_number VARCHAR(25) NOT NULL UNIQUE,
  type vehicle_type NOT NULL,
  seat_capacity INTEGER NOT NULL CHECK (seat_capacity > 0),
  mahberat_id UUID NOT NULL REFERENCES mahberats(mahberat_id),
  driver_user_id UUID REFERENCES users(user_id),
  driver_name VARCHAR(120),
  driver_phone VARCHAR(30),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Queue membership and FIFO position are per directed route; corridor vehicles
-- can therefore be shared while each route keeps its own queue.
CREATE TABLE vehicle_queue (
  queue_entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES routes(route_id),
  vehicle_id UUID NOT NULL REFERENCES vehicles(vehicle_id),
  queue_position INTEGER NOT NULL DEFAULT 0 CHECK (queue_position >= 0),
  status vehicle_queue_status NOT NULL DEFAULT 'OFF_QUEUE',
  joined_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (route_id, vehicle_id),
  CHECK ((status = 'WAITING' AND queue_position > 0) OR status <> 'WAITING')
);

CREATE TABLE trip_schedules (
  trip_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code VARCHAR(40) UNIQUE,
  route_id UUID NOT NULL REFERENCES routes(route_id),
  vehicle_id UUID REFERENCES vehicles(vehicle_id),
  departure_at TIMESTAMPTZ NOT NULL,
  booking_opens_at TIMESTAMPTZ,
  booking_closes_at TIMESTAMPTZ,
  fare_etb NUMERIC(10, 2) NOT NULL CHECK (fare_etb >= 0),
  total_seats INTEGER NOT NULL DEFAULT 0 CHECK (total_seats >= 0),
  remaining_seats INTEGER NOT NULL DEFAULT 0 CHECK (remaining_seats >= 0),
  status trip_status NOT NULL DEFAULT 'SCHEDULED',
  delay_minutes INTEGER CHECK (delay_minutes IS NULL OR delay_minutes > 0),
  auto_assigned BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_by_user_id UUID REFERENCES users(user_id),
  cancel_reason TEXT,
  created_by_user_id UUID REFERENCES users(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (remaining_seats <= total_seats),
  CHECK (
    (vehicle_id IS NULL AND total_seats = 0 AND remaining_seats = 0)
    OR (vehicle_id IS NOT NULL AND total_seats > 0)
  ),
  CHECK (booking_opens_at IS NULL OR booking_closes_at IS NULL OR booking_closes_at > booking_opens_at)
);

-- ✅ CREATED (via payo_tables.sql)
CREATE TABLE bookings (
  booking_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key UUID UNIQUE,
  trip_id UUID NOT NULL REFERENCES trip_schedules(trip_id),
  buyer_name VARCHAR(120) NOT NULL,
  buyer_phone VARCHAR(30) NOT NULL,
  ticket_quantity INTEGER NOT NULL CHECK (ticket_quantity BETWEEN 1 AND 4),
  unit_fare_etb NUMERIC(10, 2) NOT NULL CHECK (unit_fare_etb >= 0),
  total_etb NUMERIC(10, 2) NOT NULL CHECK (total_etb >= 0),
  booking_channel VARCHAR(20) NOT NULL CHECK (booking_channel IN ('ONLINE', 'STATION_ADMIN')),
  payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('CHECK_ET', 'PAYO_CBE', 'CASH')),
  certificate_code VARCHAR(12) UNIQUE,
  qr_token_hash TEXT UNIQUE,
  lock_expires_at TIMESTAMPTZ,
  payo_order_id VARCHAR(120) UNIQUE,
  created_by_user_id UUID REFERENCES users(user_id),
  status booking_status NOT NULL DEFAULT 'PENDING_PAYMENT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_etb = unit_fare_etb * ticket_quantity)
);

-- ✅ CREATED (via payo_tables.sql)
CREATE TABLE booking_passengers (
  passenger_entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(booking_id) ON DELETE CASCADE,
  full_name VARCHAR(120) NOT NULL,
  boarded_status VARCHAR(10) NOT NULL DEFAULT 'WAITING' CHECK (boarded_status IN ('WAITING', 'BOARDED')),
  checked_in_at TIMESTAMPTZ,
  checked_in_by_user_id UUID REFERENCES users(user_id),
  device_id VARCHAR(120)
);

-- ✅ CREATED (via payo_tables.sql)
CREATE TABLE payment_transactions (
  payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(booking_id),
  gateway VARCHAR(30) NOT NULL DEFAULT 'PAYO_CBE',
  payo_order_id VARCHAR(120),
  provider_reference VARCHAR(100) UNIQUE,
  checkout_url TEXT,
  amount_etb NUMERIC(10, 2) NOT NULL CHECK (amount_etb >= 0),
  status payment_status NOT NULL DEFAULT 'INITIATED',
  webhook_event_id VARCHAR(120) UNIQUE,
  webhook_verified_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ✅ CREATED (via payo_tables.sql)
CREATE TABLE refunds (
  refund_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID REFERENCES payment_transactions(payment_id),
  booking_id UUID NOT NULL REFERENCES bookings(booking_id),
  amount_etb NUMERIC(10, 2) NOT NULL CHECK (amount_etb >= 0),
  reason VARCHAR(40) NOT NULL CHECK (
    reason IN ('CANCELLED_BY_PASSENGER', 'TRIP_CANCELLED', 'LATE_PAYMENT', 'FARE_DIFFERENCE', 'DELAY')
  ),
  status refund_status NOT NULL DEFAULT 'REFUND_PENDING',
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ✅ CREATED (via admin_tables.sql)
CREATE TABLE trip_transfer_logs (
  transfer_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES trip_schedules(trip_id),
  old_vehicle_id UUID REFERENCES vehicles(vehicle_id),
  new_vehicle_id UUID NOT NULL REFERENCES vehicles(vehicle_id),
  reason VARCHAR(30) NOT NULL CHECK (reason IN ('BREAKDOWN', 'OPERATIONAL_SWAP')),
  fare_adjustment_etb NUMERIC(10, 2) NOT NULL DEFAULT 0,
  executed_by_user_id UUID REFERENCES users(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (old_vehicle_id IS NULL OR old_vehicle_id <> new_vehicle_id)
);

-- ✅ CREATED (via admin_tables.sql)
CREATE TABLE audit_logs (
  audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  terminal_id UUID REFERENCES terminals(terminal_id),
  route_id UUID REFERENCES routes(route_id),
  actor_user_id UUID REFERENCES users(user_id),
  actor_label VARCHAR(120) NOT NULL,
  action VARCHAR(100) NOT NULL,
  entity VARCHAR(80) NOT NULL,
  entity_id UUID,
  before_value JSONB,
  after_value JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE support_threads (
  thread_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  terminal_id UUID NOT NULL REFERENCES terminals(terminal_id),
  requester_role VARCHAR(16) NOT NULL CHECK (requester_role IN ('PASSENGER', 'ADMIN')),
  requester_user_id UUID REFERENCES users(user_id),
  requester_name VARCHAR(120) NOT NULL,
  requester_phone VARCHAR(30),
  lookup_code_hash TEXT UNIQUE,
  subject VARCHAR(120) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE support_messages (
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES support_threads(thread_id) ON DELETE CASCADE,
  sender_user_id UUID REFERENCES users(user_id),
  sender_role VARCHAR(24) NOT NULL CHECK (sender_role IN ('PASSENGER', 'ADMIN', 'SUPER_ADMIN')),
  sender_name VARCHAR(120) NOT NULL,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notification_logs (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID REFERENCES bookings(booking_id),
  type VARCHAR(40) NOT NULL,
  channel VARCHAR(10) NOT NULL DEFAULT 'SMS' CHECK (channel IN ('SMS', 'EMAIL')),
  status VARCHAR(20) NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  provider_reference VARCHAR(120),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_terminal_role ON users(terminal_id, role) WHERE is_active;
CREATE INDEX idx_routes_corridor ON routes(corridor_id);
CREATE INDEX idx_vehicles_corridor ON vehicles(corridor_id) WHERE is_active;
CREATE INDEX idx_vehicle_queue_fifo ON vehicle_queue(route_id, queue_position) WHERE status = 'WAITING';
CREATE UNIQUE INDEX uq_vehicle_queue_position
  ON vehicle_queue(route_id, queue_position)
  WHERE status = 'WAITING';
CREATE INDEX idx_trip_departure ON trip_schedules(route_id, departure_at);
CREATE INDEX idx_trip_open_departures ON trip_schedules(departure_at) WHERE status IN ('OPEN', 'DELAYED');
CREATE UNIQUE INDEX uq_trip_route_departure
  ON trip_schedules(route_id, departure_at)
  WHERE status <> 'CANCELLED';
CREATE INDEX idx_booking_phone_trip ON bookings(buyer_phone, trip_id);
CREATE INDEX idx_booking_lock_expiry ON bookings(lock_expires_at) WHERE status = 'PENDING_PAYMENT';
CREATE INDEX idx_bookings_payo_order ON bookings(payo_order_id);
CREATE INDEX idx_payment_booking_created ON payment_transactions(booking_id, created_at DESC);
CREATE INDEX idx_payment_payo_order ON payment_transactions(payo_order_id);
CREATE INDEX idx_audit_terminal_created ON audit_logs(terminal_id, created_at DESC);
CREATE INDEX idx_support_threads_terminal_updated ON support_threads(terminal_id, updated_at DESC);
CREATE INDEX idx_support_messages_thread_created ON support_messages(thread_id, created_at);
