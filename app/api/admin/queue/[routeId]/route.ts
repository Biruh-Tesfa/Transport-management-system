import { NextResponse } from "next/server";
import { getPostgresPool, resolveRouteId, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";
import { runDailyRollover } from "@/lib/server/rollover";

/**
 * GET  /api/admin/queue/:routeId
 *   Returns the full vehicle queue for a route.
 *
 * PATCH /api/admin/queue/:routeId
 *   Updates a vehicle's queue status or position.
 *   Body (one of):
 *     { action: "MOVE_UP",         vehicleId, actorLabel, terminalId }
 *     { action: "MOVE_DOWN",       vehicleId, actorLabel, terminalId }
 *     { action: "SET_MAINTENANCE", vehicleId, actorLabel, terminalId }
 *     { action: "CLEAR_MAINTENANCE", vehicleId, actorLabel, terminalId }
 */

type QueueRow = {
  vehicle_id: string;
  queue_position: number;
  status: string;
  plate_number: string;
  vehicle_type: string;
  seat_capacity: number;
  mahberat_name: string;
  driver_name: string | null;
  driver_phone: string | null;
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ routeId: string }> }
) {
  const { routeId } = await params;
  const db = getPostgresPool();
  // Ensure the 6:00 AM EAT (12:00 Ethiopian morning) service-day rollover has run
  // so expired departures have returned their vehicles to the queue before reading.
  await runDailyRollover(db);
  const resolvedRouteId = await resolveRouteId(db, routeId);
  if (!resolvedRouteId) {
    return NextResponse.json({ error: "Route not found." }, { status: 404 });
  }

  const result = await db.query<QueueRow>(
    `SELECT
       vq.vehicle_id,
       vq.queue_position,
       vq.status,
       v.plate_number,
       v.type        AS vehicle_type,
       v.seat_capacity,
       m.name        AS mahberat_name,
       v.driver_name,
       v.driver_phone
     FROM vehicle_queue vq
     JOIN vehicles  v ON v.vehicle_id  = vq.vehicle_id
     JOIN mahberats m ON m.mahberat_id = v.mahberat_id
     WHERE vq.route_id = $1
     ORDER BY
       CASE vq.status WHEN 'WAITING' THEN 0 WHEN 'ASSIGNED' THEN 1 ELSE 2 END,
       vq.queue_position`,
    [resolvedRouteId]
  );

  return NextResponse.json({ queue: result.rows });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ routeId: string }> }
) {
  const { routeId } = await params;

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  console.log("Queue PATCH request body:", b);
  if (!b.action || !b.vehicleId || !b.actorLabel || !b.terminalId) {
    console.error("Missing required fields:", { action: b.action, vehicleId: b.vehicleId, actorLabel: b.actorLabel, terminalId: b.terminalId });
    return NextResponse.json({ error: "action, vehicleId, actorLabel and terminalId are required." }, { status: 400 });
  }

  const validActions = ["MOVE_UP","MOVE_DOWN","SET_MAINTENANCE","CLEAR_MAINTENANCE"];
  if (!validActions.includes(b.action as string)) {
    return NextResponse.json({ error: `action must be one of: ${validActions.join(", ")}.` }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedRouteId = await resolveRouteId(db, routeId);
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!resolvedRouteId) {
    return NextResponse.json({ error: "Route not found." }, { status: 404 });
  }
  if (!resolvedTerminalId) {
    return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    if (b.action === "SET_MAINTENANCE") {
      await client.query(
        `UPDATE vehicle_queue SET status = 'MAINTENANCE', queue_position = 0, updated_at = NOW()
         WHERE vehicle_id = $1 AND route_id = $2 AND status = 'WAITING'`,
        [b.vehicleId, resolvedRouteId]
      );
      await writeAudit({ client, terminalId: resolvedTerminalId, actorLabel: b.actorLabel as string,
        action: "SET_MAINTENANCE", entity: "vehicle_queue", entityId: b.vehicleId as string, routeId: resolvedRouteId });
    }

    else if (b.action === "CLEAR_MAINTENANCE") {
      // Find the highest current WAITING position and append after it.
      const maxResult = await client.query<{ max_pos: number | null }>(
        `SELECT MAX(queue_position) AS max_pos FROM vehicle_queue
         WHERE route_id = $1 AND status = 'WAITING'`,
        [resolvedRouteId]
      );
      const nextPos = (maxResult.rows[0].max_pos ?? 0) + 1;
      await client.query(
        `UPDATE vehicle_queue SET status = 'WAITING', queue_position = $1, updated_at = NOW()
         WHERE vehicle_id = $2 AND route_id = $3 AND status = 'MAINTENANCE'`,
        [nextPos, b.vehicleId, resolvedRouteId]
      );
      await writeAudit({ client, terminalId: resolvedTerminalId, actorLabel: b.actorLabel as string,
        action: "CLEAR_MAINTENANCE", entity: "vehicle_queue", entityId: b.vehicleId as string, routeId: resolvedRouteId });
    }

    else {
      // MOVE_UP or MOVE_DOWN — swap queue_position with the actual neighbor
      // (previous or next in sorted order), not an assumed consecutive value.
      const isUp = b.action === "MOVE_UP";

      const posResult = await client.query<{ queue_position: number }>(
        `SELECT queue_position FROM vehicle_queue
         WHERE vehicle_id = $1 AND route_id = $2 AND status = 'WAITING'`,
        [b.vehicleId, resolvedRouteId]
      );
      if (posResult.rowCount === 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Vehicle is not waiting in this queue." }, { status: 409 });
      }
      const currentPos = posResult.rows[0].queue_position;

      // Find the actual adjacent neighbor in the sorted queue.
      const neighborResult = await client.query<{ vehicle_id: string; queue_position: number }>(
        isUp
          ? `SELECT vehicle_id, queue_position FROM vehicle_queue
             WHERE route_id = $1 AND status = 'WAITING' AND queue_position < $2
             ORDER BY queue_position DESC LIMIT 1`
          : `SELECT vehicle_id, queue_position FROM vehicle_queue
             WHERE route_id = $1 AND status = 'WAITING' AND queue_position > $2
             ORDER BY queue_position ASC LIMIT 1`,
        [resolvedRouteId, currentPos]
      );
      if (neighborResult.rowCount === 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Vehicle is already at the boundary." }, { status: 409 });
      }
      const neighborId = neighborResult.rows[0].vehicle_id;
      const neighborPos = neighborResult.rows[0].queue_position;

      // Swap positions using a temporary value to avoid unique constraint violation.
      // Use a large temp value (not -1) because queue_position has CHECK (>= 0).
      const tempPos = 999999;
      await client.query(
        `UPDATE vehicle_queue SET queue_position = $1 WHERE vehicle_id = $2 AND route_id = $3`,
        [tempPos, b.vehicleId, resolvedRouteId]
      );
      await client.query(
        `UPDATE vehicle_queue SET queue_position = $1 WHERE vehicle_id = $2 AND route_id = $3`,
        [currentPos, neighborId, resolvedRouteId]
      );
      await client.query(
        `UPDATE vehicle_queue SET queue_position = $1, updated_at = NOW() WHERE vehicle_id = $2 AND route_id = $3`,
        [neighborPos, b.vehicleId, resolvedRouteId]
      );

      await writeAudit({ client, terminalId: resolvedTerminalId, actorLabel: b.actorLabel as string,
        action: b.action as string, entity: "vehicle_queue", entityId: b.vehicleId as string, routeId: resolvedRouteId,
        after: { from: currentPos, to: neighborPos } });
    }

    await client.query("COMMIT");
    return NextResponse.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Queue action failed:", error);
    return NextResponse.json({ error: "Could not update queue." }, { status: 500 });
  } finally {
    client.release();
  }
}
