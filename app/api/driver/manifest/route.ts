import { NextResponse } from "next/server";
import { getPostgresPool } from "@/lib/server/db";

export const dynamic = "force-dynamic";

type VehicleRow = {
  vehicle_id: string;
  plate_number: string;
  type: "BUS" | "MINIBUS";
  seat_capacity: number;
  mahberat_name: string;
  home_terminal_code: string | null;
};

type TripRow = {
  trip_id: string;
  route_code: string | null;
  route_name: string;
  is_today: boolean;
  launch_hour: number;
  launch_minute: number;
  fare_etb: string;
  total_seats: number;
  remaining_seats: number;
  status: string;
};

type BookingRow = {
  booking_id: string;
  trip_id: string;
  buyer_name: string;
  buyer_phone: string;
  ticket_quantity: number;
  total_etb: string;
  status: string;
  passenger_entry_id: string | null;
  full_name: string | null;
  boarded_status: string | null;
};

function periodLabel(hour: number): string {
  if (hour < 12) return "ጠዋት";
  if (hour < 18) return "ቀን";
  return "ማታ";
}

/**
 * GET /api/driver/manifest?plate=AA-3-91462
 *
 * Returns everything the driver of a vehicle needs for the current service day:
 * the vehicle, its departures (today and tomorrow), and every confirmed booking
 * on those departures with its passenger names and boarding state. Confirmed
 * bookings are "recorded at" the driver simply by belonging to a trip assigned
 * to their vehicle, so this works for any route.
 */
export async function GET(request: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "The PostgreSQL database is not configured." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const plate = (searchParams.get("plate") ?? "").trim();
  if (!plate) {
    return NextResponse.json({ error: "A vehicle plate number is required." }, { status: 400 });
  }

  try {
    const db = getPostgresPool();

    const vehicleResult = await db.query<VehicleRow>(
      `SELECT v.vehicle_id, v.plate_number, v.type, v.seat_capacity,
              m.name AS mahberat_name,
              ht.code AS home_terminal_code
       FROM vehicles v
       JOIN mahberats m ON m.mahberat_id = v.mahberat_id
       LEFT JOIN terminals ht ON ht.terminal_id = v.home_terminal_id
       WHERE UPPER(v.plate_number) = UPPER($1)
       LIMIT 1`,
      [plate]
    );
    if (vehicleResult.rowCount === 0) {
      return NextResponse.json(
        { error: "No vehicle with that plate number is registered." },
        { status: 404 }
      );
    }
    const vehicle = vehicleResult.rows[0];

    const tripsResult = await db.query<TripRow>(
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
              r.name AS route_name,
              (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date = (d.service_date + 1) AS is_today,
              EXTRACT(HOUR FROM t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::integer AS launch_hour,
              EXTRACT(MINUTE FROM t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::integer AS launch_minute,
              t.fare_etb,
              t.total_seats,
              t.remaining_seats,
              t.status
       FROM trip_schedules t
       JOIN routes r ON r.route_id = t.route_id
       CROSS JOIN service_day d
       WHERE t.vehicle_id = $1
         AND t.status <> 'CANCELLED'
         AND (t.departure_at AT TIME ZONE 'Africa/Addis_Ababa')::date
             IN (d.service_date + 1, d.service_date + 2)
       ORDER BY t.departure_at`,
      [vehicle.vehicle_id]
    );

    const tripIds = tripsResult.rows.map((trip) => trip.trip_id);
    let bookingRows: BookingRow[] = [];
    if (tripIds.length > 0) {
      const bookingsResult = await db.query<BookingRow>(
        `SELECT b.booking_id, b.trip_id, b.buyer_name, b.buyer_phone,
                b.ticket_quantity, b.total_etb, b.status,
                bp.passenger_entry_id, bp.full_name, bp.boarded_status
         FROM bookings b
         LEFT JOIN booking_passengers bp ON bp.booking_id = b.booking_id
         WHERE b.trip_id = ANY($1::uuid[])
           AND b.status IN ('PAID', 'PARTIALLY_BOARDED', 'BOARDED')
         ORDER BY b.created_at, bp.full_name`,
        [tripIds]
      );
      bookingRows = bookingsResult.rows;
    }

    const bookingsByTrip = new Map<string, BookingRow[]>();
    for (const row of bookingRows) {
      const list = bookingsByTrip.get(row.trip_id) ?? [];
      list.push(row);
      bookingsByTrip.set(row.trip_id, list);
    }

    const trips = tripsResult.rows.map((trip) => {
      const rows = bookingsByTrip.get(trip.trip_id) ?? [];
      const bookings = new Map<
        string,
        {
          bookingId: string;
          buyerName: string;
          buyerPhone: string;
          ticketQuantity: number;
          totalEtb: number;
          status: string;
          passengers: { passengerEntryId: string; fullName: string; phone: string; boarded: boolean }[];
          boardedCount: number;
          allBoarded: boolean;
        }
      >();

      for (const row of rows) {
        let booking = bookings.get(row.booking_id);
        if (!booking) {
          booking = {
            bookingId: row.booking_id,
            buyerName: row.buyer_name,
            buyerPhone: row.buyer_phone,
            ticketQuantity: row.ticket_quantity,
            totalEtb: Number(row.total_etb),
            status: row.status,
            passengers: [],
            boardedCount: 0,
            allBoarded: false,
          };
          bookings.set(row.booking_id, booking);
        }
        if (row.passenger_entry_id && row.full_name) {
          const boarded = row.boarded_status === "BOARDED";
          booking.passengers.push({
            passengerEntryId: row.passenger_entry_id,
            fullName: row.full_name,
            // booking_passengers has no phone column, so each passenger's contact
            // number is the booking's phone (the passenger who made the booking).
            phone: row.buyer_phone,
            boarded,
          });
          if (boarded) booking.boardedCount += 1;
        }
      }

      return {
        tripId: trip.trip_id,
        routeId: trip.route_code ?? "",
        routeName: trip.route_name,
        travelDay: (trip.is_today ? "today" : "tomorrow") as "today" | "tomorrow",
        launchHour: trip.launch_hour,
        launchMinute: trip.launch_minute,
        periodLabel: periodLabel(trip.launch_hour),
        fareEtb: Number(trip.fare_etb),
        totalSeats: trip.total_seats,
        remainingSeats: trip.remaining_seats,
        status: trip.status,
        bookings: Array.from(bookings.values()).map((booking) => ({
          ...booking,
          allBoarded:
            booking.passengers.length > 0 &&
            booking.boardedCount === booking.passengers.length,
        })),
      };
    });

    return NextResponse.json({
      vehicle: {
        vehicleId: vehicle.vehicle_id,
        plateNumber: vehicle.plate_number,
        type: vehicle.type,
        seatCapacity: vehicle.seat_capacity,
        mahberat: vehicle.mahberat_name,
        homeTerminalCode: vehicle.home_terminal_code,
      },
      trips,
    });
  } catch (error) {
    console.error("Could not load driver manifest.", error);
    return NextResponse.json(
      { error: "Could not load your manifest. Please try again." },
      { status: 500 }
    );
  }
}
