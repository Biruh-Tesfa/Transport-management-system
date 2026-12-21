-- Optional one-time demo bootstrap for the routes and schedules currently
-- displayed by the passenger app. Confirm all fares and distances before use.
-- Run only after schema.sql on a new database; this does not migrate live data.

BEGIN;

INSERT INTO terminals (code, name, city, region)
VALUES
  ('BAHIRDAR', 'Bahirdar', 'Bahirdar', 'Amhara'),
  ('GONDAR', 'Gondar (Gonder)', 'Gondar', 'Amhara'),
  ('WERETA', 'Wereta', 'Wereta', 'Amhara'),
  ('ADDIS_ABABA', 'Addis Ababa', 'Addis Ababa', 'Addis Ababa'),
  ('DESSIE', 'Dessie', 'Dessie', 'Amhara'),
  ('MEKELLE', 'Mekelle', 'Mekelle', 'Tigray'),
  ('DEBRE_BIRHAN', 'Debre Birhan', 'Debre Birhan', 'Amhara'),
  ('DEBRE_MARKOS', 'Debre Markos', 'Debre Markos', 'Amhara')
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

INSERT INTO mahberats (name)
VALUES
  ('Abay Mahberat'),
  ('Tana Mahberat'),
  ('Zengena Mahberat')
ON CONFLICT (name) DO NOTHING;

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
ON CONFLICT (public_code) DO NOTHING;

INSERT INTO terminal_settings (terminal_id)
SELECT terminal_id FROM terminals
WHERE code IN ('BAHIRDAR', 'GONDAR', 'WERETA', 'ADDIS_ABABA', 'DESSIE', 'MEKELLE', 'DEBRE_BIRHAN', 'DEBRE_MARKOS')
ON CONFLICT (terminal_id) DO NOTHING;

WITH vehicle_seed (public_code, corridor_code, plate_number, type, seats, mahberat_name) AS (
  VALUES
    ('V-001', 'COR-BDR-GDR', 'AA-3-91462', 'BUS', 45, 'Abay Mahberat'),
    ('V-002', 'COR-BDR-ADD', 'AA-3-88210', 'BUS', 45, 'Abay Mahberat'),
    ('V-003', 'COR-BDR-DSS', 'AA-3-70244', 'BUS', 45, 'Tana Mahberat'),
    ('V-004', 'COR-BDR-MKL', 'AA-3-55019', 'BUS', 45, 'Tana Mahberat'),
    ('V-005', 'COR-BDR-WRT', 'AA-2-34115', 'MINIBUS', 14, 'Zengena Mahberat'),
    ('V-006', 'COR-BDR-GDR', 'AA-2-67830', 'MINIBUS', 14, 'Zengena Mahberat'),
    ('V-007', 'COR-BDR-GDR', 'AA-2-41223', 'MINIBUS', 14, 'Abay Mahberat'),
    ('V-008', 'COR-BDR-GDR', 'AA-3-12005', 'BUS', 45, 'Tana Mahberat'),
    ('V-009', 'COR-BDR-GDR', 'AA-2-99341', 'MINIBUS', 14, 'Abay Mahberat')
)
INSERT INTO vehicles (public_code, corridor_id, plate_number, type, seat_capacity, mahberat_id)
SELECT s.public_code, c.corridor_id, s.plate_number, s.type::vehicle_type,
       s.seats, m.mahberat_id
FROM vehicle_seed s
JOIN corridors c ON c.code = s.corridor_code
JOIN mahberats m ON m.name = s.mahberat_name
ON CONFLICT (public_code) DO NOTHING;

WITH service_clock AS (
  SELECT NOW() AT TIME ZONE 'Africa/Addis_Ababa' AS local_now
),
service_day AS (
  SELECT CASE
    WHEN EXTRACT(HOUR FROM local_now) < 18 THEN local_now::date - 1
    ELSE local_now::date
  END AS service_date
  FROM service_clock
),
trip_seed (
  public_code, route_code, vehicle_code, day_offset,
  departure_hour, departure_minute, fare, total_seats, remaining_seats,
  status, delay_minutes, auto_assigned
) AS (
  VALUES
    ('TRP-T-001', 'RT-BDR-GDR', 'V-001', 0, 6, 0, 320, 45, 18, 'OPEN', NULL, TRUE),
    ('TRP-T-002', 'RT-BDR-ADD', 'V-002', 0, 7, 30, 780, 45, 7, 'OPEN', NULL, TRUE),
    ('TRP-T-003', 'RT-BDR-WRT', 'V-005', 0, 9, 0, 95, 14, 3, 'OPEN', NULL, TRUE),
    ('TRP-T-004', 'RT-BDR-DSS', 'V-003', 0, 11, 30, 560, 45, 24, 'OPEN', NULL, TRUE),
    ('TRP-T-005', 'RT-BDR-GDR', 'V-006', 0, 14, 0, 290, 14, 11, 'DELAYED', 45, TRUE),
    ('TRP-T-006', 'RT-BDR-MKL', 'V-004', 0, 16, 0, 740, 45, 0, 'FULL', NULL, TRUE),
    ('TRP-T-007', 'RT-GDR-BDR', 'V-007', 0, 8, 30, 290, 14, 12, 'OPEN', NULL, TRUE),
    ('TRP-M-001', 'RT-BDR-GDR', NULL, 1, 6, 0, 320, 0, 0, 'SCHEDULED', NULL, FALSE),
    ('TRP-M-002', 'RT-BDR-ADD', NULL, 1, 7, 30, 780, 0, 0, 'SCHEDULED', NULL, FALSE),
    ('TRP-M-003', 'RT-BDR-WRT', NULL, 1, 9, 0, 95, 0, 0, 'SCHEDULED', NULL, FALSE),
    ('TRP-M-004', 'RT-BDR-DSS', NULL, 1, 11, 30, 560, 0, 0, 'SCHEDULED', NULL, FALSE),
    ('TRP-M-005', 'RT-BDR-MKL', NULL, 1, 14, 0, 740, 0, 0, 'SCHEDULED', NULL, FALSE),
    ('TRP-M-006', 'RT-BDR-DBK', NULL, 1, 16, 0, 660, 0, 0, 'SCHEDULED', NULL, FALSE),
    ('TRP-M-007', 'RT-GDR-BDR', NULL, 1, 8, 30, 290, 0, 0, 'SCHEDULED', NULL, FALSE)
)
INSERT INTO trip_schedules (
  public_code, route_id, vehicle_id, departure_at, fare_etb,
  total_seats, remaining_seats, status, delay_minutes, auto_assigned
)
SELECT s.public_code, r.route_id, v.vehicle_id,
       (d.service_date + 1 + s.day_offset
         + make_interval(hours => s.departure_hour, mins => s.departure_minute))
         AT TIME ZONE 'Africa/Addis_Ababa',
       s.fare, s.total_seats, s.remaining_seats, s.status::trip_status,
       s.delay_minutes, s.auto_assigned
FROM trip_seed s
JOIN routes r ON r.public_code = s.route_code
LEFT JOIN vehicles v ON v.public_code = s.vehicle_code
CROSS JOIN service_day d
ON CONFLICT (public_code) DO NOTHING;

COMMIT;
