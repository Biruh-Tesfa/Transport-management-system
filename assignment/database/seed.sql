-- Sample data for menaheriya_assignment
-- Import schema.sql first, then run this file.
-- Trip dates are relative to today.

USE menaheriya_assignment;

SET NAMES utf8mb4;
SET time_zone = '+03:00';

START TRANSACTION;

-- Admin account: admin@menaheriya.et / Admin@123
-- Change the password hash before using this outside the assignment.
INSERT INTO users (user_id, full_name, phone, email, password_hash, role)
VALUES (
    1,
    'Bahirdar Terminal Admin',
    '0912345678',
    'admin@menaheriya.et',
    '$2y$10$1314LVLeCR2jwoxYiaZ4MO2wi7HyxgwvQLZRdParo.TB43jYSFX.m',
    'admin'
);

-- Bahirdar routes
INSERT INTO routes (route_id, destination_name, distance_km, bus_fare, minibus_fare, is_active)
VALUES
    (1, 'Gondar',       185, 320.00, 290.00, 1),
    (2, 'Wereta',        56,  95.00,  85.00, 1),
    (3, 'Addis Ababa',  578, 780.00, 710.00, 1),
    (4, 'Dessie',       401, 560.00, 510.00, 1),
    (5, 'Mekelle',      528, 740.00, 670.00, 1),
    (6, 'Debre Birhan', 480, 660.00, 600.00, 1),
    (7, 'Markos',       253, 390.00, 355.00, 1);

-- Sample trips (buses: 45 seats, minibuses: 14 seats)
INSERT INTO trips
    (route_id, departure_date, departure_time, vehicle_plate, vehicle_type,
     total_seats, available_seats, fare_etb, status)
VALUES
    -- Today
    (1, CURDATE(), '15:00:00', 'AA-3-91462', 'BUS',     45, 45, 320.00, 'ACTIVE'),
    (2, CURDATE(), '16:30:00', 'AA-2-34115', 'MINIBUS', 14, 14,  85.00, 'ACTIVE'),
    (3, CURDATE(), '19:00:00', 'AA-3-88210', 'BUS',     45, 45, 780.00, 'ACTIVE'),
    (7, CURDATE(), '20:00:00', 'AA-2-77304', 'MINIBUS', 14, 14, 355.00, 'ACTIVE'),

    -- Tomorrow
    (1, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '06:30:00', 'AA-3-91462', 'BUS',     45, 45, 320.00, 'ACTIVE'),
    (1, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '09:00:00', 'AA-2-67830', 'MINIBUS', 14, 14, 290.00, 'ACTIVE'),
    (2, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '08:00:00', 'AA-2-34115', 'MINIBUS', 14, 14,  85.00, 'ACTIVE'),
    (3, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '07:00:00', 'AA-3-88210', 'BUS',     45, 45, 780.00, 'ACTIVE'),
    (4, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '08:30:00', 'AA-3-70244', 'BUS',     45, 45, 560.00, 'ACTIVE'),
    (5, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '06:00:00', 'AA-3-55019', 'BUS',     45, 45, 740.00, 'ACTIVE'),
    (6, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '07:30:00', 'AA-3-12005', 'BUS',     45, 45, 660.00, 'ACTIVE'),
    (7, DATE_ADD(CURDATE(), INTERVAL 1 DAY), '09:30:00', 'AA-2-77304', 'MINIBUS', 14, 14, 355.00, 'ACTIVE'),

    -- In two days
    (1, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '06:30:00', 'AA-3-91462', 'BUS',     45, 45, 320.00, 'ACTIVE'),
    (1, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '09:00:00', 'AA-2-41223', 'MINIBUS', 14, 14, 290.00, 'ACTIVE'),
    (2, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '08:00:00', 'AA-2-34115', 'MINIBUS', 14, 14,  85.00, 'ACTIVE'),
    (3, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '07:00:00', 'AA-3-88210', 'BUS',     45, 45, 780.00, 'ACTIVE'),
    (4, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '08:30:00', 'AA-3-70244', 'BUS',     45, 45, 560.00, 'ACTIVE'),
    (5, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '06:00:00', 'AA-3-55019', 'BUS',     45, 45, 740.00, 'ACTIVE'),
    (6, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '07:30:00', 'AA-3-12005', 'BUS',     45, 45, 660.00, 'ACTIVE'),
    (7, DATE_ADD(CURDATE(), INTERVAL 2 DAY), '09:30:00', 'AA-2-77304', 'MINIBUS', 14, 14, 355.00, 'ACTIVE'),

    -- In three days
    (1, DATE_ADD(CURDATE(), INTERVAL 3 DAY), '06:30:00', 'AA-3-91462', 'BUS',     45, 45, 320.00, 'ACTIVE'),
    (2, DATE_ADD(CURDATE(), INTERVAL 3 DAY), '08:00:00', 'AA-2-34115', 'MINIBUS', 14, 14,  85.00, 'ACTIVE'),
    (3, DATE_ADD(CURDATE(), INTERVAL 3 DAY), '07:00:00', 'AA-3-88210', 'BUS',     45, 45, 780.00, 'ACTIVE'),
    (5, DATE_ADD(CURDATE(), INTERVAL 3 DAY), '06:00:00', 'AA-3-55019', 'BUS',     45, 45, 740.00, 'ACTIVE');

-- Sample confirmed bookings
INSERT INTO bookings
    (booking_ref, trip_id, passenger_name, phone, seats, total_amount, status, expires_at, created_at, updated_at)
SELECT 'BDR-7VB5QOF', t.trip_id, 'Abebe Kebede', '0911223344', 2, t.fare_etb * 2, 'CONFIRMED', NULL, NOW(), NOW()
FROM trips t
WHERE t.route_id = 1
  AND t.departure_date = DATE_ADD(CURDATE(), INTERVAL 1 DAY)
  AND t.departure_time = '06:30:00'
LIMIT 1;

INSERT INTO bookings
    (booking_ref, trip_id, passenger_name, phone, seats, total_amount, status, expires_at, created_at, updated_at)
SELECT 'BDR-3KXR9NJ', t.trip_id, 'Almaz Tadesse', '0911556789', 1, t.fare_etb, 'CONFIRMED', NULL, NOW(), NOW()
FROM trips t
WHERE t.route_id = 3
  AND t.departure_date = DATE_ADD(CURDATE(), INTERVAL 1 DAY)
  AND t.departure_time = '07:00:00'
LIMIT 1;

UPDATE trips t
JOIN bookings b ON b.trip_id = t.trip_id
SET t.available_seats = t.total_seats - b.seats,
    t.status = CASE WHEN t.total_seats - b.seats = 0 THEN 'FULL' ELSE 'ACTIVE' END
WHERE b.booking_ref IN ('BDR-7VB5QOF', 'BDR-3KXR9NJ');

INSERT INTO payments
    (booking_id, provider, tx_ref, provider_reference, bank, amount, gateway_amount, currency,
     status, payer_name, receiver_name, gateway_status, verified_at, created_at, updated_at)
SELECT b.booking_id, 'CHECK_ET', 'TXN-9FK2PQ', 'DLL7VB5QOF', 'telebirr', b.total_amount, b.total_amount,
       'ETB', 'SUCCESS', b.passenger_name, 'Bahirdar Terminal', 'verified', NOW(), NOW(), NOW()
FROM bookings b
WHERE b.booking_ref = 'BDR-7VB5QOF';

INSERT INTO payments
    (booking_id, provider, tx_ref, provider_reference, bank, amount, gateway_amount, currency,
     status, payer_name, receiver_name, gateway_status, verified_at, created_at, updated_at)
SELECT b.booking_id, 'CHECK_ET', 'TXN-8ML1XR', 'CBE3KXR9NJ', 'cbe', b.total_amount, b.total_amount,
       'ETB', 'SUCCESS', b.passenger_name, 'Bahirdar Terminal', 'verified', NOW(), NOW(), NOW()
FROM bookings b
WHERE b.booking_ref = 'BDR-3KXR9NJ';

COMMIT;
