import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/admin/trips/:tripId/delay
 * Body: { delayMinutes, actorLabel, terminalId }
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
  const delayMinutes = Number(b.delayMinutes);
  if (!Number.isInteger(delayMinutes) || delayMinutes < 1) {
    return NextResponse.json({ error: "delayMinutes must be a positive integer." }, { status: 400 });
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

    const result = await client.query<{ status: string; delay_minutes: number | null; route_id: string }>(
      `UPDATE trip_schedules
       SET status        = 'DELAYED',
           delay_minutes = $1,
           updated_at    = NOW()
       WHERE trip_id = $2
         AND status NOT IN ('CANCELLED','DEPARTED')
       RETURNING status, delay_minutes, route_id`,
      [delayMinutes, tripId]
    );

    if (result.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found or cannot be delayed." }, { status: 404 });
    }

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "SET_DELAY",
      entity: "trip_schedules",
      entityId: tripId,
      routeId: result.rows[0].route_id,
      after: { delayMinutes },
    });

    await client.query("COMMIT");
    return NextResponse.json({ tripId, delayMinutes, status: "DELAYED" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Set delay failed:", error);
    return NextResponse.json({ error: "Could not set delay." }, { status: 500 });
  } finally {
    client.release();
  }
}
