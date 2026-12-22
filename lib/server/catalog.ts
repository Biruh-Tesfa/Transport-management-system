import "server-only";
import type { Pool } from "pg";
import { ALL_ROUTES, TERMINAL_NAMES, normalizeTerminalName, type Route } from "@/lib/data";

export type CatalogTerminal = {
  code: string;
  name: string;
  nameAm: string;
  city: string | null;
  region: string | null;
};

export type RouteCatalog = {
  terminals: CatalogTerminal[];
  routes: Route[];
  source: "database" | "seed";
};

// The database stores terminal names in English only. The seed catalog supplies
// Amharic display names for the terminals that ship with the app; any terminal
// added to the database later simply falls back to its database name, so new
// routes work without code changes.
const AMHARIC_BY_TERMINAL: Record<string, string> = (() => {
  const map: Record<string, string> = { BAHIRDAR: "ባህር ዳር", GONDAR: "ጎንደር" };
  for (const route of ALL_ROUTES) {
    if (route.destinationAm) map[route.destinationTerminalId] = route.destinationAm;
  }
  return map;
})();

function amharicName(code: string, fallback: string): string {
  return AMHARIC_BY_TERMINAL[code] ?? fallback;
}

/** Catalog built from the in-code seed data, used when the database is absent. */
export function seedCatalog(): RouteCatalog {
  const codes = new Set<string>();
  for (const route of ALL_ROUTES) {
    codes.add(route.originTerminalId);
    codes.add(route.destinationTerminalId);
  }

  const terminals: CatalogTerminal[] = Array.from(codes)
    .map((code) => ({
      code,
      name: TERMINAL_NAMES[code] ?? code,
      nameAm: amharicName(code, TERMINAL_NAMES[code] ?? code),
      city: null,
      region: null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { terminals, routes: ALL_ROUTES.map((route) => ({ ...route })), source: "seed" };
}

type TerminalRow = { code: string; name: string; city: string; region: string };

type RouteRow = {
  route_ref: string;
  corridor_code: string | null;
  origin_code: string;
  origin_name: string;
  destination_code: string;
  destination_name: string;
  distance_km: string;
  bus_fare: string;
  minibus_fare: string;
};

/**
 * Loads the active terminal and route catalog from PostgreSQL. The database is
 * the source of truth, so adding a terminal/route row makes the route usable
 * across every feature without any code change. Falls back to seed data when the
 * database is unavailable or not yet seeded.
 */
export async function loadCatalog(db: Pool): Promise<RouteCatalog> {
  try {
    const [terminalResult, routeResult] = await Promise.all([
      db.query<TerminalRow>(
        `SELECT code, name, city, region FROM terminals WHERE is_active ORDER BY name`
      ),
      db.query<RouteRow>(
        `SELECT COALESCE(r.public_code, r.route_id::text) AS route_ref,
                c.code AS corridor_code,
                o.code AS origin_code, o.name AS origin_name,
                d.code AS destination_code, d.name AS destination_name,
                r.distance_km,
                r.default_fare_bus_etb AS bus_fare,
                r.default_fare_minibus_etb AS minibus_fare
         FROM routes r
         JOIN corridors c ON c.corridor_id = r.corridor_id
         JOIN terminals o ON o.terminal_id = r.origin_terminal_id
         JOIN terminals d ON d.terminal_id = r.destination_terminal_id
         WHERE r.is_active
         ORDER BY o.name, d.name`
      ),
    ]);

    if ((terminalResult.rowCount ?? 0) === 0 || (routeResult.rowCount ?? 0) === 0) {
      return seedCatalog();
    }

    const terminals: CatalogTerminal[] = terminalResult.rows.map((row) => {
      const name = normalizeTerminalName(row.name);
      return {
        code: row.code,
        name,
        nameAm: amharicName(row.code, name),
        city: row.city,
        region: row.region,
      };
    });

    const routes: Route[] = routeResult.rows.map((row) => {
      const originName = normalizeTerminalName(row.origin_name);
      const destinationName = normalizeTerminalName(row.destination_name);
      return {
        routeId: row.route_ref,
        corridorId: row.corridor_code ?? "",
        originTerminalId: row.origin_code,
        destinationTerminalId: row.destination_code,
        name: `${originName} → ${destinationName}`,
        destination: destinationName,
        destinationAm: amharicName(row.destination_code, destinationName),
        distanceKm: Number(row.distance_km),
        defaultFareBus: Number(row.bus_fare),
        defaultFareMinibus: Number(row.minibus_fare),
      };
    });

    return { terminals, routes, source: "database" };
  } catch (error) {
    console.error("Could not load the route catalog; using seed data.", error);
    return seedCatalog();
  }
}
