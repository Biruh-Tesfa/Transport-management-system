import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ tripId: string }> }
) {
  const { tripId } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const b = body as Record<string, unknown>;
  if (!b.actorLabel || !b.terminalId) {
    return NextResponse.json(
      { error: "actorLabel and terminalId are required." },
      { status: 400 }
    );
  }

  const db = getPostgresPool();
  const terminalId = await resolveTerminalId(db, String(b.terminalId));
  if (!terminalId) {
    return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const trip = await client.query<{
      trip_id: string;
      vehicle_id: string | null;
      route_id: string;
      total_seats: number;
      status: string;
    }>(
      `SELECT trip_id, vehicle_id, route_id, total_seats, status
       FROM trip_schedules WHERE trip_id = $1 FOR UPDATE`,
      [tripId]
    );
    if (trip.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }
    const row = trip.rows[0];
    if (row.status !== "SCHEDULED" || row.vehicle_id) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Only an unassigned scheduled trip slot can be removed." },
        { status: 409 }
      );
    }

    await client.query(`DELETE FROM trip_schedules WHERE trip_id = $1`, [tripId]);
    await writeAudit({
      client,
      terminalId,
      actorLabel: String(b.actorLabel),
      action: "REMOVE_TRIP",
      entity: "trip_schedules",
      entityId: tripId,
      routeId: row.route_id,
      before: { routeId: row.route_id, status: row.status },
    });
    await client.query("COMMIT");
    return NextResponse.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Remove trip failed:", error);
    return NextResponse.json({ error: "Could not remove trip." }, { status: 500 });
  } finally {
    client.release();
  }
}
