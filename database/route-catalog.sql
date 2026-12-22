-- Reference-only bootstrap for the routes currently configured in lib/data.ts.
-- Adds terminals, corridors, and routes only; it creates no vehicles, trips,
-- bookings, users, or other operational records.
-- Run after schema.sql. Safe to re-run without updating existing rows.

BEGIN;

INSERT INTO terminals (code, name, city, region)
VALUES
  ('BAHIRDAR', 'Bahirdar', 'Bahirdar', 'Amhara'),
  ('GONDAR', 'Gondar', 'Gondar', 'Amhara'),
  ('WERETA', 'Wereta', 'Wereta', 'Amhara'),
  ('ADDIS_ABABA', 'Addis Ababa', 'Addis Ababa', 'Addis Ababa'),
  ('DESSIE', 'Dessie', 'Dessie', 'Amhara'),
  ('MEKELLE', 'Mekelle', 'Mekelle', 'Tigray'),
  ('DEBRE_BIRHAN', 'Debre Birhan', 'Debre Birhan', 'Amhara'),
  ('DEBRE_MARKOS', 'Markos', 'Debre Markos', 'Amhara')
ON CONFLICT (code) DO NOTHING;

INSERT INTO corridors (code, name)
VALUES
  ('COR-BDR-GDR', 'Bahirdar - Gondar'),
  ('COR-BDR-WRT', 'Bahirdar - Wereta'),
  ('COR-BDR-ADD', 'Bahirdar - Addis Ababa'),
  ('COR-BDR-DSS', 'Bahirdar - Dessie'),
  ('COR-BDR-MKL', 'Bahirdar - Mekelle'),
  ('COR-BDR-DBK', 'Bahirdar - Debre Birhan'),
  ('COR-BDR-MRK', 'Bahirdar - Debre Markos'),
  ('COR-GDR-WRT', 'Gondar - Wereta'),
  ('COR-GDR-ADD', 'Gondar - Addis Ababa'),
  ('COR-GDR-DSS', 'Gondar - Dessie'),
  ('COR-GDR-MKL', 'Gondar - Mekelle'),
  ('COR-GDR-DBK', 'Gondar - Debre Birhan'),
  ('COR-GDR-MRK', 'Gondar - Debre Markos')
ON CONFLICT (code) DO NOTHING;

WITH route_seed (
  public_code, corridor_code, origin_code, destination_code,
  name, distance_km, bus_fare, minibus_fare
) AS (
  VALUES
    ('RT-BDR-GDR', 'COR-BDR-GDR', 'BAHIRDAR', 'GONDAR', 'Bahirdar to Gondar', 185, 320, 290),
    ('RT-BDR-WRT', 'COR-BDR-WRT', 'BAHIRDAR', 'WERETA', 'Bahirdar to Wereta', 56, 95, 85),
    ('RT-BDR-ADD', 'COR-BDR-ADD', 'BAHIRDAR', 'ADDIS_ABABA', 'Bahirdar to Addis Ababa', 578, 780, 710),
    ('RT-BDR-DSS', 'COR-BDR-DSS', 'BAHIRDAR', 'DESSIE', 'Bahirdar to Dessie', 401, 560, 510),
    ('RT-BDR-MKL', 'COR-BDR-MKL', 'BAHIRDAR', 'MEKELLE', 'Bahirdar to Mekelle', 528, 740, 670),
    ('RT-BDR-DBK', 'COR-BDR-DBK', 'BAHIRDAR', 'DEBRE_BIRHAN', 'Bahirdar to Debre Birhan', 480, 660, 600),
    ('RT-BDR-MRK', 'COR-BDR-MRK', 'BAHIRDAR', 'DEBRE_MARKOS', 'Bahirdar to Debre Markos', 253, 390, 355),
    ('RT-GDR-BDR', 'COR-BDR-GDR', 'GONDAR', 'BAHIRDAR', 'Gondar to Bahirdar', 185, 320, 290),
    ('RT-GDR-WRT', 'COR-GDR-WRT', 'GONDAR', 'WERETA', 'Gondar to Wereta', 141, 240, 220),
    ('RT-GDR-ADD', 'COR-GDR-ADD', 'GONDAR', 'ADDIS_ABABA', 'Gondar to Addis Ababa', 728, 980, 890),
    ('RT-GDR-DSS', 'COR-GDR-DSS', 'GONDAR', 'DESSIE', 'Gondar to Dessie', 452, 620, 565),
    ('RT-GDR-MKL', 'COR-GDR-MKL', 'GONDAR', 'MEKELLE', 'Gondar to Mekelle', 411, 590, 535),
    ('RT-GDR-DBK', 'COR-GDR-DBK', 'GONDAR', 'DEBRE_BIRHAN', 'Gondar to Debre Birhan', 683, 920, 835),
    ('RT-GDR-MRK', 'COR-GDR-MRK', 'GONDAR', 'DEBRE_MARKOS', 'Gondar to Debre Markos', 514, 700, 635)
)
INSERT INTO routes (
  public_code, corridor_id, origin_terminal_id, destination_terminal_id,
  name, distance_km, default_fare_bus_etb, default_fare_minibus_etb
)
SELECT s.public_code, c.corridor_id, origin.terminal_id, destination.terminal_id,
       s.name, s.distance_km, s.bus_fare, s.minibus_fare
FROM route_seed s
JOIN corridors c ON c.code = s.corridor_code
JOIN terminals origin ON origin.code = s.origin_code
JOIN terminals destination ON destination.code = s.destination_code
ON CONFLICT DO NOTHING;

INSERT INTO terminal_settings (terminal_id)
SELECT terminal_id FROM terminals
WHERE code IN (
  'BAHIRDAR', 'GONDAR', 'WERETA', 'ADDIS_ABABA',
  'DESSIE', 'MEKELLE', 'DEBRE_BIRHAN', 'DEBRE_MARKOS'
)
ON CONFLICT (terminal_id) DO NOTHING;

-- Keep the display name and service-day rollover aligned with the rest of the
-- app. Re-running this file applies these to rows that already exist.
UPDATE terminals SET name = 'Gondar' WHERE code = 'GONDAR';
UPDATE terminal_settings SET service_day_rollover_time = '18:00:00', updated_at = NOW();

-- Route-scoped audit trail: lets each route partition its own admin activity.
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS route_id UUID REFERENCES routes(route_id);
CREATE INDEX IF NOT EXISTS idx_audit_route_created ON audit_logs(route_id, created_at DESC);

COMMIT;
