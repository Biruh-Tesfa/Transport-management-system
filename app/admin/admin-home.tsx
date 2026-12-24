"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import RouteAdminClient from "@/app/admin/[routeId]/route-admin";
import { catalogGetRouteBetween, useRouteCatalog } from "@/lib/route-catalog";
import { useStaffSession } from "@/lib/use-staff-session";

export default function AdminHomeClient() {
  const catalog = useRouteCatalog();
  const router = useRouter();
  const staff = useStaffSession();

  useEffect(() => {
    if (staff.status === "super_admin") router.replace("/super-admin");
    if (staff.status === "none") router.replace("/sign-in");
  }, [router, staff.status]);

  const route = staff.status === "admin" ? catalogGetRouteBetween(staff.from, staff.to) : undefined;
  if (route) return <RouteAdminClient routeId={route.routeId} />;

  return (
    <main className="auth-screen">
      <p role="status">
        {staff.status === "admin" && catalog.loaded
          ? `No route exists from ${staff.from} to ${staff.to}. Check your row in the admins table.`
          : "Loading your dashboard..."}
      </p>
    </main>
  );
}
