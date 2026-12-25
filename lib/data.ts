/**
 * Bahirdar terminal seed data.
 * All times are stored as EAT (UTC+3) hour/minute offsets from midnight.
 * The booking window opens at 6:00 AM EAT (12:00 Ethiopian Local Time / 03:00 UTC) for the travel day.
 * Passengers see Today and Tomorrow as the only two travel day choices.
 *
 * At 6:00 AM EAT (06:00 / 12:00 Ethiopian morning / ንጋት), tomorrow trips are promoted to today and expired today
 * trips are removed. Admins schedule and assign vehicles for tomorrow.
 * On day-one (first setup) the admin assigns BOTH days.
 */

export type VehicleType = "BUS" | "MINIBUS";

export type QueueStatus = "WAITING" | "ASSIGNED" | "MAINTENANCE" | "OFF_QUEUE";
export type TerminalId = string;

export type TripStatus = "SCHEDULED" | "OPEN" | "FULL" | "DELAYED" | "DEPARTED" | "CANCELLED";

export interface Vehicle {
  vehicleId: string;
  corridorId: string;
  plateNumber: string;
  type: VehicleType;
  seatCapacity: number;
  mahberat: string;
  queueStatus: QueueStatus;
  queuePosition: number; // position in FIFO queue; 0 = not in queue
}

export interface Route {
  routeId: string;
  corridorId: string;
  originTerminalId: TerminalId;
  destinationTerminalId: TerminalId;
  name: string;              // e.g. "Bahirdar → Gondar"
  destination: string;       // English
  destinationAm: string;     // Amharic
  distanceKm: number;
  defaultFareBus: number;    // ETB
  defaultFareMinibus: number; // ETB
}

export interface TripSchedule {
  tripId: string;
  routeId: string;
  vehicleId: string | null;  // null = not yet assigned
  travelDay: "today" | "tomorrow";
  launchHour: number;        // EAT hour
  launchMinute: number;
  periodLabel: string;       // ጠዋት / ቀን / ማታ / ሌሊት
  fareEtb: number;
  totalSeats: number;
  remainingSeats: number;
  status: TripStatus;
  delayMinutes?: number;
  autoAssigned?: boolean;    // true = promoted from tomorrow at the daily rollover
}

// ─── Bahirdar routes (origin is always Bahirdar) ───────────────────────────

export const BAHIRDAR_ROUTES: Route[] = [
  {
    routeId: "RT-BDR-GDR",
    corridorId: "COR-BDR-GDR",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "GONDAR",
    name: "Bahirdar → Gondar",
    destination: "Gondar",
    destinationAm: "ጎንደር",
    distanceKm: 185,
    defaultFareBus: 320,
    defaultFareMinibus: 290,
  },
  {
    routeId: "RT-BDR-WRT",
    corridorId: "COR-BDR-WRT",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "WERETA",
    name: "Bahirdar → Wereta",
    destination: "Wereta",
    destinationAm: "ወረታ",
    distanceKm: 56,
    defaultFareBus: 95,
    defaultFareMinibus: 85,
  },
  {
    routeId: "RT-BDR-ADD",
    corridorId: "COR-BDR-ADD",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "ADDIS_ABABA",
    name: "Bahirdar → Addis Ababa",
    destination: "Addis Ababa",
    destinationAm: "አዲስ አበባ",
    distanceKm: 578,
    defaultFareBus: 780,
    defaultFareMinibus: 710,
  },
  {
    routeId: "RT-BDR-DSS",
    corridorId: "COR-BDR-DSS",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "DESSIE",
    name: "Bahirdar → Dessie",
    destination: "Dessie",
    destinationAm: "ደሴ",
    distanceKm: 401,
    defaultFareBus: 560,
    defaultFareMinibus: 510,
  },
  {
    routeId: "RT-BDR-MKL",
    corridorId: "COR-BDR-MKL",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "MEKELLE",
    name: "Bahirdar → Mekelle",
    destination: "Mekelle",
    destinationAm: "መቀሌ",
    distanceKm: 528,
    defaultFareBus: 740,
    defaultFareMinibus: 670,
  },
  {
    routeId: "RT-BDR-DBK",
    corridorId: "COR-BDR-DBK",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "DEBRE_BIRHAN",
    name: "Bahirdar → Debre Birhan",
    destination: "Debre Birhan",
    destinationAm: "ደብረ ብርሃን",
    distanceKm: 480,
    defaultFareBus: 660,
    defaultFareMinibus: 600,
  },
  {
    routeId: "RT-BDR-MRK",
    corridorId: "COR-BDR-MRK",
    originTerminalId: "BAHIRDAR",
    destinationTerminalId: "DEBRE_MARKOS",
    name: "Bahirdar → Markos",
    destination: "Markos",
    destinationAm: "ደብረ ማርቆስ",
    distanceKm: 253,
    defaultFareBus: 390,
    defaultFareMinibus: 355,
  },
];

export const GONDAR_ROUTES: Route[] = [
  {
    routeId: "RT-GDR-BDR",
    corridorId: "COR-BDR-GDR",
    originTerminalId: "GONDAR",
    destinationTerminalId: "BAHIRDAR",
    name: "Gondar → Bahirdar",
    destination: "Bahirdar",
    destinationAm: "ባህር ዳር",
    distanceKm: 185,
    defaultFareBus: 320,
    defaultFareMinibus: 290,
  },
  {
    routeId: "RT-GDR-WRT",
    corridorId: "COR-GDR-WRT",
    originTerminalId: "GONDAR",
    destinationTerminalId: "WERETA",
    name: "Gondar → Wereta",
    destination: "Wereta",
    destinationAm: "ወረታ",
    distanceKm: 141,
    defaultFareBus: 240,
    defaultFareMinibus: 220,
  },
  {
    routeId: "RT-GDR-ADD",
    corridorId: "COR-GDR-ADD",
    originTerminalId: "GONDAR",
    destinationTerminalId: "ADDIS_ABABA",
    name: "Gondar → Addis Ababa",
    destination: "Addis Ababa",
    destinationAm: "አዲስ አበባ",
    distanceKm: 728,
    defaultFareBus: 980,
    defaultFareMinibus: 890,
  },
  {
    routeId: "RT-GDR-DSS",
    corridorId: "COR-GDR-DSS",
    originTerminalId: "GONDAR",
    destinationTerminalId: "DESSIE",
    name: "Gondar → Dessie",
    destination: "Dessie",
    destinationAm: "ደሴ",
    distanceKm: 452,
    defaultFareBus: 620,
    defaultFareMinibus: 565,
  },
  {
    routeId: "RT-GDR-MKL",
    corridorId: "COR-GDR-MKL",
    originTerminalId: "GONDAR",
    destinationTerminalId: "MEKELLE",
    name: "Gondar → Mekelle",
    destination: "Mekelle",
    destinationAm: "መቀሌ",
    distanceKm: 411,
    defaultFareBus: 590,
    defaultFareMinibus: 535,
  },
  {
    routeId: "RT-GDR-DBK",
    corridorId: "COR-GDR-DBK",
    originTerminalId: "GONDAR",
    destinationTerminalId: "DEBRE_BIRHAN",
    name: "Gondar → Debre Birhan",
    destination: "Debre Birhan",
    destinationAm: "ደብረ ብርሃን",
    distanceKm: 683,
    defaultFareBus: 920,
    defaultFareMinibus: 835,
  },
  {
    routeId: "RT-GDR-MRK",
    corridorId: "COR-GDR-MRK",
    originTerminalId: "GONDAR",
    destinationTerminalId: "DEBRE_MARKOS",
    name: "Gondar → Markos",
    destination: "Markos",
    destinationAm: "ደብረ ማርቆስ",
    distanceKm: 514,
    defaultFareBus: 700,
    defaultFareMinibus: 635,
  },
];

export const ALL_ROUTES: Route[] = [...BAHIRDAR_ROUTES, ...GONDAR_ROUTES];

export const TERMINAL_NAMES: Record<string, string> = {
  BAHIRDAR: "Bahirdar",
  GONDAR: "Gondar",
  WERETA: "Wereta",
  ADDIS_ABABA: "Addis Ababa",
  DESSIE: "Dessie",
  MEKELLE: "Mekelle",
  DEBRE_BIRHAN: "Debre Birhan",
  DEBRE_MARKOS: "Markos",
};

/**
 * Normalizes a terminal display name by dropping alias parentheticals such as
 * the legacy "Gondar (Gonder)" so every screen shows a single consistent name.
 */
export function normalizeTerminalName(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

// ─── Bahirdar vehicle fleet ─────────────────────────────────────────────────

export const BAHIRDAR_VEHICLES: Vehicle[] = [
  { vehicleId: "V-001", corridorId: "COR-BDR-GDR", plateNumber: "AA-3-91462", type: "BUS",     seatCapacity: 45, mahberat: "Abay Mahberat",   queueStatus: "WAITING",    queuePosition: 1 },
  { vehicleId: "V-002", corridorId: "COR-BDR-ADD", plateNumber: "AA-3-88210", type: "BUS",     seatCapacity: 45, mahberat: "Abay Mahberat",   queueStatus: "WAITING",    queuePosition: 2 },
  { vehicleId: "V-003", corridorId: "COR-BDR-DSS", plateNumber: "AA-3-70244", type: "BUS",     seatCapacity: 45, mahberat: "Tana Mahberat",   queueStatus: "WAITING",    queuePosition: 3 },
  { vehicleId: "V-004", corridorId: "COR-BDR-MKL", plateNumber: "AA-3-55019", type: "BUS",     seatCapacity: 45, mahberat: "Tana Mahberat",   queueStatus: "WAITING",    queuePosition: 4 },
  { vehicleId: "V-005", corridorId: "COR-BDR-WRT", plateNumber: "AA-2-34115", type: "MINIBUS", seatCapacity: 14, mahberat: "Zengena Mahberat",queueStatus: "WAITING",    queuePosition: 5 },
  { vehicleId: "V-006", corridorId: "COR-BDR-GDR", plateNumber: "AA-2-67830", type: "MINIBUS", seatCapacity: 14, mahberat: "Zengena Mahberat",queueStatus: "WAITING",    queuePosition: 6 },
  { vehicleId: "V-007", corridorId: "COR-BDR-GDR", plateNumber: "AA-2-41223", type: "MINIBUS", seatCapacity: 14, mahberat: "Abay Mahberat",   queueStatus: "WAITING",    queuePosition: 7 },
  { vehicleId: "V-008", corridorId: "COR-BDR-GDR", plateNumber: "AA-3-12005", type: "BUS",     seatCapacity: 45, mahberat: "Tana Mahberat",   queueStatus: "MAINTENANCE",queuePosition: 0 },
  { vehicleId: "V-009", corridorId: "COR-BDR-GDR", plateNumber: "AA-2-99341", type: "MINIBUS", seatCapacity: 14, mahberat: "Abay Mahberat",   queueStatus: "WAITING",    queuePosition: 8 },
];

// ─── Seed trip schedules ────────────────────────────────────────────────────
// travelDay "today" = current travel-day schedule.
// travelDay "tomorrow" = next travel-day schedule, managed by admins.

export const SEED_TRIPS: TripSchedule[] = [
  // ── TODAY's trips (auto-assigned by system) ───────────────────────────────
  {
    tripId: "TRP-T-001", routeId: "RT-BDR-GDR", vehicleId: "V-001",
    travelDay: "today", launchHour: 6, launchMinute: 0, periodLabel: "ጠዋት",
    fareEtb: 320, totalSeats: 45, remainingSeats: 18, status: "OPEN", autoAssigned: true,
  },
  {
    tripId: "TRP-T-002", routeId: "RT-BDR-ADD", vehicleId: "V-002",
    travelDay: "today", launchHour: 7, launchMinute: 30, periodLabel: "ጠዋት",
    fareEtb: 780, totalSeats: 45, remainingSeats: 7,  status: "OPEN", autoAssigned: true,
  },
  {
    tripId: "TRP-T-003", routeId: "RT-BDR-WRT", vehicleId: "V-005",
    travelDay: "today", launchHour: 9, launchMinute: 0, periodLabel: "ጠዋት",
    fareEtb: 95,  totalSeats: 14, remainingSeats: 3,  status: "OPEN", autoAssigned: true,
  },
  {
    tripId: "TRP-T-004", routeId: "RT-BDR-DSS", vehicleId: "V-003",
    travelDay: "today", launchHour: 11, launchMinute: 30, periodLabel: "ቀን",
    fareEtb: 560, totalSeats: 45, remainingSeats: 24, status: "OPEN", autoAssigned: true,
  },
  {
    tripId: "TRP-T-005", routeId: "RT-BDR-GDR", vehicleId: "V-006",
    travelDay: "today", launchHour: 14, launchMinute: 0, periodLabel: "ቀን",
    fareEtb: 290, totalSeats: 14, remainingSeats: 11, status: "DELAYED", delayMinutes: 45, autoAssigned: true,
  },
  {
    tripId: "TRP-T-006", routeId: "RT-BDR-MKL", vehicleId: "V-004",
    travelDay: "today", launchHour: 16, launchMinute: 0, periodLabel: "ቀን",
    fareEtb: 740, totalSeats: 45, remainingSeats: 0,  status: "FULL", autoAssigned: true,
  },
  {
    tripId: "TRP-T-007", routeId: "RT-GDR-BDR", vehicleId: "V-007",
    travelDay: "today", launchHour: 8, launchMinute: 30, periodLabel: "ጠዋት",
    fareEtb: 290, totalSeats: 14, remainingSeats: 12, status: "OPEN", autoAssigned: true,
  },

  // ── TOMORROW's trips (admin-assigned; some may still be unassigned = null) ─
  {
    tripId: "TRP-M-001", routeId: "RT-BDR-GDR", vehicleId: null,
    travelDay: "tomorrow", launchHour: 6, launchMinute: 0, periodLabel: "ጠዋት",
    fareEtb: 320, totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
  {
    tripId: "TRP-M-002", routeId: "RT-BDR-ADD", vehicleId: null,
    travelDay: "tomorrow", launchHour: 7, launchMinute: 30, periodLabel: "ጠዋት",
    fareEtb: 780, totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
  {
    tripId: "TRP-M-003", routeId: "RT-BDR-WRT", vehicleId: null,
    travelDay: "tomorrow", launchHour: 9, launchMinute: 0, periodLabel: "ጠዋት",
    fareEtb: 95,  totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
  {
    tripId: "TRP-M-004", routeId: "RT-BDR-DSS", vehicleId: null,
    travelDay: "tomorrow", launchHour: 11, launchMinute: 30, periodLabel: "ቀን",
    fareEtb: 560, totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
  {
    tripId: "TRP-M-005", routeId: "RT-BDR-MKL", vehicleId: null,
    travelDay: "tomorrow", launchHour: 14, launchMinute: 0, periodLabel: "ቀን",
    fareEtb: 740, totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
  {
    tripId: "TRP-M-006", routeId: "RT-BDR-DBK", vehicleId: null,
    travelDay: "tomorrow", launchHour: 16, launchMinute: 0, periodLabel: "ቀን",
    fareEtb: 660, totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
  {
    tripId: "TRP-M-007", routeId: "RT-GDR-BDR", vehicleId: null,
    travelDay: "tomorrow", launchHour: 8, launchMinute: 30, periodLabel: "ጠዋት",
    fareEtb: 290, totalSeats: 0, remainingSeats: 0, status: "SCHEDULED",
  },
];

/** Returns a "HH:MM" string from a TripSchedule's hour/minute. */
export function formatTime(h: number, m: number): string {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Returns the route for a given routeId. */
export function getRoute(routeId: string): Route | undefined {
  return ALL_ROUTES.find((r) => r.routeId === routeId);
}

export function getRouteBetweenTerminals(
  originTerminalId: TerminalId,
  destinationTerminalId: TerminalId
): Route | undefined {
  return ALL_ROUTES.find(
    (route) =>
      route.originTerminalId === originTerminalId &&
      route.destinationTerminalId === destinationTerminalId
  );
}

/** Returns the vehicle for a given vehicleId. */
export function getVehicle(vehicleId: string | null): Vehicle | undefined {
  if (!vehicleId) return undefined;
  return BAHIRDAR_VEHICLES.find((v) => v.vehicleId === vehicleId);
}
