import { NextResponse } from "next/server";
import { getPostgresPool, resolveTerminalId } from "@/lib/server/db";

/**
 * GET /api/super-admin/audit?terminalId=&days=2
 *
 * Returns the audit trail for one terminal, bucketed into today and yesterday
 * (Africa/Addis_Ababa calendar days) and tagged with the route it belongs to,
 * so the dashboard can partition activity per route.
 */

type AuditRow = {
  audit_id: string;
  actor_label: string;
  action: string;
  entity: string | null;
  entity_id: string | null;
  reason: string | null;
  created_at: string;
  day_bucket: "today" | "yesterday";
  route_ref: string | null;
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const terminalId = searchParams.get("terminalId");
  const daysRaw = Number(searchParams.get("days") ?? "2");
  const days = Number.isFinite(daysRaw) && daysRaw >= 1 && daysRaw <= 31 ? Math.floor(daysRaw) : 2;

  if (!terminalId) {
    return NextResponse.json({ error: "terminalId is required." }, { status: 400 });
  }

  try {
    const db = getPostgresPool();
    const resolvedTerminalId = await resolveTerminalId(db, terminalId);
    if (!resolvedTerminalId) {
      return NextResponse.json({ error: "Terminal not found." }, { status: 404 });
    }

    const result = await db.query<AuditRow>(
      `WITH local_clock AS (
         SELECT (NOW() AT TIME ZONE 'Africa/Addis_Ababa')::date AS today
       )
       SELECT
         a.audit_id,
         a.actor_label,
         a.action,
         a.entity,
         a.entity_id,
         a.reason,
         a.created_at,
         CASE
           WHEN (a.created_at AT TIME ZONE 'Africa/Addis_Ababa')::date = c.today THEN 'today'
           ELSE 'yesterday'
         END AS day_bucket,
         COALESCE(r.public_code, a.route_id::text) AS route_ref
       FROM audit_logs a
       CROSS JOIN local_clock c
       LEFT JOIN routes r ON r.route_id = a.route_id
       WHERE a.terminal_id = $1
         AND (a.created_at AT TIME ZONE 'Africa/Addis_Ababa')::date >= c.today - ($2 - 1)
       ORDER BY a.created_at DESC
       LIMIT 200`,
      [resolvedTerminalId, days]
    );

    return NextResponse.json({ audit: result.rows });
  } catch (error) {
    console.error("Super-admin audit read failed:", error);
    return NextResponse.json({ error: "Could not load the terminal audit log." }, { status: 500 });
  }
}
