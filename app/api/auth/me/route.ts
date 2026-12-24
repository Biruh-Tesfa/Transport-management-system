import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function GET() {
  const c = await cookies();
  const raw = c.get("staff_session")?.value;
  if (!raw) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const session = JSON.parse(raw) as { role: string; id: number };
  const table = session.role === "driver" ? "drivers" : session.role === "admin" ? "admins" : "super_admins";
  const result = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [session.id]);
  if (result.rowCount === 0) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ role: session.role, user: { ...result.rows[0], password: undefined } });
}