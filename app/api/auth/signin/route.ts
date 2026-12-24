import { NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function POST(request: Request) {
  const { role, email, password } = await request.json();
  const table = role === "driver" ? "drivers" : role === "admin" ? "admins" : role === "super_admin" ? "super_admins" : null;
  if (!table) return NextResponse.json({ error: "invalid role" }, { status: 400 });

  const result = await pool.query(
    `SELECT id FROM ${table} WHERE email = $1 AND password = $2 AND is_active = true`,
    [email, password] // TODO: use hashed passwords in production
  );

  if (result.rowCount === 0) {
    return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  }

  const id = result.rows[0].id;
  const res = NextResponse.json({ ok: true, role, id });
  res.cookies.set("staff_session", JSON.stringify({ role, id }), { path: "/", httpOnly: true });
  return res;
}