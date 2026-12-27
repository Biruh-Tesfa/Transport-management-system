# Menaheriya - Bahirdar Terminal

Bus seat booking assignment built with PHP 8, MySQL (PDO), HTML, CSS and plain JavaScript. Everything for the assignment is inside `assignment/`. The existing Next.js project in the parent folder is not used.

## What it does

Passenger side (no passenger account or sign-in needed):
- Search available trips from Bahirdar by destination and date.
- Book 1 to 6 seats as a guest. Seats are held for 15 minutes while payment is pending.
- Pay with Telebirr or CBE by sending the fare to the configured receiving account and entering the transaction reference.
- The reference is checked on the server with Check.et before the booking is confirmed.
- Unpaid bookings expire and their seats go back to the trip.
- View bookings created in the current browser, or open a booking on another device with its reference and phone number.

Admin side (one seeded admin account):
- Dashboard with route, trip and booking totals.
- Add, edit and delete routes.
- Add, edit and delete trips. Available seats are recalculated from confirmed and pending bookings.
- View all bookings and filter by trip, booking status, payment status or passenger/reference.

Not included: passenger registration/login, reports/CSV, activity logs, passenger profile page, booking cancellation, remember-me, drivers, multiple admins and other terminals.

## Run it

On Windows, double-click `start-assignment.bat` in the folder above `assignment/`.

The script downloads portable PHP and MariaDB to `%LOCALAPPDATA%\menaheriya-runtime`, starts the database, imports `schema.sql` and `seed.sql`, starts the PHP server and opens the site. Running it again just opens the app. Use `stop-assignment.bat` to stop the servers.

Default URL: `http://127.0.0.1:8000/`

For real payment verification, configure a Check.et API key and receiving accounts. The system integrates with Check.et to verify bank transactions.

For XAMPP/WAMP, copy `assignment/` to `htdocs` or `www`, import `database/schema.sql` then `database/seed.sql` in phpMyAdmin, and open `http://localhost/assignment/`.

## Accounts and sample bookings

Admin:
- Email: `admin@menaheriya.et`
- Password: `Admin@123`

There are no passenger accounts. Two sample confirmed bookings are seeded:
- `BDR-7VB5QOF` - Bahirdar to Gondar, 2 seats, 640 ETB, phone `0911223344`
- `BDR-3KXR9NJ` - Bahirdar to Addis Ababa, 1 seat, 780 ETB, phone `0911556789`

Open `My bookings`, enter a sample reference and phone number to view or pay it.

## Requirements

- PHP 8.0 or newer with `pdo_mysql` and `curl`
- MySQL 8 or MariaDB 10.4 or newer

## Real Check.et payments

Real verification needs a Check.et business account and API key. Set these server environment variables:

- `CHECK_ET_API_KEY` - API key from Check.et (starts with `chk_`)
- `CHECK_ET_TELEBIRR_ACCOUNT` - receiving Telebirr number
- `CHECK_ET_CBE_ACCOUNT` - receiving CBE account number
- `CHECK_ET_API_BASE` (default `https://api.check.et/api/v1`)
- `CHECK_ET_TIMEOUT_MS` (default `10000`)

Replace the account values with real receiving accounts. Keep the Check.et API key on the server only. In real mode the pay page shows the configured accounts; if an account or API key is missing, it shows a configuration warning and does not verify.

The app sends `bank`, `transaction_number`, `expected_amount`, `max_age_minutes`, `require_receiver_match` and the CBE `account_number` to Check.et. It also sends a stable `Idempotency-Key` for each booking/payment/reference combination so a retry after a timeout can recover the original result without confirming a reused receipt twice.

## Other settings

- `DB_HOST` (default `127.0.0.1`)
- `DB_PORT` (default `3306`)
- `DB_NAME` (default `menaheriya_assignment`)
- `DB_USER` (default `root`)
- `DB_PASS` (default empty)
- `APP_BASE_URL` (auto-detected if empty)
- `APP_TIMEZONE` (default `Africa/Addis_Ababa`)
- `PAYMENT_TIME_WINDOW_MINUTES` (default `30`)
- `PAYMENT_CLOCK_SKEW_SECONDS` (default `300`)
- `BOOKING_HOLD_MINUTES` (default `15`)

## Payment flow

1. `book.php` locks the trip row, checks seats, reduces `available_seats` and creates a `PENDING_PAYMENT` booking with `expires_at` 15 minutes ahead. No passenger login is required.
2. `pay.php` shows the receiving Telebirr/CBE accounts, total and hold countdown.
3. The passenger submits the bank transaction reference.
4. PHP calls `POST {CHECK_ET_API_BASE}/verify` with the server-side API key and the payment details.
5. The app checks that Check.et verified the payment, the bank/currency match, the receiver account, the status, amount, time, booking hold and duplicate reference. A reused receipt is refused.
6. On success the payment becomes `SUCCESS` and the booking becomes `CONFIRMED`. A reference can only be used once.
7. Expired holds are released when pages load. No cron job is needed.

All times use Ethiopian time (`Africa/Addis_Ababa`, MySQL `+03:00`).

## Database

- `users`: admin accounts only
- `routes`: destination, distance, bus fare, minibus fare, active flag
- `trips`: route, date, time, vehicle, total seats, available seats, fare, status (`ACTIVE`, `FULL`, `CANCELLED`)
- `bookings`: booking reference, trip, passenger details, seats, total, status (`PENDING_PAYMENT`, `CONFIRMED`, `PAYMENT_FAILED`), hold expiry
- `payments`: booking, transaction references, bank, amounts, status and verification details

## Files

- `index.php`, `trips.php`, `book.php`, `pay.php`, `my-bookings.php` - passenger pages
- `admin/` - admin login, dashboard, routes, trips and bookings
- `config/` - settings, database connection and admin session functions
- `includes/` - shared functions, layout, Check.et client and payment verification
- `assets/` - stylesheet and JavaScript
- `database/` - schema and seed SQL
