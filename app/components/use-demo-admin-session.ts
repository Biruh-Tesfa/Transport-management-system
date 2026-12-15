"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  getDemoAdminSessionServerSnapshot,
  getDemoAdminSessionSnapshot,
  parseDemoAdminSession,
  subscribeToDemoAdminSession,
} from "@/lib/admin-session";

export function useDemoAdminSession() {
  const snapshot = useSyncExternalStore(
    subscribeToDemoAdminSession,
    getDemoAdminSessionSnapshot,
    getDemoAdminSessionServerSnapshot
  );
  return useMemo(() => parseDemoAdminSession(snapshot), [snapshot]);
}
