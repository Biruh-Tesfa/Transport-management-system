import { NextResponse } from "next/server";
import { getPostgresPool } from "@/lib/server/db";
import { loadCatalog, seedCatalog } from "@/lib/server/catalog";

export const dynamic = "force-dynamic";

/**
 * GET /api/routes
 *
 * Returns the active terminals and routes. The database is the source of truth;
 * seed data is returned when the database is not configured or not reachable, so
 * newly added routes appear everywhere without a code change.
 */
export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(seedCatalog());
  }

  try {
    const catalog = await loadCatalog(getPostgresPool());
    return NextResponse.json(catalog);
  } catch (error) {
    console.error("Could not load the route catalog.", error);
    return NextResponse.json(seedCatalog());
  }
}
