import "server-only";
import type { Pool, PoolClient } from "pg";
import { writeAudit } from "@/lib/server/audit";

type Db = Pool | PoolClient;

type RouteRow = {
  route_id: string;
  corridor_id: string;
  origin_terminal_id: string;
  destination_terminal_id: string;
};

type ExpiredTripRow = {
  trip_id: string;
  route_id: string;
  vehicle_id: string;
  corridor_id: string;
  origin_terminal_id: string;
  destination_terminal_id: string;
};

async function ensureWaitingAtEnd(
  client: PoolClient,
  routeId: string,
  vehicleId: string
): Promise<void> {
  // Lock existing queue row for this vehicle/route pair if present.
  const existing = await client.query<{ status: string }>(
    `SELECT status FROM vehicle_queue
     WHERE route_id = $1 AND vehicle_id = $2
     FOR UPDATE`,
    [routeId, vehicleId]
  );

  if ((existing.rowCount ?? 0) > 0) {
    const status = existing.rows[0].status;
    if (status === "WAITING" || status === "MAINTENANCE") return;
    // ASSIGNED/OFF_QUEUE -> re-queue at end as WAITING.
    const max = await client.query<{ max_pos: number | null }>(
      `SELECT MAX(queue_position) AS max_pos
       FROM vehicle_queue
       WHERE route_id = $1 AND status = 'WAITING'`,
      [routeId]
    );
    const nextPos = (max.rows[0].max_pos ?? 0) + 1;
    await client.query(
      `UPDATE vehicle_queue
       SET status = 'WAITING', queue_position = $1, updated_at = NOW(), joined_at = COALESCE(joined_at, NOW())
       WHERE route_id = $2 AND vehicle_id = $3`,
      [nextPos, routeId, vehicleId]
    );
    return;
  }

  const max = await client.query<{ max_pos: number | null }>(
    `SELECT MAX(queue_position) AS max_pos
     FROM vehicle_queue
     WHERE route_id = $1 AND status = 'WAITING'`,
    [routeId]
  );
  const nextPos = (max.rows[0].max_pos ?? 0) + 1;
  await client.query(
    `INSERT INTO vehicle_queue (route_id, vehicle_id, queue_position, status, joined_at, updated_at)
     VALUES ($1, $2, $3, 'WAITING', NOW(), NOW())`,
    [routeId, vehicleId, nextPos]
  );
}

async function markNotWaiting(
  client: PoolClient,
  routeId: string,
  vehicleId: string
): Promise<void> {
  await client.query(
    `UPDATE vehicle_queue
     SET status = CASE WHEN status = 'MAINTENANCE' THEN 'MAINTENANCE' ELSE 'OFF_QUEUE' END,
         queue_position = 0,
         updated_at = NOW()
     WHERE route_id = $1 AND vehicle_id = $2 AND status IN ('ASSIGNED', 'WAITING')`,
    [routeId, vehicleId]
  );
}

/**
 * Rolls service-day state at 12:00 PM Africa/Addis_Ababa.
 *
 * What it does (idempotent per terminal/day):
 * - Finds trips whose local departure date is before the current service day's "today"
 *   (i.e. expired "today" trips after noon rollover).
 * - For each assigned vehicle, queues it at the parallel/reverse terminal route
 *   (same corridor, swapped origin/destination). If no reverse route exists, it is
 *   re-queued on its source route.
 * - Marks those expired trips as DEPARTED so they are not reprocessed.
 *
 * This makes the vehicle handoff automatic and works for any terminals/routes that
 * share a corridor and have an opposite-direction route.
 */
export async function runNoonRollover(db: Pool): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Compute current service day in Ethiopia local time (rollover at 12:00 PM).
    const clock = await client.query<{ service_date: string }>(
      `WITH local_clock AS (
         SELECT NOW() AT TIME ZONE 'Africa/Addis_Ababa' AS local_now
       )
       SELECT CASE
         WHEN EXTRACT(HOUR FROM local_now) < 12 THEN (local_now::date - 1)::text
         ELSE local_now::date::text
       END AS service_date
       FROM local_clock`
    );
    const serviceDate = clock.rows[0]?.service_date;
    if (!serviceDate) {
      await client.query("ROLLBACK");
      return;
    }

    // Idempotency: one rollover row per terminal/service date.
    // Lock terminals so concurrent requests don't double-run.
    const terminals = await client.query<{ terminal_id: string }>(
      `SELECT terminal_id FROM terminals ORDER BY terminal_id FOR UPDATE`
    );

    const dueTerminals: string[] = [];
    for (const t of terminals.rows) {
      const existing = await client.query<{ status: string }>(
        `SELECT status FROM daily_rollovers
         WHERE terminal_id = $1 AND service_date = $2::date
         FOR UPDATE`,
        [t.terminal_id, serviceDate]
      );
      if (existing.rowCount === 0) {
        await client.query(
          `INSERT INTO daily_rollovers (terminal_id, service_date, status, started_at, attempts)
           VALUES ($1, $2::date, 'RUNNING', NOW(), 1)`,
          [t.terminal_id, serviceDate]
        );
        dueTerminals.push(t.terminal_id);
      } else if (existing.rows[0].status === "FAILED") {
        await client.query(
          `UPDATE daily_rollovers
           SET status = 'RUNNING', started_at = NOW(), attempts = attempts + 1, error_message = NULL
           WHERE terminal_id = $1 AND service_date = $2::date`,
          [t.terminal_id, serviceDate]
        );
        dueTerminals.push(t.terminal_id);
      }
      // COMPLETED/RUNNING => skip.
    }

    if (dueTerminals.length === 0) {
      await client.query("COMMIT");
      return;
    }

    // Expired "today" trips: departures that belong to dates before the current service-day's "today"
    // (service day "today" = service_date + 1). We only touch trips that are not cancelled.
    const expired = await client.query<ExpiredTripRow>(
      `WITH local_clock AS (
         SELECT NOW() AT TIME ZONE 'Africa/Addis_Ababa' AS local_now
       ),
       service_day AS (
         SELECT CASE
           WHEN EXTRACT(HOUR FROM local_now) < 12 THEN local_now::date - 1
           ELSE local_now::date
         END AS service_date
         FROM local_clock
       )
       SELECT t.trip_id, t.route_id, t.vehicle_id,
              r.corridor_id, r.origin_terminal_id, r.destination_terminal_id
       FROM trip_schedules t
       JOIN routes r ON r.route_id = t.route_id
       CROSS JOIN service_day d
       WHERE t.vehicle_id IS NOT NULL
         AND t.status NOT IN ('CANCELLED', 'DEPARTED')
         AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date < (d.service_date + 1)
       FOR UPDATE OF t`
    );

    // Build reverse-route lookup (corridor + swapped terminals) for all routes.
    const routes = await client.query<RouteRow>(
      `SELECT route_id, corridor_id, origin_terminal_id, destination_terminal_id FROM routes`
    );
    const reverseByRoute = new Map<string, string>();
    for (const route of routes.rows) {
      const reverse = routes.rows.find(
        (candidate) =>
          candidate.corridor_id === route.corridor_id &&
          candidate.origin_terminal_id === route.destination_terminal_id &&
          candidate.destination_terminal_id === route.origin_terminal_id
      );
      if (reverse) reverseByRoute.set(route.route_id, reverse.route_id);
    }

    // Group by vehicle; if somehow multiple expired trips exist, process once.
    const vehiclesSeen = new Set<string>();
    for (const trip of expired.rows) {
      if (vehiclesSeen.has(trip.vehicle_id)) continue;
      vehiclesSeen.add(trip.vehicle_id);

      const targetRouteId = reverseByRoute.get(trip.route_id) ?? trip.route_id;
      // Move vehicle to parallel terminal queue.
      if (targetRouteId !== trip.route_id) {
        await markNotWaiting(client, trip.route_id, trip.vehicle_id);
      }
      await ensureWaitingAtEnd(client, targetRouteId, trip.vehicle_id);

      await writeAudit({
        client,
        terminalId: trip.destination_terminal_id, // vehicle arrived here; now queued for reverse
        actorLabel: "System rollover",
        action: "ROLLOVER_QUEUE_TO_PARALLEL",
        entity: "vehicles",
        entityId: trip.vehicle_id,
        before: { routeId: trip.route_id },
        after: { routeId: targetRouteId, serviceDate },
        reason: "Noon rollover moved arrived vehicle to parallel terminal queue",
      });
    }

    // Mark expired trips as DEPARTED (they are past service day / completed by rollover).
    if (expired.rows.length > 0) {
      await client.query(
        `WITH local_clock AS (
           SELECT NOW() AT TIME ZONE 'Africa/Addis_Ababa' AS local_now
         ),
         service_day AS (
           SELECT CASE
             WHEN EXTRACT(HOUR FROM local_now) < 12 THEN local_now::date - 1
             ELSE local_now::date
           END AS service_date
           FROM local_clock
         )
         UPDATE trip_schedules t
         SET status = 'DEPARTED', updated_at = NOW()
         FROM service_day d
         WHERE t.status NOT IN ('CANCELLED', 'DEPARTED')
           AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date < (d.service_date + 1)`
      );
    }

    await client.query(
      `UPDATE daily_rollovers
       SET status = 'COMPLETED', completed_at = NOW(), error_message = NULL
       WHERE terminal_id = ANY($1::uuid[]) AND service_date = $2::date`,
      [dueTerminals, serviceDate]
    );

    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback failure
    }
    // Best-effort: don't crash the request path; log for observability.
    console.error("Noon rollover failed:", error);
  } finally {
    client.release();
  }
}
