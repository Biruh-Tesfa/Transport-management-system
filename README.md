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

The current API is an integration prototype with in-memory behavior. Production seat locking and state transitions require PostgreSQL 16 transactions, Payo credentials and SMS gateway credentials.

## Database

PostgreSQL DDL is available in `database/schema.sql`. It includes terminal-scoped users and audit records plus support threads/messages. The app does not connect to PostgreSQL yet; production credentials, server-side authorization, migrations, and transactional repositories still need to be configured and implemented.
