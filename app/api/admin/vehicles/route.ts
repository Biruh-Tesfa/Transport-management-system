import { NextResponse } from "next/server";
import { getPostgresPool, resolveRouteId, resolveTerminalId } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/admin/vehicles
 * Registers a new vehicle and adds it to the route's queue.
 * Body: { plateNumber, type, seatCapacity, mahberatName, driverName,
 *         driverPhone, routeId, terminalId, actorLabel }
 *
 * Creates the mahberat row if it doesn't exist yet (simple upsert by name).
 */
export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const required = ["plateNumber","type","seatCapacity","mahberatName","driverName","driverPhone","routeId","terminalId","actorLabel"];
  for (const key of required) {
    if (!b[key]) return NextResponse.json({ error: `${key} is required.` }, { status: 400 });
  }
  if (b.type !== "BUS" && b.type !== "MINIBUS") {
    return NextResponse.json({ error: "type must be BUS or MINIBUS." }, { status: 400 });
  }
  const seatCapacity = Number(b.seatCapacity);
  if (!Number.isInteger(seatCapacity) || seatCapacity < 1) {
    return NextResponse.json({ error: "seatCapacity must be a positive integer." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedRouteId = await resolveRouteId(db, String(b.routeId));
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

    // Fetch the route to get corridor_id.
    const routeResult = await client.query<{ corridor_id: string; origin_terminal_id: string }>(
      `SELECT corridor_id, origin_terminal_id FROM routes WHERE route_id = $1`,
      [resolvedRouteId]
    );
    if (routeResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Route not found." }, { status: 404 });
    }
    const { corridor_id, origin_terminal_id } = routeResult.rows[0];

    // Upsert mahberat by name.
    const mahberatResult = await client.query<{ mahberat_id: string }>(
      `INSERT INTO mahberats (name) VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING mahberat_id`,
      [b.mahberatName]
    );
    const mahberatId = mahberatResult.rows[0].mahberat_id;

    // Check plate uniqueness.
    const plateCheck = await client.query(
      `SELECT vehicle_id FROM vehicles WHERE plate_number = $1`,
      [(b.plateNumber as string).toUpperCase()]
    );
    if (plateCheck.rowCount! > 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "A vehicle with this plate number already exists." }, { status: 409 });
    }

    // Insert vehicle.
    const vehicleResult = await client.query<{ vehicle_id: string }>(
      `INSERT INTO vehicles
         (corridor_id, home_terminal_id, plate_number, type, seat_capacity,
          mahberat_id, driver_name, driver_phone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING vehicle_id`,
      [
        corridor_id,
        origin_terminal_id,
        (b.plateNumber as string).toUpperCase(),
        b.type,
        seatCapacity,
        mahberatId,
        b.driverName,
        b.driverPhone,
      ]
    );
    const vehicleId = vehicleResult.rows[0].vehicle_id;

    // Add to vehicle_queue as WAITING at the end.
    const maxPosResult = await client.query<{ max_pos: number | null }>(
      `SELECT MAX(queue_position) AS max_pos FROM vehicle_queue
       WHERE route_id = $1 AND status = 'WAITING'`,
      [resolvedRouteId]
    );
    const nextPos = (maxPosResult.rows[0].max_pos ?? 0) + 1;

    await client.query(
      `INSERT INTO vehicle_queue (route_id, vehicle_id, queue_position, status, joined_at)
       VALUES ($1, $2, $3, 'WAITING', NOW())`,
      [resolvedRouteId, vehicleId, nextPos]
    );

    await writeAudit({
      client,
      terminalId: resolvedTerminalId,
      actorLabel: b.actorLabel as string,
      action: "ADD_VEHICLE",
      entity: "vehicles",
      entityId: vehicleId,
      routeId: resolvedRouteId,
      after: { plateNumber: b.plateNumber, type: b.type, seatCapacity, mahberatName: b.mahberatName },
    });

    // Auto-register a driver account for this vehicle (prototype: plaintext password = plate number)
    await client.query(
      `INSERT INTO drivers (full_name, email, password, plate_number)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING`,
      [b.driverName, (b.plateNumber as string).toUpperCase() + "@demo.local", (b.plateNumber as string).toUpperCase(), (b.plateNumber as string).toUpperCase()]
    );

    await client.query("COMMIT");
    return NextResponse.json({ vehicleId, queuePosition: nextPos }, { status: 201 });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Add vehicle failed:", error);
    return NextResponse.json({ error: "Could not add vehicle." }, { status: 500 });
  } finally {
    client.release();
  }
}
