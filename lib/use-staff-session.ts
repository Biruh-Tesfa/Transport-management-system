"use client";

import { useEffect, useState } from "react";
import { clearDemoAdminSession, createDemoAdminSession, saveDemoAdminSession } from "@/lib/admin-session";
import { clearDemoSuperAdminSession, saveDemoSuperAdminSession } from "@/lib/super-admin-session";

export type StaffSession =
  | { status: "loading" }
  | { status: "none" }
  | { status: "admin"; name: string; from: string; to: string }
  | { status: "super_admin"; name: string; terminal: string };

/**
 * The signed-in staff member, read from the server cookie set by /api/auth/signin.
 * The older browser-only sessions are kept in step, because the site header
 * still reads them.
 */
export function useStaffSession(): StaffSession {
  const [session, setSession] = useState<StaffSession>({ status: "loading" });

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!active) return;
        const user = data?.user;
        if (data?.role === "admin" && user) {
          const name = user.full_name || "Terminal admin";
          clearDemoSuperAdminSession();
          const demo = createDemoAdminSession(name, user.from_location, user.to_location);
          if (demo) saveDemoAdminSession(demo);
          setSession({ status: "admin", name, from: user.from_location, to: user.to_location });
        } else if (data?.role === "super_admin" && user) {
          const name = user.full_name || "Super admin";
          clearDemoAdminSession();
          saveDemoSuperAdminSession({ username: name, terminalId: user.terminal });
          setSession({ status: "super_admin", name, terminal: user.terminal });
        } else {
          setSession({ status: "none" });
        }
      })
      .catch(() => {
        if (active) setSession({ status: "none" });
      });
    return () => {
      active = false;
      // Pages stay mounted while hidden; never act on the previous account.
      setSession({ status: "loading" });
    };
  }, []);

  return session;
}

/** Ends the server session as well as the browser one. */
export async function signOutStaff() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
  clearDemoAdminSession();
  clearDemoSuperAdminSession();
}
