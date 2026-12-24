import { NextResponse } from "next/server";
import { getPostgresPool, resolveRouteId, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ vehicleId: string }> }
) {
  const { vehicleId } = await params;
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  if (!b.routeId || !b.terminalId || !b.actorLabel) {
    return NextResponse.json({ error: "routeId, terminalId and actorLabel are required." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedRouteId = await resolveRouteId(db, String(b.routeId));
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!resolvedRouteId) return NextResponse.json({ error: "Route not found." }, { status: 404 });
  if (!resolvedTerminalId) return NextResponse.json({ error: "Terminal not found." }, { status: 404 });

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const maxPos = await client.query<{ max_pos: number | null }>(
      `SELECT MAX(queue_position) AS max_pos FROM vehicle_queue
       WHERE route_id = $1 AND status = 'WAITING'`,
      [resolvedRouteId]
    );
    const nextPos = (maxPos.rows[0].max_pos ?? 0) + 1;
    const result = await client.query(
      `UPDATE vehicle_queue SET status = 'WAITING', queue_position = $1, updated_at = NOW()
       WHERE route_id = $2 AND vehicle_id = $3 AND status IN ('OFF_QUEUE','MAINTENANCE')
       RETURNING queue_entry_id`,
      [nextPos, resolvedRouteId, vehicleId]
    );
    if (result.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Vehicle is not available for this route." }, { status: 409 });
    }
    await writeAudit({
      client, terminalId: resolvedTerminalId, actorLabel: String(b.actorLabel),
      action: "ADD_TO_QUEUE", entity: "vehicle_queue", entityId: vehicleId, routeId: resolvedRouteId,
      after: { queuePosition: nextPos },
    });
    // Auto-register driver row (prototype: plaintext password = plate number)
    await client.query(
      `INSERT INTO drivers (full_name, email, password, plate_number)
       SELECT COALESCE(driver_name, 'Driver'), COALESCE(driver_name, 'driver') || '@demo.local', plate_number, plate_number
       FROM vehicles WHERE vehicle_id = $1
       ON CONFLICT (email) DO NOTHING`,
      [vehicleId]
    );
    await client.query("COMMIT");
    return NextResponse.json({ ok: true, queuePosition: nextPos });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Add vehicle to queue failed:", error);
    return NextResponse.json({ error: "Could not add vehicle to queue." }, { status: 500 });
  } finally {
    client.release();
  }
}
