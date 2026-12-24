import { NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function POST(request: Request) {
  const body = await request.json();
  const { role, email, password } = body;
  const table = role === "driver" ? "drivers" : role === "admin" ? "admins" : role === "super_admin" ? "super_admins" : null;
  if (!table) return NextResponse.json({ error: "invalid role" }, { status: 400 });

  let query = `SELECT id FROM ${table} WHERE email = $1 AND password = $2 AND is_active = true`;
  const params: unknown[] = [email, password];
  if (role === "super_admin") { query += " AND terminal = $3"; params.push(body.terminal); }
  if (role === "admin") { query += " AND from_location = $3 AND to_location = $4"; params.push(body.from_location, body.to_location); }
  if (role === "driver") { query += " AND plate_number = $3"; params.push(body.plate_number); }

  const result = await pool.query(query, params); // TODO: hashed passwords in production
  if (result.rowCount === 0) return NextResponse.json({ error: "invalid credentials" }, { status: 401 });

  const id = result.rows[0].id;
  const res = NextResponse.json({ ok: true, role, id });
  res.cookies.set("staff_session", JSON.stringify({ role, id }), { path: "/", httpOnly: true });
  return res;
}