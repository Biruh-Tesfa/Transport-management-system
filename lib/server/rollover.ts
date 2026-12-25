import "server-only";
import type { Pool, PoolClient } from "pg";
import { writeAudit } from "@/lib/server/audit";
import { ROLLOVER_HOUR_EAT } from "@/lib/service-day";
import {
  resolveRolloverHandoffRoute,
  type RolloverHandoffRoute,
} from "@/lib/rollover-handoff";

/**
 * SQL CTE defining `service_day(service_date)` in Africa/Addis_Ababa.
 * The operational day rolls over at 6:00 AM EAT (12:00 Ethiopian Local Time / 03:00 UTC).
 */
export const ETHIOPIA_SERVICE_DAY_CTE = `
  local_clock AS (
    SELECT NOW() AT TIME ZONE 'Africa/Addis_Ababa' AS local_now
  ),
  service_day AS (
    SELECT CASE
      WHEN EXTRACT(HOUR FROM local_now) < ${ROLLOVER_HOUR_EAT} THEN local_now::date - 1
      ELSE local_now::date
    END AS service_date
    FROM local_clock
  )
`;

type ExpiredTripRow = {
  trip_id: string;
  route_id: string;
  vehicle_id: string;
  destination_terminal_id: string;
};

type RouteRow = {
  route_id: string;
  corridor_id: string;
  origin_terminal_id: string;
  destination_terminal_id: string;
};

type QueueStatus = "WAITING" | "ASSIGNED" | "MAINTENANCE" | "OFF_QUEUE";

async function getQueueStatusForUpdate(
  client: PoolClient,
  routeId: string,
  vehicleId: string
): Promise<QueueStatus | null> {
  const result = await client.query<{ status: QueueStatus }>(
    `SELECT status FROM vehicle_queue
     WHERE route_id = $1 AND vehicle_id = $2
     FOR UPDATE`,
    [routeId, vehicleId]
  );
  return result.rows[0]?.status ?? null;
}

async function appendWaitingAtEnd(
  client: PoolClient,
  routeId: string,
  vehicleId: string,
  existingStatus: QueueStatus | null
): Promise<void> {
  const max = await client.query<{ max_pos: number | null }>(
    `SELECT MAX(queue_position) AS max_pos
     FROM vehicle_queue
     WHERE route_id = $1 AND status = 'WAITING'`,
    [routeId]
  );
  const nextPos = (max.rows[0].max_pos ?? 0) + 1;

  if (existingStatus === null) {
    await client.query(
      `INSERT INTO vehicle_queue (route_id, vehicle_id, queue_position, status, joined_at, updated_at)
       VALUES ($1, $2, $3, 'WAITING', NOW(), NOW())`,
      [routeId, vehicleId, nextPos]
    );
    return;
  }

  await client.query(
    `UPDATE vehicle_queue
     SET status = 'WAITING', queue_position = $1, updated_at = NOW(), joined_at = COALESCE(joined_at, NOW())
     WHERE route_id = $2 AND vehicle_id = $3`,
    [nextPos, routeId, vehicleId]
  );
}

async function releaseQueueRow(
  client: PoolClient,
  routeId: string,
  vehicleId: string
): Promise<void> {
  await client.query(
    `UPDATE vehicle_queue
     SET status = 'OFF_QUEUE', queue_position = 0, updated_at = NOW()
     WHERE route_id = $1 AND vehicle_id = $2 AND status IN ('ASSIGNED', 'WAITING')`,
    [routeId, vehicleId]
  );
}

/**
 * Rolls service-day state at 6:00 AM EAT (12:00 Ethiopian Local Time / morning / ንጋት, 03:00 UTC).
 *
 * What it does (idempotent per terminal/day):
 * - Finds trips whose local departure date is before the current service day's "today"
 *   (i.e. expired "today" trips after the 6:00 AM EAT rollover).
 * - Returns each expired trip's assigned vehicle to the reverse (parallel) terminal
 *   route queue: the same corridor with origin/destination swapped. If no reverse
 *   route exists, the vehicle is re-queued on its source route. A vehicle on
 *   MAINTENANCE stays on MAINTENANCE, and an active ASSIGNED row on the destination
 *   route is never overwritten.
 * - Marks those expired trips as DEPARTED so they are not reprocessed.
 *
 * Handoff routing is resolved by lib/rollover-handoff.ts, which holds an ordered
 * list of rules so new handoff policies can be added without changing this job.
 */
export async function runDailyRollover(db: Pool): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Compute current service day in Ethiopia local time (rollover at 6:00 AM EAT / 12:00 LT).
    const clock = await client.query<{ service_date: string }>(
      `WITH ${ETHIOPIA_SERVICE_DAY_CTE}
       SELECT service_date::text AS service_date
       FROM service_day`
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
    // (service day "today" = service_date). We only touch trips that are not cancelled.
    const expired = await client.query<ExpiredTripRow>(
      `SELECT t.trip_id, t.route_id, t.vehicle_id,
              r.destination_terminal_id
       FROM trip_schedules t
       JOIN routes r ON r.route_id = t.route_id
       WHERE t.vehicle_id IS NOT NULL
         AND t.status NOT IN ('CANCELLED', 'DEPARTED')
         AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date < $1::date
       FOR UPDATE OF t`,
      [serviceDate]
    );

    // Load the route graph so each expired vehicle can be handed off to the
    // reverse/parallel terminal route queue.
    const routeResult = await client.query<RouteRow>(
      `SELECT route_id, corridor_id, origin_terminal_id, destination_terminal_id
       FROM routes`
    );
    const routes: RolloverHandoffRoute[] = routeResult.rows.map((row) => ({
      routeId: row.route_id,
      corridorId: row.corridor_id,
      originTerminalId: row.origin_terminal_id,
      destinationTerminalId: row.destination_terminal_id,
    }));

    // Group by vehicle; if somehow multiple expired trips exist, process once.
    const vehiclesSeen = new Set<string>();
    for (const trip of expired.rows) {
      if (vehiclesSeen.has(trip.vehicle_id)) continue;
      vehiclesSeen.add(trip.vehicle_id);

      const sourceRouteId = trip.route_id;
      const handoffRoute = resolveRolloverHandoffRoute(sourceRouteId, routes);
      const targetRouteId = handoffRoute?.routeId ?? sourceRouteId;
      const movingRoutes = targetRouteId !== sourceRouteId;

      const sourceStatus = await getQueueStatusForUpdate(
        client,
        sourceRouteId,
        trip.vehicle_id
      );
      const targetStatus = movingRoutes
        ? await getQueueStatusForUpdate(client, targetRouteId, trip.vehicle_id)
        : sourceStatus;

      // Never auto-queue a vehicle that is under maintenance. If maintenance is
      // already recorded on the destination route, keep it there and only clear
      // the expired source assignment.
      if (sourceStatus === "MAINTENANCE" || targetStatus === "MAINTENANCE") {
        if (movingRoutes && sourceStatus !== "MAINTENANCE") {
          await releaseQueueRow(client, sourceRouteId, trip.vehicle_id);
        }
        continue;
      }

      let finalStatus: QueueStatus | null = sourceStatus;

      if (!movingRoutes) {
        if (sourceStatus !== "WAITING") {
          await appendWaitingAtEnd(client, sourceRouteId, trip.vehicle_id, sourceStatus);
          finalStatus = "WAITING";
        }
      } else {
        // Release the expired assignment from the source route queue.
        if (sourceStatus === "ASSIGNED" || sourceStatus === "WAITING") {
          await releaseQueueRow(client, sourceRouteId, trip.vehicle_id);
        }

        // Preserve an existing WAITING or active ASSIGNED row on the reverse
        // route; otherwise append the vehicle to the end of its waiting line.
        if (targetStatus !== "WAITING" && targetStatus !== "ASSIGNED") {
          await appendWaitingAtEnd(client, targetRouteId, trip.vehicle_id, targetStatus);
          finalStatus = "WAITING";
        } else {
          finalStatus = targetStatus;
        }
      }

      await writeAudit({
        client,
        terminalId: trip.destination_terminal_id,
        actorLabel: "System rollover",
        action: movingRoutes ? "ROLLOVER_QUEUE_TO_PARALLEL" : "ROLLOVER_QUEUE_RELEASE",
        entity: "vehicles",
        entityId: trip.vehicle_id,
        routeId: targetRouteId,
        before: { routeId: sourceRouteId, status: sourceStatus ?? "NONE" },
        after: { routeId: targetRouteId, status: finalStatus ?? "NONE", serviceDate },
        reason: movingRoutes
          ? "Rollover moved the expired trip's vehicle to the reverse/parallel terminal queue"
          : "Rollover returned the expired trip's vehicle to its route queue",
      });
    }

    // Mark expired trips as DEPARTED (they are past service day / completed by rollover).
    if (expired.rows.length > 0) {
      await client.query(
        `UPDATE trip_schedules t
         SET status = 'DEPARTED', updated_at = NOW()
         WHERE t.status NOT IN ('CANCELLED', 'DEPARTED')
           AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date < $1::date`,
        [serviceDate]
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
    console.error("Rollover failed:", error);
  } finally {
    client.release();
  }
}

export const runNoonRollover = runDailyRollover;
