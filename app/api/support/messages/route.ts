import { NextResponse } from "next/server";
import { getPostgresPool } from "@/lib/server/db";
import { hashLookupCode } from "@/lib/server/support";

/**
 * POST /api/support/messages
 * Body: { code, body }
 * A passenger adds a follow-up message to their own complaint, found by code.
 */
export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = payload as Record<string, unknown>;
  const code = typeof b.code === "string" ? b.code.trim() : "";
  const message = typeof b.body === "string" ? b.body.trim() : "";
  if (!code || !message) {
    return NextResponse.json({ error: "code and body are required." }, { status: 400 });
  }
  if (message.length > 2000) {
    return NextResponse.json({ error: "Message is too long." }, { status: 400 });
  }

  const db = getPostgresPool();
  try {
    const threadResult = await db.query<{ thread_id: string; requester_name: string }>(
      `SELECT thread_id, requester_name FROM support_threads WHERE lookup_code_hash = $1`,
      [hashLookupCode(code)]
    );
    if (threadResult.rowCount === 0) {
      return NextResponse.json({ error: "No complaint matches that code." }, { status: 404 });
    }
    const { thread_id, requester_name } = threadResult.rows[0];

    await db.query(
      `INSERT INTO support_messages (thread_id, sender_role, sender_name, body)
       VALUES ($1, 'PASSENGER', $2, $3)`,
      [thread_id, requester_name, message]
    );
    await db.query(
      `UPDATE support_threads SET status = 'OPEN', updated_at = NOW() WHERE thread_id = $1`,
      [thread_id]
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Complaint reply failed:", error);
    return NextResponse.json({ error: "Could not send your message." }, { status: 500 });
  }
}
