import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const body = await request.json();
  const cbeReference = String(body.cbeReference || "");
  const amount = Number(body.amountEtb);
  const quantity = Number(body.quantity);
  const fare = Number(body.unitFareEtb);

  if (!cbeReference) {
    return NextResponse.json({ error:"CBE reference is required" }, { status:400 });
  }
  if (!Number.isFinite(amount) || !Number.isFinite(quantity) || !Number.isFinite(fare) || amount !== quantity * fare) {
    return NextResponse.json({ status:"AMOUNT_MISMATCH", cbeReference }, { status:422 });
  }

  return NextResponse.json({
    status:"PAID",
    cbeReference,
    certificateIssued:true,
  });
}
