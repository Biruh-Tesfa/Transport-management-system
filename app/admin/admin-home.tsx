"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import RouteAdminClient from "@/app/admin/[routeId]/route-admin";
import { useDemoAdminSession } from "@/app/components/use-demo-admin-session";

export default function AdminHomeClient() {
  const router = useRouter();
  const session = useDemoAdminSession();

  useEffect(() => {
    if (!session) router.replace("/auth_admin");
  }, [router, session]);

  if (!session) {
    return (
      <main className="auth-screen">
        <p role="status">Loading your terminal dashboard...</p>
      </main>
    );
  }

  return <RouteAdminClient routeId={session.routeId} />;
}
