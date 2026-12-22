import { NextResponse } from "next/server";
import { getPostgresPool } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";

/**
 * POST /api/driver/board
 * Body: { plate, bookingId, actorLabel? }
 *
 * Manual verification by the driver when the passenger arrives at the station:
 * marks every passenger on the booking as BOARDED. The booking must belong to a
 * departure assigned to the given vehicle plate, so a driver can only board
 * their own manifest.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const plate = typeof b.plate === "string" ? b.plate.trim() : "";
  const bookingId = typeof b.bookingId === "string" ? b.bookingId.trim() : "";
  const actorLabel =
    typeof b.actorLabel === "string" && b.actorLabel.trim() ? b.actorLabel.trim() : "Driver";

  if (!plate || !bookingId) {
    return NextResponse.json({ error: "plate and bookingId are required." }, { status: 400 });
  }

  const db = getPostgresPool();
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    const bookingResult = await client.query<{
      booking_id: string;
      status: string;
      origin_terminal_id: string;
      route_id: string;
    }>(
      `SELECT b.booking_id, b.status, r.origin_terminal_id, r.route_id
       FROM bookings b
       JOIN trip_schedules t ON t.trip_id = b.trip_id
       JOIN vehicles v ON v.vehicle_id = t.vehicle_id
       JOIN routes r ON r.route_id = t.route_id
       WHERE b.booking_id = $1
         AND UPPER(v.plate_number) = UPPER($2)
       FOR UPDATE OF b`,
      [bookingId, plate]
    );
    if (bookingResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "This booking is not on your manifest." },
        { status: 404 }
      );
    }
    const booking = bookingResult.rows[0];
    if (["CANCELLED", "EXPIRED", "REFUNDED"].includes(booking.status)) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "This booking is no longer valid." },
        { status: 409 }
      );
    }

    await client.query(
      `UPDATE booking_passengers
       SET boarded_status = 'BOARDED', checked_in_at = NOW()
       WHERE booking_id = $1 AND boarded_status <> 'BOARDED'`,
      [bookingId]
    );
    await client.query(
      `UPDATE bookings SET status = 'BOARDED', updated_at = NOW() WHERE booking_id = $1`,
      [bookingId]
    );

    await writeAudit({
      client,
      terminalId: booking.origin_terminal_id,
      actorLabel,
      action: "DRIVER_BOARD_BOOKING",
      entity: "bookings",
      entityId: bookingId,
      routeId: booking.route_id,
      after: { plate, status: "BOARDED" },
      reason: "Driver verified and boarded the booking at the station",
    });

    await client.query("COMMIT");
    return NextResponse.json({ ok: true, bookingId, status: "BOARDED" });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Driver board: rollback failed.", rollbackError);
    }
    console.error("Driver board failed.", error);
    return NextResponse.json(
      { error: "Could not verify this booking. Please try again." },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
