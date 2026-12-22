import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";
import { generateLookupCode, hashLookupCode } from "@/lib/server/support";

type ThreadRow = {
  thread_id: string;
  subject: string;
  status: "OPEN" | "CLOSED";
  requester_name: string;
  created_at: string;
  updated_at: string;
  message_id: string | null;
  sender_role: string | null;
  sender_name: string | null;
  body: string | null;
  message_created_at: string | null;
};

/**
 * POST /api/support/threads
 * Body: { terminalId, requesterName, requesterPhone?, subject, message }
 * Creates a passenger complaint and returns its lookup code.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const terminalId = typeof b.terminalId === "string" ? b.terminalId.trim() : "";
  const requesterName = typeof b.requesterName === "string" ? b.requesterName.trim() : "";
  const requesterPhone = typeof b.requesterPhone === "string" ? b.requesterPhone.trim() : "";
  const subject = typeof b.subject === "string" ? b.subject.trim() : "";
  const message = typeof b.message === "string" ? b.message.trim() : "";

  if (!terminalId || !requesterName || !subject || !message) {
    return NextResponse.json(
      { error: "terminalId, requesterName, subject and message are required." },
      { status: 400 }
    );
  }
  if (subject.length > 120 || message.length > 2000) {
    return NextResponse.json({ error: "Subject or message is too long." }, { status: 400 });
  }

  const db = getPostgresPool();
  const resolvedTerminalId = await resolveTerminalId(db, terminalId);
  if (!resolvedTerminalId) {
    return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
  }

  const lookupCode = generateLookupCode();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const threadResult = await client.query<{ thread_id: string }>(
      `INSERT INTO support_threads
         (terminal_id, requester_role, requester_name, requester_phone, lookup_code_hash, subject)
       VALUES ($1, 'PASSENGER', $2, $3, $4, $5)
       RETURNING thread_id`,
      [resolvedTerminalId, requesterName, requesterPhone || null, hashLookupCode(lookupCode), subject]
    );
    const threadId = threadResult.rows[0].thread_id;
    await client.query(
      `INSERT INTO support_messages (thread_id, sender_role, sender_name, body)
       VALUES ($1, 'PASSENGER', $2, $3)`,
      [threadId, requesterName, message]
    );
    await client.query("COMMIT");
    return NextResponse.json({ threadId, lookupCode }, { status: 201 });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Create complaint failed:", error);
    return NextResponse.json({ error: "Could not send your complaint." }, { status: 500 });
  } finally {
    client.release();
  }
}

/**
 * GET /api/support/threads?code=CMP-XXXXXXXX
 * Passenger reopens their own complaint with the lookup code.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  if (!code) {
    return NextResponse.json({ error: "code is required." }, { status: 400 });
  }

  const db = getPostgresPool();
  try {
    const result = await db.query<ThreadRow>(
      `SELECT
         t.thread_id, t.subject, t.status, t.requester_name, t.created_at, t.updated_at,
         m.message_id, m.sender_role, m.sender_name, m.body, m.created_at AS message_created_at
       FROM support_threads t
       JOIN support_messages m ON m.thread_id = t.thread_id
       WHERE t.lookup_code_hash = $1
       ORDER BY m.created_at ASC`,
      [hashLookupCode(code)]
    );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: "No complaint matches that code." }, { status: 404 });
    }

    const first = result.rows[0];
    return NextResponse.json({
      thread: {
        threadId: first.thread_id,
        subject: first.subject,
        status: first.status,
        requesterName: first.requester_name,
        createdAt: first.created_at,
        updatedAt: first.updated_at,
        messages: result.rows.map((row) => ({
          messageId: row.message_id,
          senderRole: row.sender_role,
          senderName: row.sender_name,
          body: row.body,
          createdAt: row.message_created_at,
        })),
      },
    });
  } catch (error) {
    console.error("Complaint lookup failed:", error);
    return NextResponse.json({ error: "Could not load the complaint." }, { status: 500 });
  }
}
