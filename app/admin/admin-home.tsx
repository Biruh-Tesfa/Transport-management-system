"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import RouteAdminClient from "@/app/admin/[routeId]/route-admin";
import { catalogGetRouteBetween, useRouteCatalog } from "@/lib/route-catalog";

export default function AdminHomeClient() {
  useRouteCatalog();
  const router = useRouter();
  const [routeId, setRouteId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d) => {
      if (d?.role === "super_admin") { router.replace("/super-admin"); return; }
      if (d?.user) {
        const route = catalogGetRouteBetween(d.user.from_location, d.user.to_location);
        if (route) setRouteId(route.routeId);
      }
    }).catch(() => {});
  }, []);

  if (!routeId) return null;
  return <RouteAdminClient routeId={routeId} />;
}