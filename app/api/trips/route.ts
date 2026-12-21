import { NextResponse } from "next/server";
import { type TripSchedule, type VehicleType } from "@/lib/data";
import { getPostgresPool } from "@/lib/server/db";
import { loadCatalog } from "@/lib/server/catalog";
import { runNoonRollover } from "@/lib/server/rollover";

type TripRow = {
  trip_id: string;
  route_code: string | null;
  vehicle_id: string;
  plate_number: string;
  vehicle_type: VehicleType;
  seat_capacity: number;
  mahberat_name: string;
  travel_day: "today" | "tomorrow";
  launch_hour: number;
  launch_minute: number;
  period_label: string;
  fare_etb: string;
  total_seats: number;
  remaining_seats: number;
  status: TripSchedule["status"];
  delay_minutes: number | null;
  auto_assigned: boolean;
};

export async function GET(request: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "The PostgreSQL database is not configured." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const day = searchParams.get("day") ?? "today";
  const origin = (searchParams.get("origin") ?? "BAHIRDAR").toUpperCase();
  if (day !== "today" && day !== "tomorrow") {
    return NextResponse.json({ error: "Day must be today or tomorrow." }, { status: 400 });
  }

  try {
    const db = getPostgresPool();
    await runNoonRollover(db);

    // The database catalog is the source of truth for terminals and routes, so
    // newly added routes are served without any code change.
    const catalog = await loadCatalog(db);
    const originTerminal = catalog.terminals.find((terminal) => terminal.code === origin);
    if (!originTerminal) {
      return NextResponse.json({ error: "Unknown origin terminal." }, { status: 400 });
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
       SELECT t.trip_id,
              COALESCE(r.public_code, r.route_id::text) AS route_code,
              v.vehicle_id,
              v.plate_number,
              v.type AS vehicle_type,
              v.seat_capacity,
              $1::text AS travel_day,
              EXTRACT(HOUR FROM t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::integer AS launch_hour,
              EXTRACT(MINUTE FROM t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::integer AS launch_minute,
              CASE
                WHEN EXTRACT(HOUR FROM t.departure_at AT TIME ZONE 'Africa/Addis_Ababa') < 12 THEN 'ጠዋት'
                WHEN EXTRACT(HOUR FROM t.departure_at AT TIME ZONE 'Africa/Addis_Ababa') < 18 THEN 'ቀን'
                ELSE 'ማታ'
              END AS period_label,
              t.fare_etb,
              t.total_seats,
              t.remaining_seats,
              t.status,
              t.delay_minutes,
              t.auto_assigned,
              m.name AS mahberat_name
       FROM trip_schedules t
       JOIN routes r ON r.route_id = t.route_id
       JOIN terminals terminal ON terminal.terminal_id = r.origin_terminal_id
       JOIN vehicles v ON v.vehicle_id = t.vehicle_id
       JOIN mahberats m ON m.mahberat_id = v.mahberat_id
       CROSS JOIN service_day d
       WHERE terminal.code = $2
         AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date =
             d.service_date + 1 + CASE WHEN $1 = 'tomorrow' THEN 1 ELSE 0 END
         AND t.departure_at > NOW()
         AND t.status NOT IN ('CANCELLED', 'DEPARTED')
         AND t.vehicle_id IS NOT NULL
       ORDER BY t.departure_at`,
      [day, origin]
    );

    const trips = result.rows.map((trip) => ({
      tripId: trip.trip_id,
      routeId: trip.route_code ?? "",
      vehicleId: trip.vehicle_id,
      vehicle: {
        type: trip.vehicle_type,
        plateNumber: trip.plate_number,
        seatCapacity: trip.seat_capacity,
        mahberat: trip.mahberat_name,
      },
      travelDay: trip.travel_day,
      launchHour: trip.launch_hour,
      launchMinute: trip.launch_minute,
      periodLabel: trip.period_label,
      fareEtb: Number(trip.fare_etb),
      totalSeats: trip.total_seats,
      remainingSeats: trip.remaining_seats,
      status: trip.status,
      ...(trip.delay_minutes === null ? {} : { delayMinutes: trip.delay_minutes }),
      autoAssigned: trip.auto_assigned,
    }));

    return NextResponse.json({
      terminal: originTerminal.name,
      travelDay: day,
      trips,
      routes: catalog.routes.filter((route) => route.originTerminalId === origin),
    });
  } catch (error) {
    console.error("Could not load departures from PostgreSQL.", error);
    return NextResponse.json(
      { error: "Could not load departures. Please try again." },
      { status: 500 }
    );
  }
}
