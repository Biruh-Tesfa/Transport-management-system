"use client";

import { useMemo, useSyncExternalStore } from "react";
import { catalogHasTerminal, catalogLoaded } from "@/lib/route-catalog";

const SESSION_KEY = "menaheriya-demo-super-admin";
const listeners = new Set<() => void>();

export type DemoSuperAdminSession = {
  username: string;
  terminalId: string;
};

export function saveDemoSuperAdminSession(session: DemoSuperAdminSession) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  listeners.forEach((listener) => listener());
}

export function parseDemoSuperAdminSession(raw: string | null): DemoSuperAdminSession | null {
  if (!raw) return null;

  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const session = value as Partial<DemoSuperAdminSession>;
    if (
      typeof session.username !== "string" ||
      !session.username.trim() ||
      typeof session.terminalId !== "string" ||
      !session.terminalId
    ) {
      return null;
    }
    // Accept known terminals, or any terminal while the catalog is still loading
    // so super-admins of newly added terminals stay signed in.
    if (catalogLoaded() && !catalogHasTerminal(session.terminalId)) {
      return null;
    }
    return { username: session.username, terminalId: session.terminalId };
  } catch {
    return null;
  }
}

export function clearDemoSuperAdminSession() {
  sessionStorage.removeItem(SESSION_KEY);
  listeners.forEach((listener) => listener());
}

export function subscribeToDemoSuperAdminSession(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDemoSuperAdminSessionSnapshot() {
  return typeof window === "undefined"
    ? null
    : window.sessionStorage.getItem(SESSION_KEY);
}

export function getDemoSuperAdminSessionServerSnapshot() {
  return null;
}

export function useDemoSuperAdminSession() {
  const snapshot = useSyncExternalStore(
    subscribeToDemoSuperAdminSession,
    getDemoSuperAdminSessionSnapshot,
    getDemoSuperAdminSessionServerSnapshot
  );
  return useMemo(() => parseDemoSuperAdminSession(snapshot), [snapshot]);
}
