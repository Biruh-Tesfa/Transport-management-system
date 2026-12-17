import { NextResponse } from "next/server";
import { getPostgresPool } from "@/lib/server/db";

/**
 * GET /api/bookings/:bookingId/status
 *
 * Polled by the confirmation page every 3 seconds while waiting for the
 * Payo webhook to arrive. Returns just the booking status so the page
 * can transition from "loading" → "approved" / "pending" / "rejected".
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  const { bookingId } = await params;

  if (!bookingId || typeof bookingId !== "string") {
    return NextResponse.json({ error: "bookingId is required." }, { status: 400 });
  }

  const db = getPostgresPool();

  try {
    const result = await db.query<{ status: string }>(
      `SELECT status FROM bookings WHERE booking_id = $1`,
      [bookingId]
    );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    return NextResponse.json({ bookingId, status: result.rows[0].status });
  } catch (error) {
    console.error("Could not fetch booking status.", error);
    return NextResponse.json(
      { error: "Could not fetch booking status." },
      { status: 500 }
    );
  }
}
