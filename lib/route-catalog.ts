"use client";

import { useSyncExternalStore } from "react";
import { ALL_ROUTES, TERMINAL_NAMES, normalizeTerminalName, type Route } from "@/lib/data";

export type CatalogTerminal = {
  code: string;
  name: string;
  nameAm: string;
};

export type RouteCatalogState = {
  terminals: CatalogTerminal[];
  routes: Route[];
  loaded: boolean;
};

const AMHARIC_BY_TERMINAL: Record<string, string> = (() => {
  const map: Record<string, string> = { BAHIRDAR: "ባህር ዳር", GONDAR: "ጎንደር" };
  for (const route of ALL_ROUTES) {
    if (route.destinationAm) map[route.destinationTerminalId] = route.destinationAm;
  }
  return map;
})();

const SEED_TERMINALS: CatalogTerminal[] = (() => {
  const codes = new Set<string>();
  for (const route of ALL_ROUTES) {
    codes.add(route.originTerminalId);
    codes.add(route.destinationTerminalId);
  }
  return Array.from(codes)
    .map((code) => ({
      code,
      name: TERMINAL_NAMES[code] ?? code,
      nameAm: AMHARIC_BY_TERMINAL[code] ?? TERMINAL_NAMES[code] ?? code,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
})();

// The catalog starts from the seed data so the UI renders immediately, then is
// replaced by the database catalog once /api/routes responds. This keeps every
// feature working offline while the database stays the source of truth online.
let state: RouteCatalogState = {
  terminals: SEED_TERMINALS,
  routes: ALL_ROUTES.map((route) => ({ ...route })),
  loaded: false,
};
const listeners = new Set<() => void>();
let started = false;

function emit() {
  listeners.forEach((listener) => listener());
}

function parseTerminal(value: unknown): CatalogTerminal | null {
  if (!value || typeof value !== "object") return null;
  const terminal = value as Partial<CatalogTerminal>;
  if (typeof terminal.code !== "string" || !terminal.code) return null;
  if (typeof terminal.name !== "string" || !terminal.name) return null;
  const nameAm = typeof terminal.nameAm === "string" && terminal.nameAm ? terminal.nameAm : terminal.name;
  return { code: terminal.code, name: normalizeTerminalName(terminal.name), nameAm };
}

function parseRoute(value: unknown): Route | null {
  if (!value || typeof value !== "object") return null;
  const route = value as Partial<Route>;
  if (typeof route.routeId !== "string" || !route.routeId) return null;
  if (typeof route.originTerminalId !== "string" || typeof route.destinationTerminalId !== "string") {
    return null;
  }
  return {
    routeId: route.routeId,
    corridorId: typeof route.corridorId === "string" ? route.corridorId : "",
    originTerminalId: route.originTerminalId,
    destinationTerminalId: route.destinationTerminalId,
    name: typeof route.name === "string" && route.name ? normalizeTerminalName(route.name) : route.routeId,
    destination: typeof route.destination === "string" ? normalizeTerminalName(route.destination) : route.destinationTerminalId,
    destinationAm:
      typeof route.destinationAm === "string" && route.destinationAm
        ? route.destinationAm
        : typeof route.destination === "string"
        ? route.destination
        : route.destinationTerminalId,
    distanceKm: typeof route.distanceKm === "number" ? route.distanceKm : 0,
    defaultFareBus: typeof route.defaultFareBus === "number" ? route.defaultFareBus : 0,
    defaultFareMinibus: typeof route.defaultFareMinibus === "number" ? route.defaultFareMinibus : 0,
  };
}

async function fetchCatalog(): Promise<void> {
  try {
    const response = await fetch("/api/routes", { cache: "no-store" });
    if (!response.ok) return;

    const body: unknown = await response.json();
    if (!body || typeof body !== "object") return;

    const raw = body as { terminals?: unknown; routes?: unknown };
    const terminals = Array.isArray(raw.terminals)
      ? raw.terminals.map(parseTerminal).filter((terminal): terminal is CatalogTerminal => terminal !== null)
      : [];
    const routes = Array.isArray(raw.routes)
      ? raw.routes.map(parseRoute).filter((route): route is Route => route !== null)
      : [];

    if (routes.length === 0) return;
    state = {
      terminals: terminals.length > 0 ? terminals : SEED_TERMINALS,
      routes,
      loaded: true,
    };
    emit();
  } catch {
    // Keep the seed catalog when the catalog endpoint is unreachable.
  }
}

/** Loads the database catalog once per session. Safe to call repeatedly. */
export function ensureRouteCatalogLoaded(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void fetchCatalog();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  ensureRouteCatalogLoaded();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): RouteCatalogState {
  return state;
}

function getServerSnapshot(): RouteCatalogState {
  return state;
}

/** Reactive catalog state. Components re-render when the database catalog arrives. */
export function useRouteCatalog(): RouteCatalogState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

// Helpers read the current module state. Call useRouteCatalog() in the same
// component so it re-renders after the catalog loads.
export function catalogRoutes(): Route[] {
  return state.routes;
}

export function catalogTerminals(): CatalogTerminal[] {
  return state.terminals;
}

export function catalogGetRoute(routeId: string): Route | undefined {
  return state.routes.find((route) => route.routeId === routeId);
}

export function catalogTerminalName(code: string): string {
  return (
    state.terminals.find((terminal) => terminal.code === code)?.name ??
    TERMINAL_NAMES[code] ??
    code
  );
}

export function catalogTerminalNameAm(code: string): string {
  return (
    state.terminals.find((terminal) => terminal.code === code)?.nameAm ??
    AMHARIC_BY_TERMINAL[code] ??
    catalogTerminalName(code)
  );
}

/** Terminals that are the origin of at least one active route. */
export function catalogOriginTerminals(): CatalogTerminal[] {
  const originCodes = new Set(state.routes.map((route) => route.originTerminalId));
  return state.terminals.filter((terminal) => originCodes.has(terminal.code));
}

export function catalogRoutesForOrigin(originCode: string): Route[] {
  return state.routes.filter((route) => route.originTerminalId === originCode);
}

/** True once the database catalog has replaced the seed catalog. */
export function catalogLoaded(): boolean {
  return state.loaded;
}

export function catalogHasTerminal(code: string): boolean {
  return state.terminals.some((terminal) => terminal.code === code);
}

/** Route between two terminals, in the given direction. */
export function catalogGetRouteBetween(originCode: string, destinationCode: string): Route | undefined {
  return state.routes.find(
    (route) =>
      route.originTerminalId === originCode &&
      route.destinationTerminalId === destinationCode
  );
}

/** Origins that have at least one destination, labelled with the terminal name. */
export function catalogAdminOrigins(): { id: string; label: string }[] {
  return catalogOriginTerminals().map((terminal) => ({
    id: terminal.code,
    label: terminal.name,
  }));
}
