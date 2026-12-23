"use client";

import { useEffect, useState } from "react";
import RouteAdminClient from "@/app/admin/[routeId]/route-admin";
import { catalogRoutes, useRouteCatalog } from "@/lib/route-catalog";

export default function AdminHomeClient() {
  useRouteCatalog();
  const [routeId, setRouteId] = useState<string | null>(null);

  useEffect(() => {
    const routes = catalogRoutes();
    if (routes.length) setRouteId(routes[0].routeId);
  }, []);

  if (!routeId) return null;
  return <RouteAdminClient routeId={routeId} />;
}