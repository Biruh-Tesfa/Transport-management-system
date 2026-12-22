import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/admin/trips/:tripId/swap
 * Body: { newVehicleId, reason: "BREAKDOWN"|"OPERATIONAL_SWAP", actorLabel, terminalId }
 *
 * Swaps the vehicle on a trip. Capacity guard: new vehicle must fit
 * all currently paid + locked seats. Logs to trip_transfer_logs.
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
  if (!b.newVehicleId || !b.reason || !b.actorLabel || !b.terminalId) {
    return NextResponse.json({ error: "newVehicleId, reason, actorLabel and terminalId are required." }, { status: 400 });
  }
  if (b.reason !== "BREAKDOWN" && b.reason !== "OPERATIONAL_SWAP") {
    return NextResponse.json({ error: "reason must be BREAKDOWN or OPERATIONAL_SWAP." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!resolvedTerminalId) return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Lock trip.
    const tripResult = await client.query<{
      trip_id: string; route_id: string; vehicle_id: string | null;
      total_seats: number; remaining_seats: number; status: string;
    }>(
      `SELECT trip_id, route_id, vehicle_id, total_seats, remaining_seats, status
       FROM trip_schedules WHERE trip_id = $1 FOR UPDATE`,
      [tripId]
    );
    if (tripResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }
    const trip = tripResult.rows[0];
    if (!trip.vehicle_id) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip has no vehicle to swap." }, { status: 409 });
    }

    // Occupied = paid + locked seats.
    const occupiedResult = await client.query<{ occupied: string }>(
      `SELECT COALESCE(SUM(ticket_quantity), 0) AS occupied
       FROM bookings
       WHERE trip_id = $1 AND status IN ('PENDING_PAYMENT','PAID','PARTIALLY_BOARDED','BOARDED')`,
      [tripId]
    );
    const occupied = Number(occupiedResult.rows[0].occupied);

    // Check new vehicle is WAITING and large enough.
    const newVResult = await client.query<{ seat_capacity: number }>(
      `SELECT v.seat_capacity
       FROM vehicle_queue vq
       JOIN vehicles v ON v.vehicle_id = vq.vehicle_id
       WHERE vq.vehicle_id = $1
         AND vq.route_id   = $2
         AND vq.status     = 'WAITING'
       FOR UPDATE OF vq`,
      [b.newVehicleId, trip.route_id]
    );
    if (newVResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "New vehicle is not waiting in this route's queue." }, { status: 409 });
    }
    const newCapacity = newVResult.rows[0].seat_capacity;
    if (newCapacity < occupied) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: `New vehicle has ${newCapacity} seats but ${occupied} are paid/locked.` },
        { status: 409 }
      );
    }

    // Update trip.
    await client.query(
      `UPDATE trip_schedules
       SET vehicle_id      = $1,
           total_seats     = $2,
           remaining_seats = $2 - $3,
           updated_at      = NOW()
       WHERE trip_id = $4`,
      [b.newVehicleId, newCapacity, occupied, tripId]
    );

    // New vehicle → ASSIGNED.
    await client.query(
      `UPDATE vehicle_queue SET status = 'ASSIGNED', updated_at = NOW()
       WHERE vehicle_id = $1 AND route_id = $2`,
      [b.newVehicleId, trip.route_id]
    );

    // Old vehicle → WAITING (operational swap) or MAINTENANCE (breakdown).
    const oldStatus = b.reason === "BREAKDOWN" ? "MAINTENANCE" : "WAITING";
    await client.query(
      `UPDATE vehicle_queue SET status = $1, updated_at = NOW()
       WHERE vehicle_id = $2 AND route_id = $3`,
      [oldStatus, trip.vehicle_id, trip.route_id]
    );

    // Log the transfer.
    await client.query(
      `INSERT INTO trip_transfer_logs (trip_id, old_vehicle_id, new_vehicle_id, reason, executed_by_label)
       VALUES ($1, $2, $3, $4, $5)`,
      [tripId, trip.vehicle_id, b.newVehicleId, b.reason, b.actorLabel]
    );

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "SWAP_VEHICLE",
      entity: "trip_schedules",
      entityId: tripId,
      routeId: trip.route_id,
      before: { vehicleId: trip.vehicle_id },
      after:  { vehicleId: b.newVehicleId, reason: b.reason },
      reason: b.reason as string,
    });

    await client.query("COMMIT");
    return NextResponse.json({ tripId, newVehicleId: b.newVehicleId, newCapacity });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Swap vehicle failed:", error);
    return NextResponse.json({ error: "Could not swap vehicle." }, { status: 500 });
  } finally {
    client.release();
  }
}
