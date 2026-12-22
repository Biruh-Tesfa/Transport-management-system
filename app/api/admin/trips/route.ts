import { NextResponse } from "next/server";
import type { Pool, PoolClient } from "pg";
import { getPostgresPool, resolveRouteId, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";
import { runNoonRollover } from "@/lib/server/rollover";

/**
 * GET  /api/admin/trips?routeId=&day=today|tomorrow
 *   Returns trips for a route with vehicle and seat info.
 *
 * POST /api/admin/trips
 *   Adds a new unassigned trip slot.
 *   Body: { routeId, travelDay, departureAt (ISO), fareEtb, actorLabel, terminalId }
 */

type TripRow = {
  trip_id: string;
  route_id: string;
  vehicle_id: string | null;
  departure_at: string;
  fare_etb: string;
  total_seats: number;
  remaining_seats: number;
  status: string;
  delay_minutes: number | null;
  auto_assigned: boolean;
  plate_number: string | null;
  vehicle_type: string | null;
  seat_capacity: number | null;
  mahberat_name: string | null;
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const routeId = searchParams.get("routeId");
  const day = searchParams.get("day") ?? "today";

  if (!routeId) {
    return NextResponse.json({ error: "routeId is required." }, { status: 400 });
  }
  if (day !== "today" && day !== "tomorrow") {
    return NextResponse.json({ error: "day must be today or tomorrow." }, { status: 400 });
  }

  const db = getPostgresPool();
  // Ensure the 6 PM service-day rollover has run so expired departures have
  // returned their vehicles to the queue before the admin reads this list.
  await runNoonRollover(db);
  const resolvedRouteId = await resolveRouteId(db, routeId);
  if (!resolvedRouteId) {
    return NextResponse.json({ error: "Route not found." }, { status: 404 });
  }

  const result = await db.query<TripRow>(
    `WITH local_clock AS (
       SELECT NOW() AT TIME ZONE 'Africa/Addis_Ababa' AS local_now
     ),
     service_day AS (
       SELECT CASE
         WHEN EXTRACT(HOUR FROM local_now) < 18 THEN local_now::date - 1
         ELSE local_now::date
       END AS service_date
       FROM local_clock
     )
     SELECT
       t.trip_id,
       t.route_id,
       t.vehicle_id,
       t.departure_at,
       t.fare_etb,
       t.total_seats,
       t.remaining_seats,
       t.status,
       t.delay_minutes,
       t.auto_assigned,
       v.plate_number,
       v.type  AS vehicle_type,
       v.seat_capacity,
       m.name  AS mahberat_name
     FROM trip_schedules t
     LEFT JOIN vehicles v  ON v.vehicle_id  = t.vehicle_id
     LEFT JOIN mahberats m ON m.mahberat_id = v.mahberat_id
     CROSS JOIN service_day d
     WHERE t.route_id = $1
       AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date =
           d.service_date + 1 + CASE WHEN $2 = 'tomorrow' THEN 1 ELSE 0 END
     ORDER BY t.departure_at`,
    [resolvedRouteId, day]
  );

  return NextResponse.json({ trips: result.rows });
}

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  if (!b.routeId || !b.departureAt || !b.fareEtb || !b.actorLabel || !b.terminalId) {
    return NextResponse.json({ error: "routeId, departureAt, fareEtb, actorLabel and terminalId are required." }, { status: 400 });
  }

  if (typeof b.departureAt !== "string" || !Number.isFinite(Date.parse(b.departureAt))) {
    return NextResponse.json({ error: "departureAt must be a valid ISO date/time." }, { status: 400 });
  }
  if (Date.parse(b.departureAt) <= Date.now()) {
    return NextResponse.json(
      { error: "Departure time must be in the future. Choose Tomorrow for an earlier time." },
      { status: 400 }
    );
  }

  const fareEtb = Number(b.fareEtb);
  if (!Number.isFinite(fareEtb) || fareEtb < 0) {
    return NextResponse.json({ error: "Invalid fareEtb." }, { status: 400 });
  }

  let db: Pool;
  let client: PoolClient | undefined;
  let transactionStarted = false;
  try {
    db = getPostgresPool();
    const resolvedRouteId = await resolveRouteId(db, String(b.routeId));
    const resolvedTerminalId = await resolveTerminalId(db, String(b.terminalId));
    if (!resolvedRouteId) {
      return NextResponse.json({ error: "Route not found." }, { status: 404 });
    }
    if (!resolvedTerminalId) {
      return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
    }
    client = await db.connect();
    await client.query("BEGIN");
    transactionStarted = true;

    const result = await client.query<{ trip_id: string }>(
      `INSERT INTO trip_schedules (route_id, departure_at, fare_etb, status)
       VALUES ($1, $2, $3, 'SCHEDULED')
       RETURNING trip_id`,
      [resolvedRouteId, b.departureAt, fareEtb]
    );

    const tripId = result.rows[0].trip_id;

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "ADD_TRIP",
      entity: "trip_schedules",
      entityId: tripId,
      routeId: resolvedRouteId,
      after: { routeId: b.routeId, departureAt: b.departureAt, fareEtb },
    });

    await client.query("COMMIT");
    transactionStarted = false;
    return NextResponse.json({ tripId }, { status: 201 });
  } catch (error) {
    if (client && transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Add trip rollback failed:", rollbackError);
      }
    }
    console.error("Add trip failed:", error);
    return NextResponse.json({ error: "Could not create trip." }, { status: 500 });
  } finally {
    client?.release();
  }
}
