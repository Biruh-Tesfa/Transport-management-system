import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/admin/trips/:tripId/cancel
 * Body: { reason, actorLabel, terminalId }
 *
 * Cancels the trip, releases the vehicle back to WAITING,
 * cancels all PENDING_PAYMENT bookings and restores their seats
 * (PAID bookings are flagged for refund — handled separately).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tripId: string }> }
) {
  const { tripId } = await params;

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  if (!b.reason || typeof b.reason !== "string" || !b.reason.trim()) {
    return NextResponse.json({ error: "A cancellation reason is required." }, { status: 400 });
  }
  if (!b.actorLabel || !b.terminalId) {
    return NextResponse.json({ error: "actorLabel and terminalId are required." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!resolvedTerminalId) return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Lock and fetch the trip.
    const tripResult = await client.query<{
      trip_id: string; route_id: string; vehicle_id: string | null; status: string;
    }>(
      `SELECT trip_id, route_id, vehicle_id, status
       FROM trip_schedules WHERE trip_id = $1 FOR UPDATE`,
      [tripId]
    );
    if (tripResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }
    const trip = tripResult.rows[0];
    if (trip.status === "CANCELLED" || trip.status === "DEPARTED") {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip is already cancelled or departed." }, { status: 409 });
    }

    // Cancel the trip.
    await client.query(
      `UPDATE trip_schedules
       SET status = 'CANCELLED', cancel_reason = $1, updated_at = NOW()
       WHERE trip_id = $2`,
      [b.reason, tripId]
    );

    // Return vehicle to WAITING in queue.
    if (trip.vehicle_id) {
      await client.query(
        `UPDATE vehicle_queue SET status = 'WAITING', updated_at = NOW()
         WHERE vehicle_id = $1 AND route_id = $2`,
        [trip.vehicle_id, trip.route_id]
      );
    }

    // Cancel pending bookings.
    await client.query(
      `UPDATE bookings SET status = 'CANCELLED', updated_at = NOW()
       WHERE trip_id = $1 AND status = 'PENDING_PAYMENT'`,
      [tripId]
    );

    // Queue refunds for paid bookings.
    await client.query(
      `INSERT INTO refunds (payment_id, booking_id, amount_etb, reason)
       SELECT pt.payment_id, b.booking_id, b.total_etb, 'TRIP_CANCELLED'
       FROM bookings b
       JOIN payment_transactions pt ON pt.booking_id = b.booking_id AND pt.status = 'CONFIRMED'
       WHERE b.trip_id = $1 AND b.status = 'PAID'`,
      [tripId]
    );

    // Mark those paid bookings as REFUNDED-pending.
    await client.query(
      `UPDATE bookings SET status = 'REFUNDED', updated_at = NOW()
       WHERE trip_id = $1 AND status = 'PAID'`,
      [tripId]
    );

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "CANCEL_TRIP",
      entity: "trip_schedules",
      entityId: tripId,
      routeId: trip.route_id,
      reason: b.reason as string,
    });

    await client.query("COMMIT");
    return NextResponse.json({ tripId, status: "CANCELLED" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Cancel trip failed:", error);
    return NextResponse.json({ error: "Could not cancel trip." }, { status: 500 });
  } finally {
    client.release();
  }
}
