import { NextResponse } from "next/server";
import {
  ALL_ROUTES,
  SEED_TRIPS,
  TERMINAL_NAMES,
  formatTime,
  getRoute,
  getVehicle,
} from "@/lib/data";

/**
 * GET /api/trips
 *
 * Query params:
 *   day        = "today" | "tomorrow"   (default: "today")
 *   routeId    = route filter           (optional)
 *   vehicleType= "BUS" | "MINIBUS"      (optional)
 *
 * Only returns trips that have an assigned vehicle and are not CANCELLED/DEPARTED.
 * Origin can be selected with the `origin` query parameter.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const day = (searchParams.get("day") ?? "today") as "today" | "tomorrow";
  const routeId = searchParams.get("routeId");
  const vehicleType = searchParams.get("vehicleType");
  const origin = (searchParams.get("origin") ?? "BAHIRDAR").toUpperCase();

  const filtered = SEED_TRIPS.filter((trip) => {
    if (trip.travelDay !== day) return false;
    if (!trip.vehicleId) return false;
    if (trip.status === "DEPARTED" || trip.status === "CANCELLED") return false;
    if (getRoute(trip.routeId)?.originTerminalId !== origin) return false;
    if (routeId && trip.routeId !== routeId) return false;
    if (vehicleType) {
      const v = getVehicle(trip.vehicleId);
      if (!v || v.type !== vehicleType) return false;
    }
    return true;
  });

  const result = filtered.map((trip) => {
    const route = getRoute(trip.routeId);
    const vehicle = getVehicle(trip.vehicleId);
    const originAm = origin === "GONDAR" ? "ጎንደር" : "ባህር ዳር";
    return {
      tripId: trip.tripId,
      travelDay: trip.travelDay,
      origin: TERMINAL_NAMES[origin] ?? origin,
      originAm,
      destination: route?.destination ?? "",
      destinationAm: route?.destinationAm ?? "",
      routeId: trip.routeId,
      launchTime: formatTime(trip.launchHour, trip.launchMinute),
      periodLabel: trip.periodLabel,
      vehicleType: vehicle?.type ?? "",
      plateNumber: vehicle?.plateNumber ?? "",
      seatCapacity: vehicle?.seatCapacity ?? 0,
      mahberat: vehicle?.mahberat ?? "",
      fareEtb: trip.fareEtb,
      totalSeats: trip.totalSeats,
      remainingSeats: trip.remainingSeats,
      status: trip.status,
      delayMinutes: trip.delayMinutes ?? 0,
      autoAssigned: trip.autoAssigned ?? false,
    };
  });

  return NextResponse.json({
    terminal: TERMINAL_NAMES[origin] ?? origin,
    travelDay: day,
    trips: result,
    routes: ALL_ROUTES.filter((route) => route.originTerminalId === origin),
  });
}
