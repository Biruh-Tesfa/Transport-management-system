-- Admin backend tables
-- Run against: menaheriya_transport (after payo_tables.sql)

CREATE TABLE audit_logs (
  audit_id       UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  terminal_id    UUID         REFERENCES terminals(terminal_id),
  actor_user_id  UUID         REFERENCES users(user_id),
  actor_label    VARCHAR(120) NOT NULL,
  action         VARCHAR(100) NOT NULL,
  entity         VARCHAR(80)  NOT NULL,
  entity_id      UUID,
  before_value   JSONB,
  after_value    JSONB,
  reason         TEXT,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE trip_transfer_logs (
  transfer_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id            UUID        NOT NULL REFERENCES trip_schedules(trip_id),
  old_vehicle_id     UUID        REFERENCES vehicles(vehicle_id),
  new_vehicle_id     UUID        NOT NULL REFERENCES vehicles(vehicle_id),
  reason             VARCHAR(30) NOT NULL CHECK (reason IN ('BREAKDOWN','OPERATIONAL_SWAP')),
  fare_adjustment_etb NUMERIC(10,2) NOT NULL DEFAULT 0,
  executed_by_label  VARCHAR(120),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (old_vehicle_id IS NULL OR old_vehicle_id <> new_vehicle_id)
);

CREATE INDEX idx_audit_terminal_created  ON audit_logs(terminal_id, created_at DESC);
CREATE INDEX idx_audit_entity            ON audit_logs(entity, entity_id);
CREATE INDEX idx_transfer_trip           ON trip_transfer_logs(trip_id);
