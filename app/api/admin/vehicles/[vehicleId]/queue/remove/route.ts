import { NextResponse } from "next/server";
import { getPostgresPool, resolveRouteId, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

export async function POST(request: Request, { params }: { params: Promise<{ vehicleId: string }> }) {
  const { vehicleId } = await params;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const b = body as Record<string, unknown>;
  if (!b.routeId || !b.terminalId || !b.actorLabel) {
    return NextResponse.json({ error: "routeId, terminalId and actorLabel are required." }, { status: 400 });
  }
  const db = getPostgresPool();
  const resolvedRouteId = await resolveRouteId(db, String(b.routeId));
  const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE vehicle_queue SET status = 'OFF_QUEUE', queue_position = NULL, updated_at = NOW()
       WHERE route_id = $1 AND vehicle_id = $2`,
      [resolvedRouteId, vehicleId]
    );
    await writeAudit({ client, terminalId: resolvedTerminalId!, actorLabel: String(b.actorLabel), action: "REMOVE_FROM_QUEUE", entity: "vehicle_queue", entityId: vehicleId, routeId: resolvedRouteId! });
    await client.query("COMMIT");
    return NextResponse.json({ ok: true });
  } catch (e) {
    await client.query("ROLLBACK");
    return NextResponse.json({ error: "Could not remove." }, { status: 500 });
  } finally { client.release(); }
}