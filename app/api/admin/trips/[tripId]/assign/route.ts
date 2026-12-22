import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/admin/trips/:tripId/assign
 * Body: { vehicleId, fareEtb, actorLabel, terminalId }
 *
 * Assigns a waiting vehicle to an unassigned trip, sets status OPEN,
 * marks the vehicle ASSIGNED in vehicle_queue.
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
  if (!b.vehicleId || !b.fareEtb || !b.actorLabel || !b.terminalId) {
    return NextResponse.json({ error: "vehicleId, fareEtb, actorLabel and terminalId are required." }, { status: 400 });
  }

  const fareEtb = Number(b.fareEtb);
  if (!Number.isFinite(fareEtb) || fareEtb <= 0) {
    return NextResponse.json({ error: "Invalid fareEtb." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!resolvedTerminalId) return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Lock the trip row.
    const tripResult = await client.query<{
      trip_id: string; route_id: string; vehicle_id: string | null; status: string;
    }>(
      `SELECT trip_id, route_id, vehicle_id, status FROM trip_schedules WHERE trip_id = $1 FOR UPDATE`,
      [tripId]
    );
    if (tripResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }
    const trip = tripResult.rows[0];
    if (trip.vehicle_id) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip already has a vehicle assigned." }, { status: 409 });
    }

    // Confirm the vehicle is WAITING in this route's queue.
    const queueResult = await client.query<{ seat_capacity: number; corridor_id: string }>(
      `SELECT v.seat_capacity, v.corridor_id
       FROM vehicle_queue vq
       JOIN vehicles v ON v.vehicle_id = vq.vehicle_id
       JOIN routes r   ON r.corridor_id = v.corridor_id AND r.route_id = $1
       WHERE vq.vehicle_id = $2
         AND vq.route_id   = $1
         AND vq.status     = 'WAITING'
       FOR UPDATE OF vq`,
      [trip.route_id, b.vehicleId]
    );
    if (queueResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Vehicle is not waiting in this route's queue." }, { status: 409 });
    }

    const seatCapacity = queueResult.rows[0].seat_capacity;

    // Assign vehicle to trip.
    await client.query(
      `UPDATE trip_schedules
       SET vehicle_id      = $1,
           fare_etb        = $2,
           total_seats     = $3,
           remaining_seats = $3,
           status          = 'OPEN',
           updated_at      = NOW()
       WHERE trip_id = $4`,
      [b.vehicleId, fareEtb, seatCapacity, tripId]
    );

    // Mark vehicle ASSIGNED in queue.
    await client.query(
      `UPDATE vehicle_queue SET status = 'ASSIGNED', updated_at = NOW()
       WHERE vehicle_id = $1 AND route_id = $2`,
      [b.vehicleId, trip.route_id]
    );

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "ASSIGN_VEHICLE",
      entity: "trip_schedules",
      entityId: tripId,
      routeId: trip.route_id,
      after: { vehicleId: b.vehicleId, fareEtb, seatCapacity },
    });

    await client.query("COMMIT");
    return NextResponse.json({ tripId, vehicleId: b.vehicleId, seatCapacity, status: "OPEN" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Assign vehicle failed:", error);
    return NextResponse.json({ error: "Could not assign vehicle." }, { status: 500 });
  } finally {
    client.release();
  }
}
