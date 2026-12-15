"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useDemoAdminSession } from "@/app/components/use-demo-admin-session";
import { useDemoSuperAdminSession } from "@/lib/super-admin-session";

export default function DemoStaffGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const session = useDemoAdminSession();
  const superAdminSession = useDemoSuperAdminSession();

  useEffect(() => {
    if (!session && !superAdminSession) router.replace("/auth_admin");
  }, [router, session, superAdminSession]);

  if (!session && !superAdminSession) {
    return (
      <main className="auth-screen">
        <p role="status">Checking demo staff session...</p>
      </main>
    );
  }

  return children;
}
