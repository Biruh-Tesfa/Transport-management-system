import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const body = await request.json();
  const checkIns = Array.isArray(body.checkIns) ? body.checkIns : [];

  if (checkIns.length === 0) {
    return NextResponse.json({ error:"No check-ins provided" }, { status:400 });
  }

  const accepted = checkIns.map((entry: { passengerEntryId?: string; checkedInAt?: string; deviceId?: string }) => ({
    passengerEntryId: entry.passengerEntryId,
    checkedInAt: entry.checkedInAt,
    deviceId: entry.deviceId,
    conflict:"NONE",
  }));

  return NextResponse.json({ accepted, conflicts:[], syncedAt:new Date().toISOString() });
}
