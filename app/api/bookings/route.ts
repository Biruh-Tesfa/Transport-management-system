import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createPayoOrder, PayoOrderError } from "@/lib/server/payo";
import { getPostgresPool } from "@/lib/server/db";

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

type TripRow = {
  trip_id: string;
  route_name: string;
  fare_etb: string;
  remaining_seats: number;
  total_seats: number;
  status: string;
  vehicle_id: string | null;
  seat_capacity: number | null;
};

function getBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_BASE_URL is not configured.");
  }
  return "http://localhost:3000";
}

const PAYMENT_CHECKOUT_TTL_MS = 10 * 60 * 1000;

async function expireStalePendingBookings(client: import("pg").PoolClient) {
  // Release seats for PENDING_PAYMENT bookings whose Payo lock or checkout has expired.
  const staleBefore = new Date(Date.now() - PAYMENT_CHECKOUT_TTL_MS);
  const stale = await client.query<{ booking_id: string; trip_id: string; ticket_quantity: number }>(
    `WITH latest_payment AS (
       SELECT DISTINCT ON (booking_id) booking_id, status, created_at
       FROM payment_transactions
       ORDER BY booking_id, created_at DESC
     )
     UPDATE bookings b
     SET status = 'EXPIRED', updated_at = NOW()
     FROM latest_payment lp
     WHERE b.booking_id = lp.booking_id
       AND b.status = 'PENDING_PAYMENT'
       AND (
         (b.lock_expires_at IS NOT NULL AND b.lock_expires_at < NOW())
         OR (lp.status = 'INITIATED' AND lp.created_at < $1)
       )
     RETURNING b.booking_id, b.trip_id, b.ticket_quantity`,
    [staleBefore]
  );
  for (const row of stale.rows) {
    await client.query(
      `UPDATE trip_schedules
       SET remaining_seats = remaining_seats + $1, updated_at = NOW()
       WHERE trip_id = $2`,
      [row.ticket_quantity, row.trip_id]
    );
    await client.query(
      `UPDATE payment_transactions
       SET status = 'FAILED'
       WHERE booking_id = $1 AND status = 'INITIATED'`,
      [row.booking_id]
    );
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as Record<string, unknown>).tripId !== "string" ||
    typeof (body as Record<string, unknown>).phone !== "string"
  ) {
    return NextResponse.json({ error: "Trip and phone are required." }, { status: 400 });
  }

  const { tripId, phone, passengerNames, requestKey } = body as Record<string, unknown>;

  if (!isStringArray(passengerNames) || passengerNames.length < 1 || passengerNames.length > 4) {
    return NextResponse.json({ error: "Provide 1-4 passenger names." }, { status: 400 });
  }
  if (passengerNames.some((name) => !name.trim())) {
    return NextResponse.json({ error: "Every passenger's full name is required." }, { status: 400 });
  }
  if (typeof phone !== "string" || !phone.trim()) {
    return NextResponse.json({ error: "Phone number is required." }, { status: 400 });
  }

  const quantity = passengerNames.length;
  const db = getPostgresPool();

  // ── 1. Lock the trip row and check availability atomically ─────────────────
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Release expired pending locks so seats are accurate.
    await expireStalePendingBookings(client);

    const requestedKey =
      typeof requestKey === "string" && requestKey.trim() ? requestKey.trim() : null;
    let idempotencyKey = requestedKey ?? crypto.randomUUID();

    // Idempotency: if this client already started a booking, return its payment link.
    if (requestedKey) {
      const existing = await client.query<{
        booking_id: string;
        trip_id: string;
        payo_order_id: string | null;
        status: string;
        total_etb: string;
        ticket_quantity: number;
        lock_expires_at: Date | null;
      }>(
        `SELECT b.booking_id, b.trip_id, b.payo_order_id, b.status, b.total_etb, b.ticket_quantity, b.lock_expires_at
         FROM bookings b
         WHERE b.request_key = $1
         FOR UPDATE`,
        [requestedKey]
      );
      if ((existing.rowCount ?? 0) > 0) {
        const row = existing.rows[0];
        if (row.status === "PENDING_PAYMENT") {
          const payment = row.payo_order_id
            ? await client.query<{
                checkout_url: string | null;
                created_at: Date;
                status: string;
              }>(
                `SELECT checkout_url, created_at, status
                 FROM payment_transactions
                 WHERE booking_id = $1
                 ORDER BY created_at DESC
                 LIMIT 1`,
                [row.booking_id]
              )
            : { rows: [] as Array<{ checkout_url: string | null; created_at: Date; status: string }> };
          const paymentRow = payment.rows[0];
          const checkoutStale =
            !paymentRow ||
            paymentRow.status !== "INITIATED" ||
            new Date(paymentRow.created_at).getTime() < Date.now() - PAYMENT_CHECKOUT_TTL_MS;
          const lockStale =
            row.lock_expires_at === null || row.lock_expires_at.getTime() < Date.now();

          if (row.payo_order_id && paymentRow?.checkout_url && !checkoutStale && !lockStale) {
            await client.query("COMMIT");
            return NextResponse.json({
              bookingId: row.booking_id,
              orderId: row.payo_order_id,
              paymentUrl: paymentRow.checkout_url,
              status: row.status,
              lockExpiresAt: row.lock_expires_at?.toISOString() ?? null,
              totalEtb: Number(row.total_etb),
              quantity: row.ticket_quantity,
              requestKey: requestedKey,
              checkoutCreatedAt: new Date(paymentRow.created_at).toISOString(),
              reused: true,
            });
          }

          // The old checkout expired or is gone. Mark it expired, release its seats,
          // and create a fresh order so the passenger can continue with the same details.
          await client.query(
            `UPDATE bookings
             SET status = 'EXPIRED', updated_at = NOW()
             WHERE booking_id = $1 AND status = 'PENDING_PAYMENT'`,
            [row.booking_id]
          );
          await client.query(
            `UPDATE trip_schedules
             SET remaining_seats = remaining_seats + $1, updated_at = NOW()
             WHERE trip_id = $2`,
            [row.ticket_quantity, row.trip_id]
          );
          await client.query(
            `UPDATE payment_transactions
             SET status = 'FAILED'
             WHERE booking_id = $1 AND status = 'INITIATED'`,
            [row.booking_id]
          );
          idempotencyKey = crypto.randomUUID();
        } else if (row.status === "EXPIRED" || row.status === "CANCELLED") {
          idempotencyKey = crypto.randomUUID();
        } else {
          await client.query("ROLLBACK");
          return NextResponse.json(
            { error: "This booking request was already submitted.", bookingId: row.booking_id, status: row.status },
            { status: 409 }
          );
        }
      }
    }

    const tripResult = await client.query<TripRow>(
      `SELECT
         t.trip_id,
         r.name AS route_name,
         t.fare_etb,
         t.remaining_seats,
         t.total_seats,
         t.status,
         t.vehicle_id,
         v.seat_capacity
       FROM trip_schedules t
       JOIN routes r ON r.route_id = t.route_id
       LEFT JOIN vehicles v ON v.vehicle_id = t.vehicle_id
       WHERE t.trip_id = $1
       FOR UPDATE OF t`,
      [tripId]
    );

    if (tripResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }

    const trip = tripResult.rows[0];

    if (trip.status === "CANCELLED" || trip.status === "DEPARTED") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This trip is no longer available." }, { status: 409 });
    }
    if (!trip.vehicle_id) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "No vehicle has been assigned to this trip yet." }, { status: 409 });
    }
    if (trip.remaining_seats < quantity) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: `Only ${trip.remaining_seats} seat(s) remaining on this trip.` },
        { status: 409 }
      );
    }

    const fareEtb = Number(trip.fare_etb);
    const totalEtb = fareEtb * quantity;
    const bookingId = crypto.randomUUID();
    const lockExpiresAt = new Date(Date.now() + 30 * 60_000);
    const description = `${quantity}x ${trip.route_name}`;

    // ── 2. Create the Payo order ──────────────────────────────────────────────
    const callbackUrl = `${getBaseUrl()}/api/payo/webhook`;

    let payoResult: { orderId: string; paymentUrl: string };
    try {
      payoResult = await createPayoOrder({
        amount: totalEtb,
        description,
        callbackUrl,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof PayoOrderError) {
        console.error("Payo order creation failed:", error.message, error.statusCode);
        return NextResponse.json(
          { error: "Payment service is unavailable. Please try again." },
          { status: 502 }
        );
      }
      throw error;
    }

    // ── 3. Write the booking row ──────────────────────────────────────────────
    await client.query(
      `INSERT INTO bookings (
         booking_id, request_key, trip_id, buyer_name, buyer_phone,
         ticket_quantity, unit_fare_etb, total_etb,
         booking_channel, payment_method,
         payo_order_id, lock_expires_at, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ONLINE','PAYO_CBE',$9,$10,'PENDING_PAYMENT')`,
      [
        bookingId,
        idempotencyKey,
        tripId,
        passengerNames[0].trim(),   // primary passenger is the buyer name
        phone.trim(),
        quantity,
        fareEtb,
        totalEtb,
        payoResult.orderId,
        lockExpiresAt,
      ]
    );

    // ── 4. Write one row per passenger ────────────────────────────────────────
    for (const name of passengerNames) {
      await client.query(
        `INSERT INTO booking_passengers (booking_id, full_name) VALUES ($1, $2)`,
        [bookingId, name.trim()]
      );
    }

    // ── 5. Reserve the seats (soft-lock — will be confirmed on webhook) ───────
    await client.query(
      `UPDATE trip_schedules
       SET remaining_seats = remaining_seats - $1,
           updated_at = NOW()
       WHERE trip_id = $2`,
      [quantity, tripId]
    );

    // ── 6. Write a INITIATED payment_transactions row ─────────────────────────
    const paymentCreated = await client.query<{ created_at: Date }>(
      `INSERT INTO payment_transactions (booking_id, gateway, payo_order_id, checkout_url, amount_etb, status)
       VALUES ($1, 'PAYO_CBE', $2, $3, $4, 'INITIATED')
       RETURNING created_at`,
      [bookingId, payoResult.orderId, payoResult.paymentUrl, totalEtb]
    );

    await client.query("COMMIT");

    return NextResponse.json(
      {
        bookingId,
        orderId: payoResult.orderId,
        paymentUrl: payoResult.paymentUrl,
        status: "PENDING_PAYMENT",
        lockExpiresAt: lockExpiresAt.toISOString(),
        totalEtb,
        quantity,
        requestKey: idempotencyKey,
        checkoutCreatedAt:
          paymentCreated.rows[0]?.created_at?.toISOString() ?? new Date().toISOString(),
      },
      { status: 201 }
    );
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Booking creation failed:", error);
    return NextResponse.json(
      { error: "Could not create booking. Please try again." },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
