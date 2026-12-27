-- Menaheriya assignment database
-- Import this file first, then seed.sql.
-- Warning: drops and recreates the tables below.

CREATE DATABASE IF NOT EXISTS menaheriya_assignment
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE menaheriya_assignment;

SET NAMES utf8mb4;
-- Ethiopian time
SET time_zone = '+03:00';

DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS trips;
DROP TABLE IF EXISTS routes;
DROP TABLE IF EXISTS users;

-- users
CREATE TABLE users (
    user_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
    full_name     VARCHAR(100) NOT NULL,
    phone         VARCHAR(20)  NOT NULL,
    email         VARCHAR(190) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role          ENUM('admin') NOT NULL DEFAULT 'admin',
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_users_email (email),
    KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- routes
CREATE TABLE routes (
    route_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
    destination_name VARCHAR(100) NOT NULL,
    distance_km      SMALLINT UNSIGNED NOT NULL,
    bus_fare         DECIMAL(10, 2) NOT NULL,
    minibus_fare     DECIMAL(10, 2) NOT NULL,
    is_active        TINYINT UNSIGNED NOT NULL DEFAULT 1,
    created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (route_id),
    UNIQUE KEY uq_routes_destination (destination_name),
    KEY idx_routes_active (is_active),
    CONSTRAINT chk_routes_distance CHECK (distance_km > 0),
    CONSTRAINT chk_routes_bus_fare CHECK (bus_fare > 0),
    CONSTRAINT chk_routes_minibus_fare CHECK (minibus_fare > 0),
    CONSTRAINT chk_routes_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- trips
CREATE TABLE trips (
    trip_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
    route_id        INT UNSIGNED NOT NULL,
    departure_date  DATE NOT NULL,
    departure_time  TIME NOT NULL,
    vehicle_plate   VARCHAR(20) NOT NULL,
    vehicle_type    ENUM('BUS', 'MINIBUS') NOT NULL,
    total_seats     SMALLINT UNSIGNED NOT NULL,
    available_seats SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    fare_etb        DECIMAL(10, 2) NOT NULL,
    status          ENUM('ACTIVE', 'FULL', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (trip_id),
    KEY idx_trips_route_departure (route_id, departure_date, departure_time),
    KEY idx_trips_departure (departure_date, departure_time),
    KEY idx_trips_status (status),
    CONSTRAINT fk_trips_route
        FOREIGN KEY (route_id) REFERENCES routes (route_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_trips_total_seats CHECK (total_seats > 0),
    CONSTRAINT chk_trips_available_seats CHECK (available_seats <= total_seats),
    CONSTRAINT chk_trips_fare CHECK (fare_etb > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- bookings
CREATE TABLE bookings (
    booking_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
    booking_ref    VARCHAR(30) NOT NULL,
    trip_id        INT UNSIGNED NOT NULL,
    passenger_name VARCHAR(120) NOT NULL,
    phone          VARCHAR(20) NOT NULL,
    seats          SMALLINT UNSIGNED NOT NULL,
    total_amount   DECIMAL(10, 2) NOT NULL,
    status         ENUM('PENDING_PAYMENT', 'CONFIRMED', 'PAYMENT_FAILED') NOT NULL DEFAULT 'PENDING_PAYMENT',
    expires_at     DATETIME DEFAULT NULL,
    created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (booking_id),
    UNIQUE KEY uq_bookings_ref (booking_ref),
    KEY idx_bookings_trip (trip_id),
    KEY idx_bookings_status_expires (status, expires_at),
    KEY idx_bookings_created (created_at),
    CONSTRAINT fk_bookings_trip
        FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_bookings_seats CHECK (seats > 0),
    CONSTRAINT chk_bookings_total CHECK (total_amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- payments
CREATE TABLE payments (
    payment_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
    booking_id         INT UNSIGNED NOT NULL,
    provider           VARCHAR(20) NOT NULL DEFAULT 'CHECK_ET',
    tx_ref             VARCHAR(40) NOT NULL,
    provider_reference VARCHAR(80) DEFAULT NULL,
    bank               ENUM('telebirr', 'cbe') DEFAULT NULL,
    amount             DECIMAL(10, 2) NOT NULL,
    gateway_amount     DECIMAL(10, 2) DEFAULT NULL,
    currency           CHAR(3) NOT NULL DEFAULT 'ETB',
    status             ENUM('PENDING', 'SUCCESS', 'FAILED') NOT NULL DEFAULT 'PENDING',
    payer_name         VARCHAR(120) DEFAULT NULL,
    receiver_name      VARCHAR(120) DEFAULT NULL,
    gateway_status     VARCHAR(40) DEFAULT NULL,
    verified_at        DATETIME DEFAULT NULL,
    created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (payment_id),
    UNIQUE KEY uq_payments_tx_ref (tx_ref),
    UNIQUE KEY uq_payments_provider_reference (provider_reference),
    KEY idx_payments_booking (booking_id),
    KEY idx_payments_status (status),
    CONSTRAINT fk_payments_booking
        FOREIGN KEY (booking_id) REFERENCES bookings (booking_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_payments_amount CHECK (amount > 0),
    CONSTRAINT chk_payments_gateway_amount CHECK (gateway_amount IS NULL OR gateway_amount >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
