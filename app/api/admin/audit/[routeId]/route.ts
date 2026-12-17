import { NextResponse } from "next/server";
import { getPostgresPool, resolveRouteId } from "@/lib/server/db";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ routeId: string }> }
) {
  const { routeId } = await params;
  const db = getPostgresPool();
  const resolvedRouteId = await resolveRouteId(db, routeId);
  if (!resolvedRouteId) {
    return NextResponse.json({ error: "Route not found." }, { status: 404 });
  }

  const route = await db.query<{ origin_terminal_id: string }>(
    `SELECT origin_terminal_id FROM routes WHERE route_id = $1`,
    [resolvedRouteId]
  );
  if (route.rowCount === 0) {
    return NextResponse.json({ error: "Route not found." }, { status: 404 });
  }

  const result = await db.query(
    `SELECT audit_id, actor_label, action, entity, entity_id, reason, created_at
     FROM audit_logs
     WHERE terminal_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [route.rows[0].origin_terminal_id]
  );
  return NextResponse.json({ audit: result.rows });
}
