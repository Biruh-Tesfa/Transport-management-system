"use client";

import { type TerminalId } from "@/lib/data";
import {
  catalogAdminOrigins,
  catalogGetRoute,
  catalogGetRouteBetween,
} from "@/lib/route-catalog";

export const ADMIN_SESSION_KEY = "menaheriya-demo-admin";

const listeners = new Set<() => void>();

export interface DemoAdminSession {
  username: string;
  originTerminalId: TerminalId;
  destinationTerminalId: TerminalId;
  routeId: string;
}

/**
 * Origin terminals an admin can sign in to. Read from the live catalog so newly
 * added terminals/routes appear without code changes.
 */
export function demoAdminOrigins(): { id: TerminalId; label: string }[] {
  return catalogAdminOrigins().map((origin) => ({ id: origin.id, label: origin.label }));
}

export function createDemoAdminSession(
  username: string,
  originTerminalId: TerminalId,
  destinationTerminalId: TerminalId
): DemoAdminSession | null {
  const route = catalogGetRouteBetween(originTerminalId, destinationTerminalId);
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
    if (
      typeof session.username !== "string" ||
      !session.username.trim() ||
      typeof session.originTerminalId !== "string" ||
      !session.originTerminalId ||
      typeof session.destinationTerminalId !== "string" ||
      !session.destinationTerminalId ||
      typeof session.routeId !== "string" ||
      !session.routeId
    ) {
      return null;
    }

    // When the route is known, make sure it still matches the stored direction.
    // Unknown routes are trusted so admins of newly added routes stay signed in.
    const route = catalogGetRoute(session.routeId);
    if (
      route &&
      (route.originTerminalId !== session.originTerminalId ||
        route.destinationTerminalId !== session.destinationTerminalId)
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
