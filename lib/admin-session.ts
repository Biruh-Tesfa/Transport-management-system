import {
  getRoute,
  getRouteBetweenTerminals,
  type TerminalId,
} from "@/lib/data";

export const ADMIN_SESSION_KEY = "menaheriya-demo-admin";

const listeners = new Set<() => void>();

export interface DemoAdminSession {
  username: string;
  originTerminalId: TerminalId;
  destinationTerminalId: TerminalId;
  routeId: string;
}

export const DEMO_ADMIN_ORIGINS: { id: TerminalId; label: string }[] = [
  { id: "BAHIRDAR", label: "Bahirdar" },
  { id: "GONDAR", label: "Gondar (Gonder)" },
];

export function createDemoAdminSession(
  username: string,
  originTerminalId: TerminalId,
  destinationTerminalId: TerminalId
): DemoAdminSession | null {
  const route = getRouteBetweenTerminals(originTerminalId, destinationTerminalId);
  if (!route || !username.trim()) return null;

  return {
    username: username.trim(),
    originTerminalId,
    destinationTerminalId,
    routeId: route.routeId,
  };
}

export function parseDemoAdminSession(stored: string | null): DemoAdminSession | null {
  if (!stored) return null;
  try {
    const value: unknown = JSON.parse(stored);
    if (!value || typeof value !== "object") return null;

    const session = value as Partial<DemoAdminSession>;
    const route = typeof session.routeId === "string" ? getRoute(session.routeId) : undefined;
    if (
      typeof session.username !== "string" ||
      !session.username.trim() ||
      !route ||
      route.originTerminalId !== session.originTerminalId ||
      route.destinationTerminalId !== session.destinationTerminalId
    ) {
      return null;
    }

    return session as DemoAdminSession;
  } catch {
    return null;
  }
}

export function saveDemoAdminSession(session: DemoAdminSession) {
  sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  listeners.forEach((listener) => listener());
}

export function clearDemoAdminSession() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  listeners.forEach((listener) => listener());
}

export function subscribeToDemoAdminSession(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDemoAdminSessionSnapshot() {
  return typeof window === "undefined"
    ? null
    : window.sessionStorage.getItem(ADMIN_SESSION_KEY);
}

export function getDemoAdminSessionServerSnapshot() {
  return null;
}
