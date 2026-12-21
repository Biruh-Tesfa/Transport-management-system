# Menaheriya Regional Transport System

This Next.js implementation follows RAD v2.1 and SDD v1.0.

## Operational routes

- `/` - passenger trip search, group booking, payment countdown and certificate
- `/admin` - vehicle queue, schedules, walk-in operations, swaps and audit
- `/auth_admin` - station-admin demo sign-in
- `/auth_super_admin` and `/super-admin` - terminal-scoped activity and support inbox
- `/boarding` - offline-oriented manifest and passenger check-in

## Demo admin access

The demo sign-in asks for username, password, origin terminal, and destination. Any non-empty username and password are accepted; the password is not stored. The selected route controls the admin dashboard and fleet shown. This is a client-side prototype only and is not secure authentication; use a real identity provider and server-side authorization before production.

Both Bahirdar and Gondar (Gonder) have route-specific admin access to Bahirdar, Gondar, Wereta, Addis Ababa, Dessie, Mekelle, Debre Birhan, and Markos, excluding each terminal as its own destination. The two Bahirdar-Gondar directions use one shared corridor fleet with independent queue order and route operations. Newly added route distances and default fares are demo seed values and should be confirmed before production use. The database schema's terminal-and-route-scoped `vehicle_queue` table is the intended foundation for shared production state.

The demo super-admin sign-in asks for a terminal, username, and password. It accepts any non-empty credentials and only scopes the client-side dashboard; it is not authorization. Admins can send terminal-scoped messages, passengers can submit complaints and follow replies with a demo conversation code, and super-admins can review those conversations and terminal audit entries. Sample conversations and audit entries are explicitly marked `DEMO`.

When a route needs another vehicle, the admin must contact the driver outside the app, record the vehicle only after the driver agrees, add that driver to the terminal queue, and then assign the queued vehicle to a departure. The app does not place calls or contact drivers.

Operational demo state is saved in browser `localStorage` and shared between tabs in the same browser profile. It survives refreshes on that browser only; it is not a database, is not synchronized to other devices, and must not be used for real passenger or credential data. The storage boundary is isolated in `lib/demo-storage.ts` so it can be replaced by server-side PostgreSQL repositories. Do not treat demo login or conversation codes as secure identity verification.

## API routes

- `GET /api/trips`
- `POST /api/bookings`
- `POST /api/payo/webhook`
- `POST /api/boarding/sync`

Passenger departures and bookings use PostgreSQL. Booking creation reserves seats transactionally, creates a Payo order, and redirects the passenger to the returned payment URL. Only a verified Payo webhook with the expected amount can mark a booking paid. The other demo administration and driver authentication flows are not yet production-ready.

## Time normalization (UTC vs EAT)

Ethiopian bank receipts and some gateways log timestamps in EAT (UTC+3) without an offset, while APIs and cloud servers commonly use UTC (Z). The Payo webhook normalizes every payment timestamp before freshness checks:

- Explicit zones (`Z`, `UTC`, `GMT`, `EAT`, `CAT`, `+hh:mm`, `+hhmm`) are honored as-is. A UTC value is never reinterpreted as EAT.
- Zone-less ISO timestamps and date-only values are treated as EAT (`+03:00`) by default. If a gateway returns UTC without an offset, set `TIMESTAMP_ASSUMED_OFFSET=Z`.
- Unix epoch numbers/strings (seconds, milliseconds, microseconds, nanoseconds) are accepted; the unit is inferred from magnitude.
- Telebirr quirk: the `txn-telebirr` extractor has emitted EAT wall-clock time with a `Z` suffix (e.g. `13:49:51Z` for `13:49:51 EAT` = `10:49:51Z`). The webhook detects a Telebirr timestamp more than skew in the future whose value minus three hours is fresh and reinterprets it as EAT. If you control the extractor, emit `10:49:51Z` or `13:49:51+03:00` instead.
- Parsed values are compared as Unix epoch milliseconds, never string dates, and written to `payment_transactions.paid_at` (TIMESTAMPTZ, normalized UTC) for audit. `webhook_verified_at` remains the processing time.
- Webhook signatures use the Pygate dashboard signing secret (`whsec_...`) from `PYGATE_SIGNING_SECRET`; `PAYO_API_KEY` is the legacy fallback. The HMAC covers the raw request body.
- Approved status aliases include `SUCCESS`, `COMPLETED`, and `PAID`; rejected aliases include `DECLINED`, `FAILED`, and `CANCELLED`.
- `PAYMENT_TIME_WINDOW_MINUTES` (default 30) is the maximum acceptable age. `PAYMENT_CLOCK_SKEW_SECONDS` (default 300) allows small clock drift in both directions. A payment more than the skew in the future is treated as a parser/timezone anomaly and sent to refund review, not confirmed.
- Confirmation still requires a valid signature, an existing booking/payment row, and an amount within tolerance. Timestamps are a freshness check, not the primary identity check.

Keep the host clock synchronized with NTP and set the server timezone to UTC. The webhook no longer interprets zone-less strings using the server timezone, but freshness still depends on the server clock being accurate.

For an existing database, run the additive migration once:

```bash
psql "$DATABASE_URL" -f database/migrations/001_add_payment_timestamp.sql
```

New installs get `paid_at` from `database/schema.sql` (or `database/payo_tables.sql`).

Run the time tests with `npm test` (Node 23.6+; the flag is included for Node 22.6+). The suite covers explicit UTC vs EAT, zone-less defaults, numeric epochs, invalid input, freshness boundaries, and status resolution.

## Database

The backend is designed for one PostgreSQL database, `menaheriya_transport`; separate databases are not needed. `database/schema.sql` creates the tables and indexes for terminals, corridors/routes, users and access, vehicles and per-route queues, trip schedules, daily settings/rollover records, bookings/passengers, payments/refunds, audit logs, support, and notifications.

Create an empty database in your PostgreSQL provider, connect to it, then run `database/schema.sql` once. The script creates the schema objects in `public`; it does not create the database or insert terminal, route, user, or fleet seed records. Do not run it against an existing populated database as a migration.

OTP is intentionally not part of passenger booking. `GET /api/trips` and `POST /api/bookings` read from PostgreSQL; booking creation uses the database fare, locks seats in a transaction, and creates a Payo order. `POST /api/payo/webhook` validates Payo's `x-pygate-signature` HMAC before recording approval/rejection. Approval is amount-checked and idempotent; late or mismatched approvals are not made boardable and are queued for refund review.

Route administration reads and writes trips, vehicles, queues, and audit records through PostgreSQL. The driver sign-in flow remains demo-only; do not expose real passenger information on the driver page until authentication and per-driver authorization are implemented. The `daily_rollovers` table records idempotent job execution; it does not itself run the job.

### Start the production database setup

1. Create a PostgreSQL project at [Neon](https://neon.tech/) and choose a region close to the app host.
2. In the Neon SQL Editor, run `database/schema.sql` against the new, empty database.
3. Load route/terminal reference rows with `database/route-catalog.sql`. This uses the route catalog configured in `lib/data.ts` and creates no vehicles or trips. Confirm fares and distances before production use. To also load demo fleet and schedule records for testing, use `database/seed.sql` instead.
4. Copy `.env.example` to `.env.local`. Paste Neon’s pooled connection string into `DATABASE_URL`. Keep `.env.local` private and never paste connection strings or credentials into chat or source control.
5. Put the Payo project API key in server-only `PAYO_API_KEY` in local `.env.local` and the deployment host’s secret settings. Do not use a `NEXT_PUBLIC_` prefix for it.
6. In the Payo dashboard, subscribe to `payment.approved` and `payment.rejected`. Set the project callback URL to `https://<your-vercel-domain>/api/payo/webhook`; do not keep a temporary tunnel URL for production.

Set the server-only `PAYO_API_URL` to the order endpoint confirmed by Payo for your project. Payo's [published integration guide](https://payment.et) currently lists `https://api.pygate.et/v1/orders`; verify that endpoint with Payo before using it. The request uses the `x-api-key` header and a JSON body containing `amount`, `description`, and `callbackUrl`. Payo returns the hosted checkout URL; the application records its order ID and maps later webhooks to the booking through that ID. Payo's guide specifies HMAC-SHA256 signatures using the project API key in `x-pygate-signature`. Never expose or commit the API key; rotate it if it has been exposed.
