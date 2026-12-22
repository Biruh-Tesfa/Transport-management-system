import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/admin/walkin
 * Issues a cash walk-in ticket directly — no Payo, no lock window.
 * Body: { tripId, buyerName, buyerPhone, passengerNames, quantity,
 *         actorLabel, terminalId }
 */
export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  if (!b.tripId || !b.buyerName || !b.buyerPhone || !b.actorLabel || !b.terminalId) {
    return NextResponse.json({ error: "tripId, buyerName, buyerPhone, actorLabel and terminalId are required." }, { status: 400 });
  }

  const quantity = Number(b.quantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 4) {
    return NextResponse.json({ error: "quantity must be between 1 and 4." }, { status: 400 });
  }

  const passengerNames: string[] = Array.isArray(b.passengerNames)
    ? (b.passengerNames as unknown[]).map(String)
    : [String(b.buyerName)];

  if (passengerNames.length !== quantity) {
    return NextResponse.json({ error: "passengerNames length must match quantity." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!resolvedTerminalId) return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Lock trip and check availability.
    const tripResult = await client.query<{
      trip_id: string; route_id: string; fare_etb: string; remaining_seats: number; status: string; vehicle_id: string | null;
    }>(
      `SELECT trip_id, route_id, fare_etb, remaining_seats, status, vehicle_id
       FROM trip_schedules WHERE trip_id = $1 FOR UPDATE`,
      [b.tripId]
    );
    if (tripResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }
    const trip = tripResult.rows[0];
    if (trip.status === "CANCELLED" || trip.status === "DEPARTED") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip is not available." }, { status: 409 });
    }
    if (!trip.vehicle_id) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "No vehicle assigned to this trip." }, { status: 409 });
    }
    if (trip.remaining_seats < quantity) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: `Only ${trip.remaining_seats} seat(s) remaining.` }, { status: 409 });
    }

    const fareEtb = Number(trip.fare_etb);
    const totalEtb = fareEtb * quantity;
    const bookingId = crypto.randomUUID();
    const certificateCode = crypto.randomInt(100_000, 999_999).toString();

    // Insert booking — PAID immediately (cash, no Payo).
    await client.query(
      `INSERT INTO bookings
         (booking_id, trip_id, buyer_name, buyer_phone,
          ticket_quantity, unit_fare_etb, total_etb,
          booking_channel, payment_method,
          certificate_code, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'STATION_ADMIN','CASH',$8,'PAID')`,
      [bookingId, b.tripId, String(b.buyerName).trim(), String(b.buyerPhone).trim(),
       quantity, fareEtb, totalEtb, certificateCode]
    );

    // Insert passengers.
    for (const name of passengerNames) {
      await client.query(
        `INSERT INTO booking_passengers (booking_id, full_name) VALUES ($1, $2)`,
        [bookingId, name.trim()]
      );
    }

    // Insert a CONFIRMED payment record (cash — no gateway transaction).
    await client.query(
      `INSERT INTO payment_transactions (booking_id, gateway, amount_etb, status)
       VALUES ($1, 'CASH', $2, 'CONFIRMED')`,
      [bookingId, totalEtb]
    );

    // Decrement seats, mark FULL if needed.
    await client.query(
      `UPDATE trip_schedules
       SET remaining_seats = remaining_seats - $1,
           status = CASE WHEN remaining_seats - $1 = 0 THEN 'FULL' ELSE status END,
           updated_at = NOW()
       WHERE trip_id = $2`,
      [quantity, b.tripId]
    );

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "WALKIN_TICKET",
      entity: "bookings",
      entityId: bookingId,
      routeId: trip.route_id,
      after: { quantity, totalEtb, buyerName: b.buyerName, certificateCode },
    });

    await client.query("COMMIT");
    return NextResponse.json({ bookingId, certificateCode, totalEtb, quantity }, { status: 201 });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Walk-in ticket failed:", error);
    return NextResponse.json({ error: "Could not issue walk-in ticket." }, { status: 500 });
  } finally {
    client.release();
  }
}
