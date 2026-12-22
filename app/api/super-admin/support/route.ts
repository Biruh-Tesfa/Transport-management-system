import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";

type SupportRow = {
  thread_id: string;
  subject: string;
  status: "OPEN" | "CLOSED";
  requester_name: string;
  requester_phone: string | null;
  created_at: string;
  updated_at: string;
  message_id: string | null;
  sender_role: string | null;
  sender_name: string | null;
  body: string | null;
  message_created_at: string | null;
};

type GroupedThread = {
  threadId: string;
  subject: string;
  status: "OPEN" | "CLOSED";
  requesterName: string;
  requesterPhone: string | null;
  createdAt: string;
  updatedAt: string;
  messages: Array<{
    messageId: string;
    senderRole: string;
    senderName: string;
    body: string;
    createdAt: string;
  }>;
};

function groupThreads(rows: SupportRow[]): GroupedThread[] {
  const byId = new Map<string, GroupedThread>();
  for (const row of rows) {
    let thread = byId.get(row.thread_id);
    if (!thread) {
      thread = {
        threadId: row.thread_id,
        subject: row.subject,
        status: row.status,
        requesterName: row.requester_name,
        requesterPhone: row.requester_phone,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        messages: [],
      };
      byId.set(row.thread_id, thread);
    }
    if (row.message_id && row.body) {
      thread.messages.push({
        messageId: row.message_id,
        senderRole: row.sender_role ?? "PASSENGER",
        senderName: row.sender_name ?? "",
        body: row.body,
        createdAt: row.message_created_at ?? row.created_at,
      });
    }
  }
  return [...byId.values()];
}

/**
 * GET /api/super-admin/support?terminalId=
 * Lists passenger complaints for the terminal with their full conversation.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const terminalId = searchParams.get("terminalId");
  if (!terminalId) {
    return NextResponse.json({ error: "terminalId is required." }, { status: 400 });
  }

  try {
    const db = getPostgresPool();
    const resolvedTerminalId = await resolveTerminalId(db, terminalId);
    if (!resolvedTerminalId) {
      return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
    }

    const result = await db.query<SupportRow>(
      `SELECT
         t.thread_id, t.subject, t.status, t.requester_name, t.requester_phone,
         t.created_at, t.updated_at,
         m.message_id, m.sender_role, m.sender_name, m.body, m.created_at AS message_created_at
       FROM support_threads t
       LEFT JOIN support_messages m ON m.thread_id = t.thread_id
       WHERE t.terminal_id = $1 AND t.requester_role = 'PASSENGER'
       ORDER BY t.updated_at DESC, m.created_at ASC`,
      [resolvedTerminalId]
    );

    return NextResponse.json({ threads: groupThreads(result.rows) });
  } catch (error) {
    console.error("Super-admin support read failed:", error);
    return NextResponse.json({ error: "Could not load passenger complaints." }, { status: 500 });
  }
}

async function resolveThreadForTerminal(threadId: string, terminalId: string) {
  const db = getPostgresPool();
  const resolvedTerminalId = await resolveTerminalId(db, terminalId);
  if (!resolvedTerminalId) return { db, error: "Terminal not found." as const };
  const check = await db.query<{ thread_id: string }>(
    `SELECT thread_id FROM support_threads WHERE thread_id = $1 AND terminal_id = $2`,
    [threadId, resolvedTerminalId]
  );
  if (check.rowCount === 0) return { db, error: "Complaint not found." as const };
  return { db, resolvedTerminalId, error: null };
}

/**
 * POST /api/super-admin/support
 * Body: { terminalId, threadId, actorLabel, body }
 * Super-admin replies to a passenger complaint.
 */
export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const b = payload as Record<string, unknown>;
  const terminalId = typeof b.terminalId === "string" ? b.terminalId.trim() : "";
  const threadId = typeof b.threadId === "string" ? b.threadId.trim() : "";
  const actorLabel = typeof b.actorLabel === "string" && b.actorLabel.trim() ? b.actorLabel.trim() : "Super admin";
  const message = typeof b.body === "string" ? b.body.trim() : "";

  if (!terminalId || !threadId || !message) {
    return NextResponse.json({ error: "terminalId, threadId and body are required." }, { status: 400 });
  }
  if (message.length > 2000) {
    return NextResponse.json({ error: "Message is too long." }, { status: 400 });
  }

  try {
    const { db, error } = await resolveThreadForTerminal(threadId, terminalId);
    if (error) {
      return NextResponse.json({ error }, { status: 404 });
    }
    await db.query(
      `INSERT INTO support_messages (thread_id, sender_role, sender_name, body)
       VALUES ($1, 'SUPER_ADMIN', $2, $3)`,
      [threadId, actorLabel, message]
    );
    await db.query(`UPDATE support_threads SET updated_at = NOW() WHERE thread_id = $1`, [threadId]);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("Super-admin support reply failed:", error);
    return NextResponse.json({ error: "Could not send the reply." }, { status: 500 });
  }
}

/**
 * PATCH /api/super-admin/support
 * Body: { terminalId, threadId, status: "OPEN" | "CLOSED" }
 * Lets the super-admin close or reopen a complaint.
 */
export async function PATCH(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const b = payload as Record<string, unknown>;
  const terminalId = typeof b.terminalId === "string" ? b.terminalId.trim() : "";
  const threadId = typeof b.threadId === "string" ? b.threadId.trim() : "";
  const status = b.status === "CLOSED" ? "CLOSED" : b.status === "OPEN" ? "OPEN" : "";

  if (!terminalId || !threadId || !status) {
    return NextResponse.json({ error: "terminalId, threadId and a valid status are required." }, { status: 400 });
  }

  try {
    const { db, error } = await resolveThreadForTerminal(threadId, terminalId);
    if (error) {
      return NextResponse.json({ error }, { status: 404 });
    }
    await db.query(
      `UPDATE support_threads SET status = $1, updated_at = NOW() WHERE thread_id = $2`,
      [status, threadId]
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Super-admin support status update failed:", error);
    return NextResponse.json({ error: "Could not update the complaint." }, { status: 500 });
  }
}
