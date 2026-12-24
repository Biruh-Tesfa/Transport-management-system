import { NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function POST(request: Request) {
  const body = await request.json();
  const role = (body.role || "").trim();
  const email = (body.email || "").trim();
  const password = (body.password || "").trim();
  const terminal = (body.terminal || "").trim();
  const from_location = (body.from_location || "").trim();
  const to_location = (body.to_location || "").trim();
  const plate_number = (body.plate_number || "").trim();

  const table = role === "driver" ? "drivers" : role === "admin" ? "admins" : role === "super_admin" ? "super_admins" : null;
  if (!table) return NextResponse.json({ error: "invalid role" }, { status: 400 });

  let query = "";
  const params: unknown[] = [];
  if (role === "driver") {
    query = `SELECT id FROM drivers WHERE plate_number = $1 AND is_active = true`;
    params.push(plate_number);
  } else if (role === "admin") {
    query = `SELECT id FROM admins WHERE email = $1 AND password = $2 AND is_active = true AND from_location = $3 AND to_location = $4`;
    params.push(email, password, from_location, to_location);
  } else {
    query = `SELECT id FROM super_admins WHERE email = $1 AND password = $2 AND is_active = true AND terminal = $3`;
    params.push(email, password, terminal);
  }

  const result = await pool.query(query, params); // TODO: hashed passwords in production
  if (result.rowCount === 0) return NextResponse.json({ error: "invalid credentials" }, { status: 401 });

  const id = result.rows[0].id;
  const res = NextResponse.json({ ok: true, role, id });
  res.cookies.set("staff_session", JSON.stringify({ role, id }), { path: "/", httpOnly: true });
  return res;
}