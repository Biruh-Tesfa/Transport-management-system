import { NextResponse } from "next/server";
import crypto from "node:crypto";

export async function POST(request: Request) {
  const body = await request.json();
  const quantity = Number(body.quantity);
  const fare = Number(body.fareEtb);

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 4) {
    return NextResponse.json({ error:"Quantity must be between 1 and 4" }, { status:400 });
  }
  if (!Array.isArray(body.passengerNames) || body.passengerNames.length !== quantity || body.passengerNames.some((name: unknown) => typeof name !== "string" || !name.trim())) {
    return NextResponse.json({ error:"Every passenger full name is required" }, { status:400 });
  }
  if (!body.phone || !body.tripId) {
    return NextResponse.json({ error:"Trip and verified phone are required" }, { status:400 });
  }

  const lockSeconds = quantity > 0 && quantity <= 4 ? 300 : 180;
  const lockExpiresAt = new Date(Date.now() + lockSeconds * 1000).toISOString();
  const bookingId = crypto.randomUUID();

  return NextResponse.json({
    bookingId,
    status:"PENDING_PAYMENT",
    lockExpiresAt,
    totalEtb: quantity * fare,
    certificateCode: crypto.randomInt(100000,999999).toString(),
  }, { status:201 });
}
