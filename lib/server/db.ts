import "server-only";
import { Pool } from "pg";

const globalForPostgres = globalThis as typeof globalThis & {
  postgresPool?: Pool;
};

export function getPostgresPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (!globalForPostgres.postgresPool) {
    // Neon and other hosted PostgreSQL providers require SSL.
    const needsSsl =
      /sslmode=require/i.test(connectionString) ||
      /neon\.tech/i.test(connectionString) ||
      !/localhost|127\.0\.0\.1/i.test(connectionString);

    globalForPostgres.postgresPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
    globalForPostgres.postgresPool.on("error", (error) => {
      console.error("Unexpected idle PostgreSQL client error.", error);
    });
  }

  return globalForPostgres.postgresPool;
}

export async function resolveRouteId(
  db: ReturnType<typeof getPostgresPool>,
  route: string
): Promise<string | null> {
  try {
    const result = await db.query<{ route_id: string }>(
      `SELECT route_id FROM routes
       WHERE route_id::text = $1 OR public_code = $1
       LIMIT 1`,
      [route]
    );
    return result.rows[0]?.route_id ?? null;
  } catch {
    // Fallback if public_code column doesn't exist (old schema).
    const result = await db.query<{ route_id: string }>(
      `SELECT route_id FROM routes
       WHERE route_id::text = $1
       LIMIT 1`,
      [route]
    );
    return result.rows[0]?.route_id ?? null;
  }
}

export async function resolveTerminalId(
  db: ReturnType<typeof getPostgresPool>,
  terminal: string
): Promise<string | null> {
  const result = await db.query<{ terminal_id: string }>(
    `SELECT terminal_id FROM terminals
     WHERE terminal_id::text = $1 OR code = $1
     LIMIT 1`,
    [terminal]
  );
  return result.rows[0]?.terminal_id ?? null;
}
