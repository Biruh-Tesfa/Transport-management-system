"use client";

/**
 * Demo store shared across route dashboards via React Context.
 * In production this would be replaced with server state (DB + SWR/React Query).
 *
 * Key design decisions:
 * - Corridor fleet records are shared by both directions.
 * - Each directed route has its own queue order and operating status.
 * - Multiple trips (vehicles) can be allocated to one route on one day.
 * - Queue order and operating status belong to a directed route.
 * - Route admins can reorder, add to, and place vehicles from the shared fleet on hold.
 */

import {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  BAHIRDAR_VEHICLES,
  SEED_TRIPS,
  type Vehicle,
  type TripSchedule,
  type TripStatus,
  type QueueStatus,
  formatTime,
} from "@/lib/data";
import {
  catalogGetRoute as getRoute,
  catalogHasTerminal,
  catalogRoutes,
} from "@/lib/route-catalog";
import {
  readDemoState,
  getDemoStorageErrorServerSnapshot,
  getDemoStorageErrorSnapshot,
  reportDemoStorageError,
  subscribeToDemoStorageError,
  subscribeToDemoState,
  writeDemoState,
} from "@/lib/demo-storage";
import { getEthiopiaServiceDateString } from "@/lib/service-day";
import { resolveRolloverHandoffRoute } from "@/lib/rollover-handoff";

// ─── Extended types ─────────────────────────────────────────────────────────

export type AdminVehicle = Vehicle & {
  removedFromQueue?: boolean; // permanently removed by supervisor
  driverName?: string;
  driverPhone?: string;
  homeTerminalId?: string;
};

export type RouteQueue = {
  order: string[];
  statusByVehicleId: Record<string, QueueStatus>;
};

export type AdminTrip = TripSchedule & {
  paidSeats: number;
  lockedSeats: number;
};

export type AuditEntry = {
  id: number;
  time: string;
  actor: string;
  terminalId: string | null;
  routeLabel: string; // "SUPERVISOR" or route name
  action: string;
};

export type SupportMessage = {
  messageId: string;
  senderRole: "PASSENGER";
  senderName: string;
  body: string;
  createdAt: string;
};

export type SupportThread = {
  threadId: string;
  terminalId: string;
  requesterRole: "PASSENGER";
  requesterName: string;
  requesterContact: string;
  lookupCode: string | null;
  subject: string;
  status: "OPEN" | "CLOSED";
  messages: SupportMessage[];
  createdAt: string;
  updatedAt: string;
};

type SupportThreadInput = Pick<
  SupportThread,
  "terminalId" | "requesterRole" | "requesterName" | "requesterContact" | "subject"
> & { firstMessage: string };

type SupportCreateResult = { thread: SupportThread } | { error: string };

// ─── Store shape ─────────────────────────────────────────────────────────────

export interface StoreState {
  vehicles: AdminVehicle[];
  routeQueues: Record<string, RouteQueue>;
  trips: AdminTrip[];
  audit: AuditEntry[];
  supportThreads: SupportThread[];
  serviceDate?: string;
}

export interface StoreActions {
  getRouteVehicles: (routeId: string) => AdminVehicle[];
  addVehicle: (
    v: Omit<AdminVehicle, "vehicleId" | "corridorId" | "queuePosition" | "removedFromQueue">,
    routeId: string,
    actorName: string
  ) => string | null;
  addVehicleToQueue: (routeId: string, vehicleId: string, actorName: string) => string | null;
  moveVehicleUp: (routeId: string, vehicleId: string, actorName: string) => void;
  moveVehicleDown: (routeId: string, vehicleId: string, actorName: string) => void;
  setMaintenance: (routeId: string, vehicleId: string, actorName: string) => void;
  clearMaintenance: (routeId: string, vehicleId: string, actorName: string) => void;

  // ── trip management (route admin) ─────────────────────────────────────────
  assignVehicle: (tripId: string, vehicleId: string, fareEtb: number, actorName: string) => string | null; // returns error or null
  addTripForRoute: (routeId: string, travelDay: "today" | "tomorrow", launchHour: number, launchMinute: number, periodLabel: string, actorName: string) => void;
  removeTripSlot: (tripId: string, actorName: string) => void;
  swapVehicle: (tripId: string, newVehicleId: string, reason: string, actorName: string) => string | null;
  setDelay: (tripId: string, minutes: number, actorName: string) => void;
  cancelTrip: (tripId: string, reason: string, actorName: string) => void;
  issueWalkinTicket: (tripId: string, name: string, phone: string, qty: number, actorName: string) => string | null;
  createSupportThread: (input: SupportThreadInput) => SupportCreateResult;
}

// ─── Context ─────────────────────────────────────────────────────────────────

const StoreCtx = createContext<(StoreState & StoreActions) | null>(null);

function nowStr() {
  return new Date().toLocaleTimeString("en-ET", { hour: "2-digit", minute: "2-digit" });
}

function nextTripId() {
  return `TRP-${Date.now()}`;
}

function createInitialSupportThreads(): SupportThread[] {
  const now = "2026-12-01T06:00:00.000Z";
  return [
    {
      threadId: "demo-passenger-thread-bdr",
      terminalId: "BAHIRDAR",
      requesterRole: "PASSENGER",
      requesterName: "Demo passenger",
      requesterContact: "+251900000001",
      lookupCode: "BDR-DEMO-27Q8",
      subject: "DEMO: departure question",
      status: "OPEN",
      createdAt: now,
      updatedAt: now,
      messages: [
        {
          messageId: "demo-passenger-message-bdr",
          senderRole: "PASSENGER",
          senderName: "Demo passenger",
          body: "This is sample data. Can you confirm the departure time?",
          createdAt: now,
        },
      ],
    },
  ];
}

function isStoredDemoState(value: unknown): value is StoreState {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Partial<StoreState>;
  return (
    Array.isArray(snapshot.vehicles) &&
    typeof snapshot.routeQueues === "object" &&
    snapshot.routeQueues !== null &&
    Array.isArray(snapshot.trips) &&
    Array.isArray(snapshot.audit) &&
    Array.isArray(snapshot.supportThreads) &&
    (snapshot.serviceDate === undefined || typeof snapshot.serviceDate === "string")
  );
}

function persistenceErrorText(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown browser storage error.";
}

function createInitialRouteQueues(): Record<string, RouteQueue> {
  return Object.fromEntries(
    catalogRoutes().map((route) => {
      const fleet = BAHIRDAR_VEHICLES.filter(
        (vehicle) => vehicle.corridorId === route.corridorId
      );
      const statusByVehicleId = Object.fromEntries(
        fleet.map((vehicle) => {
          if (route.originTerminalId === "GONDAR") {
            return [
              vehicle.vehicleId,
              vehicle.queueStatus === "MAINTENANCE" ? "MAINTENANCE" : "WAITING",
            ];
          }

          const assignedOnRoute = SEED_TRIPS.some(
            (trip) =>
              trip.routeId === route.routeId &&
              trip.vehicleId === vehicle.vehicleId &&
              trip.status !== "CANCELLED" &&
              trip.status !== "DEPARTED"
          );
          return [
            vehicle.vehicleId,
            assignedOnRoute ? "ASSIGNED" : vehicle.queueStatus,
          ];
        })
      ) as Record<string, QueueStatus>;

      let order = fleet
        .slice()
        .sort((a, b) => a.queuePosition - b.queuePosition)
        .map((vehicle) => vehicle.vehicleId);

      if (route.routeId === "RT-GDR-BDR") {
        const gondarFirst = ["V-006", "V-007", "V-001", "V-009", "V-008"];
        order = [...gondarFirst.filter((id) => order.includes(id)), ...order.filter((id) => !gondarFirst.includes(id))];
      }

      return [route.routeId, { order, statusByVehicleId }];
    })
  );
}

function createInitialAudit(): AuditEntry[] {
  return [
    { id: 1, time: "09:42", actor: "Admin Kebede", terminalId: "GONDAR", routeLabel: "Gondar", action: "DEMO: Delay +45 min set for 14:00 departure" },
    { id: 2, time: "09:18", actor: "Supervisor", terminalId: "BAHIRDAR", routeLabel: "SUPERVISOR", action: "DEMO: Queue reordered: AA-3-70244 moved up" },
    { id: 3, time: "08:55", actor: "Admin Tigist", terminalId: "BAHIRDAR", routeLabel: "Wereta", action: "DEMO: Walk-in cash ticket issued" },
  ];
}

// ─── Provider ────────────────────────────────────────────────────────────────

export function StoreProvider({ children }: { children: ReactNode }) {
  const [vehicles, setVehicles] = useState<AdminVehicle[]>(() =>
    BAHIRDAR_VEHICLES.map((v) => ({ ...v }))
  );
  const [routeQueues, setRouteQueues] = useState<Record<string, RouteQueue>>(
    createInitialRouteQueues
  );

  const [trips, setTrips] = useState<AdminTrip[]>(() =>
    SEED_TRIPS.map((t) => ({
      ...t,
      paidSeats: t.totalSeats - t.remainingSeats,
      lockedSeats: 0,
    }))
  );

  const [audit, setAudit] = useState<AuditEntry[]>(createInitialAudit);
  const [supportThreads, setSupportThreads] = useState<SupportThread[]>(
    createInitialSupportThreads
  );
  const [serviceDate, setServiceDate] = useState<string | null>(null);
  const serviceDateRef = useRef<string | null>(null);
  const tripsRef = useRef(trips);
  const [hydrated, setHydrated] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const persistenceError = useSyncExternalStore(
    subscribeToDemoStorageError,
    getDemoStorageErrorSnapshot,
    getDemoStorageErrorServerSnapshot
  );

  const applySnapshot = useCallback((snapshot: StoreState) => {
    setVehicles(snapshot.vehicles);
    setRouteQueues(snapshot.routeQueues);
    setTrips(snapshot.trips);
    setAudit(snapshot.audit);
    const snapshotServiceDate =
      snapshot.serviceDate ?? getEthiopiaServiceDateString(new Date());
    serviceDateRef.current = snapshotServiceDate;
    setServiceDate(snapshotServiceDate);
    setSupportThreads(
      snapshot.supportThreads.filter(
        (thread) => thread.requesterRole === "PASSENGER"
      ).map((thread) => ({
        ...thread,
        messages: thread.messages.filter(
          (message) => message.senderRole === "PASSENGER"
        ),
      }))
    );
  }, []);

  useEffect(() => {
    try {
      const saved = readDemoState();
      if (saved !== null) {
        if (!isStoredDemoState(saved)) {
          throw new Error("Saved demo data is incomplete or invalid.");
        }
        // This effect hydrates React state from the browser's external storage.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        applySnapshot(saved);
      }
      setStorageReady(true);
    } catch (error) {
      reportDemoStorageError(`Demo data could not be loaded: ${persistenceErrorText(error)}`);
      console.error("Could not load persisted demo state.", error);
    }
    setHydrated(true);

    return subscribeToDemoState((saved) => {
      if (saved === null) {
        setVehicles(BAHIRDAR_VEHICLES.map((vehicle) => ({ ...vehicle })));
        setRouteQueues(createInitialRouteQueues());
        setTrips(
          SEED_TRIPS.map((trip) => ({
            ...trip,
            paidSeats: trip.totalSeats - trip.remainingSeats,
            lockedSeats: 0,
          }))
        );
        setAudit(createInitialAudit());
        const currentServiceDate = getEthiopiaServiceDateString(new Date());
        serviceDateRef.current = currentServiceDate;
        setServiceDate(currentServiceDate);
        setSupportThreads(createInitialSupportThreads());
        setStorageReady(true);
        reportDemoStorageError(null);
        return;
      }
      if (!isStoredDemoState(saved)) {
        const message = "Updated demo data from another tab is incomplete or invalid.";
        reportDemoStorageError(message);
        console.error(message);
        return;
      }
      applySnapshot(saved);
      setStorageReady(true);
      reportDemoStorageError(null);
    });
  }, [applySnapshot]);

  useEffect(() => {
    tripsRef.current = trips;
  }, [trips]);

  useEffect(() => {
    if (!hydrated || !storageReady || serviceDate === null) return;
    try {
      writeDemoState({
        vehicles,
        routeQueues,
        trips,
        audit,
        supportThreads,
        serviceDate,
      });
      reportDemoStorageError(null);
    } catch (error) {
      reportDemoStorageError(`Demo data could not be saved: ${persistenceErrorText(error)}`);
      console.error("Could not persist demo state.", error);
    }
  }, [audit, hydrated, routeQueues, serviceDate, storageReady, supportThreads, trips, vehicles]);

  const rollOverServiceDay = useCallback(() => {
    const currentServiceDate = getEthiopiaServiceDateString(new Date());
    if (serviceDateRef.current === null) {
      serviceDateRef.current = currentServiceDate;
      setServiceDate(currentServiceDate);
      return;
    }
    if (currentServiceDate === serviceDateRef.current) return;

    const currentTrips = tripsRef.current;
    const promotedTrips = currentTrips
      .filter((trip) => trip.travelDay === "tomorrow")
      .map((trip) => ({
        ...trip,
        travelDay: "today" as const,
        autoAssigned: true,
      }));
    const expiredTrips = currentTrips.filter((trip) => trip.travelDay === "today");

    serviceDateRef.current = currentServiceDate;
    setServiceDate(currentServiceDate);
    setTrips(promotedTrips);

    // After the day ends, vehicles that completed today's trips return to
    // the reverse (parallel) terminal route queue. This uses the shared handoff
    // policy so new routing rules apply in both the demo store and the database.
    if (expiredTrips.length > 0) {
      const routes = catalogRoutes();
      setRouteQueues((previous) => {
        let next = previous;
        const cloneQueues = () => {
          if (next === previous) next = { ...previous };
        };
        const getQueue = (routeId: string) =>
          (next === previous ? previous[routeId] : next[routeId]) ?? previous[routeId];

        for (const trip of expiredTrips) {
          if (!trip.vehicleId) continue;
          const vehicleId = trip.vehicleId;
          const sourceRouteId = trip.routeId;
          const sourceQueue = getQueue(sourceRouteId);
          if (!sourceQueue) continue;

          const sourceStatus = sourceQueue.statusByVehicleId[vehicleId];
          if (sourceStatus === "MAINTENANCE") continue;

          const handoffRoute = resolveRolloverHandoffRoute(sourceRouteId, routes);
          const resolvedTargetId = handoffRoute?.routeId ?? sourceRouteId;
          const targetRouteId =
            resolvedTargetId !== sourceRouteId && !getQueue(resolvedTargetId)
              ? sourceRouteId
              : resolvedTargetId;
          const targetQueue = getQueue(targetRouteId);
          if (!targetQueue) continue;

          const targetStatus = targetQueue.statusByVehicleId[vehicleId];

          if (targetRouteId !== sourceRouteId && targetStatus === "MAINTENANCE") {
            // Preserve maintenance at the destination route and only release
            // the expired source assignment.
            if (sourceStatus === "ASSIGNED" || sourceStatus === "WAITING") {
              cloneQueues();
              const currentSource = next[sourceRouteId];
              next[sourceRouteId] = {
                ...currentSource,
                order: currentSource.order.filter((id) => id !== vehicleId),
                statusByVehicleId: {
                  ...currentSource.statusByVehicleId,
                  [vehicleId]: "OFF_QUEUE",
                },
              };
            }
            continue;
          }

          if (targetRouteId === sourceRouteId) {
            if (sourceStatus === "WAITING") continue;
            cloneQueues();
            const currentQueue = next[sourceRouteId];
            next[sourceRouteId] = {
              ...currentQueue,
              order: [...currentQueue.order.filter((id) => id !== vehicleId), vehicleId],
              statusByVehicleId: {
                ...currentQueue.statusByVehicleId,
                [vehicleId]: "WAITING",
              },
            };
            continue;
          }

          // Release the expired assignment from the source route queue.
          if (sourceStatus === "ASSIGNED" || sourceStatus === "WAITING") {
            cloneQueues();
            const currentSource = next[sourceRouteId];
            next[sourceRouteId] = {
              ...currentSource,
              order: currentSource.order.filter((id) => id !== vehicleId),
              statusByVehicleId: {
                ...currentSource.statusByVehicleId,
                [vehicleId]: "OFF_QUEUE",
              },
            };
          }

          // Preserve an existing WAITING or active ASSIGNED row on the
          // destination route; otherwise append to its waiting line.
          if (targetStatus !== "WAITING" && targetStatus !== "ASSIGNED") {
            cloneQueues();
            const currentTarget = next[targetRouteId];
            next[targetRouteId] = {
              ...currentTarget,
              order: [...currentTarget.order.filter((id) => id !== vehicleId), vehicleId],
              statusByVehicleId: {
                ...currentTarget.statusByVehicleId,
                [vehicleId]: "WAITING",
              },
            };
          }
        }
        return next;
      });
    }

    const affectedRouteIds = new Set(
      [...promotedTrips, ...expiredTrips].map((trip) => trip.routeId)
    );
    if (affectedRouteIds.size === 0) return;
    const rolloverTime = nowStr();
    setAudit((previous) => [
      ...Array.from(affectedRouteIds, (routeId, index) => {
        const route = getRoute(routeId);
        const promotedCount = promotedTrips.filter(
          (trip) => trip.routeId === routeId
        ).length;
        const expiredCount = expiredTrips.filter(
          (trip) => trip.routeId === routeId
        ).length;
        return {
          id: Date.now() + index,
          time: rolloverTime,
          actor: "System",
          terminalId: route?.originTerminalId ?? null,
          routeLabel: route?.name ?? "SYSTEM",
          action: `Daily rollover: ${promotedCount} tomorrow departure(s) moved to today; ${expiredCount} expired departure(s) removed.`,
        };
      }),
      ...previous,
    ]);
  }, []);

  useEffect(() => {
    if (!hydrated || !storageReady) return;
    rollOverServiceDay();
    const intervalId = window.setInterval(rollOverServiceDay, 30_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") rollOverServiceDay();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [hydrated, rollOverServiceDay, storageReady]);

  const addAudit = useCallback((entry: Omit<AuditEntry, "id" | "time" | "terminalId"> & { terminalId?: string | null }) => {
    const route = catalogRoutes().find(
      (candidate) => candidate.routeId === entry.routeLabel || candidate.name === entry.routeLabel
    );
    setAudit((prev) => [
      { ...entry, terminalId: entry.terminalId ?? route?.originTerminalId ?? null, id: Date.now(), time: nowStr() },
      ...prev,
    ]);
  }, []);

  const getRouteVehicles: StoreActions["getRouteVehicles"] = useCallback(
    (routeId) => {
      const route = getRoute(routeId);
      const queue = routeQueues[routeId];
      if (!route || !queue) return [];

      const waitingPositions = new Map(
        queue.order
          .filter((id) => queue.statusByVehicleId[id] === "WAITING")
          .map((id, index) => [id, index + 1])
      );

      return vehicles
        .filter(
          (vehicle) =>
            vehicle.corridorId === route.corridorId &&
            (!vehicle.homeTerminalId || vehicle.homeTerminalId === route.originTerminalId)
        )
        .map((vehicle) => ({
          ...vehicle,
          queueStatus: queue.statusByVehicleId[vehicle.vehicleId] ?? "OFF_QUEUE",
          queuePosition: waitingPositions.get(vehicle.vehicleId) ?? 0,
        }));
    },
    [routeQueues, vehicles]
  );

  const addVehicle: StoreActions["addVehicle"] = useCallback(
    (vData, routeId, actorName) => {
      const route = getRoute(routeId);
      if (!route) return "Route not found";
      const queue = routeQueues[routeId];
      if (!queue) return "Route queue not found";
      if (vehicles.some((vehicle) => vehicle.plateNumber === vData.plateNumber)) {
        return "A vehicle with this plate already exists";
      }

      const newVehicle: AdminVehicle = {
        ...vData,
        corridorId: route.corridorId,
        homeTerminalId: route.originTerminalId,
        vehicleId: `V-${Date.now()}`,
        queuePosition: 0,
        removedFromQueue: false,
        queueStatus: "WAITING",
      };
      setVehicles((prev) => [...prev, newVehicle]);
      setRouteQueues((prev) => {
        const current = prev[routeId];
        if (!current) return prev;
        return {
          ...prev,
          [routeId]: {
            order: [...current.order, newVehicle.vehicleId],
            statusByVehicleId: {
              ...current.statusByVehicleId,
              [newVehicle.vehicleId]: "WAITING",
            },
          },
        };
      });
      addAudit({
        actor: actorName,
        routeLabel: route.name,
        action: `Added agreed driver ${newVehicle.driverName || newVehicle.plateNumber} (${newVehicle.plateNumber}) to the queue`,
      });
      return null;
    },
    [addAudit, routeQueues, vehicles]
  );

  const addVehicleToQueue: StoreActions["addVehicleToQueue"] = useCallback(
    (routeId, vehicleId, actorName) => {
      const route = getRoute(routeId);
      const vehicle = vehicles.find((entry) => entry.vehicleId === vehicleId);
      const queue = routeQueues[routeId];
      if (!route || !vehicle || !queue) return "Route, vehicle, or queue not found";
      if (vehicle.corridorId !== route.corridorId) {
        return "This vehicle is not available for this route";
      }
      if (vehicle.homeTerminalId && vehicle.homeTerminalId !== route.originTerminalId) {
        return "This driver agreed to join a different terminal's queue";
      }
      if (queue.statusByVehicleId[vehicleId]) {
        return "This vehicle already has a queue status for this route";
      }

      setRouteQueues((prev) => {
        const current = prev[routeId];
        if (!current) return prev;
        return {
          ...prev,
          [routeId]: {
            order: [...current.order, vehicleId],
            statusByVehicleId: {
              ...current.statusByVehicleId,
              [vehicleId]: "WAITING",
            },
          },
        };
      });
      addAudit({
        actor: actorName,
        routeLabel: route.name,
        action: `Driver ${vehicle.driverName || vehicle.plateNumber} agreed and was added to the queue`,
      });
      return null;
    },
    [addAudit, routeQueues, vehicles]
  );

  const moveRouteVehicle = useCallback(
    (routeId: string, vehicleId: string, direction: -1 | 1, actorName: string) => {
      const queue = routeQueues[routeId];
      if (!queue || queue.statusByVehicleId[vehicleId] !== "WAITING") return;

      const waiting = queue.order.filter(
        (id) => queue.statusByVehicleId[id] === "WAITING"
      );
      const index = waiting.indexOf(vehicleId);
      const swapIndex = index + direction;
      if (index < 0 || swapIndex < 0 || swapIndex >= waiting.length) return;

      [waiting[index], waiting[swapIndex]] = [waiting[swapIndex], waiting[index]];
      const waitingIds = new Set(waiting);
      setRouteQueues((prev) => {
        const current = prev[routeId];
        if (!current) return prev;
        return {
          ...prev,
          [routeId]: {
            ...current,
            order: [
              ...waiting,
              ...current.order.filter((id) => !waitingIds.has(id)),
            ],
          },
        };
      });
      const route = getRoute(routeId);
      const vehicle = vehicles.find((entry) => entry.vehicleId === vehicleId);
      addAudit({
        actor: actorName,
        routeLabel: route?.name ?? routeId,
        action: `${vehicle?.plateNumber ?? vehicleId} moved ${direction < 0 ? "up" : "down"} in the local queue`,
      });
    },
    [addAudit, routeQueues, vehicles]
  );

  const moveVehicleUp: StoreActions["moveVehicleUp"] = useCallback(
    (routeId, vehicleId, actorName) => moveRouteVehicle(routeId, vehicleId, -1, actorName),
    [moveRouteVehicle]
  );

  const moveVehicleDown: StoreActions["moveVehicleDown"] = useCallback(
    (routeId, vehicleId, actorName) => moveRouteVehicle(routeId, vehicleId, 1, actorName),
    [moveRouteVehicle]
  );

  const setMaintenance: StoreActions["setMaintenance"] = useCallback(
    (routeId, vehicleId, actorName) => {
      const vehicle = vehicles.find((entry) => entry.vehicleId === vehicleId);
      const route = getRoute(routeId);
      const queue = routeQueues[routeId];
      if (
        !route ||
        vehicle?.corridorId !== route.corridorId ||
        !queue ||
        queue.statusByVehicleId[vehicleId] !== "WAITING"
      ) {
        return;
      }
      setRouteQueues((prev) => {
        const queue = prev[routeId];
        if (!queue) return prev;
        return {
          ...prev,
          [routeId]: {
            ...queue,
            statusByVehicleId: {
              ...queue.statusByVehicleId,
              [vehicleId]: "MAINTENANCE",
            },
          },
        };
      });
      if (vehicle) {
        addAudit({
          actor: actorName,
          routeLabel: route.name,
          action: `${vehicle.plateNumber} placed on maintenance hold`,
        });
      }
    },
    [addAudit, routeQueues, vehicles]
  );

  const clearMaintenance: StoreActions["clearMaintenance"] = useCallback(
    (routeId, vehicleId, actorName) => {
      const vehicle = vehicles.find((entry) => entry.vehicleId === vehicleId);
      const route = getRoute(routeId);
      const queue = routeQueues[routeId];
      if (
        !route ||
        vehicle?.corridorId !== route.corridorId ||
        !queue ||
        queue.statusByVehicleId[vehicleId] !== "MAINTENANCE"
      ) {
        return;
      }
      setRouteQueues((prev) => {
        const queue = prev[routeId];
        if (!queue) return prev;
        return {
          ...prev,
          [routeId]: {
            order: [...queue.order.filter((id) => id !== vehicleId), vehicleId],
            statusByVehicleId: {
              ...queue.statusByVehicleId,
              [vehicleId]: "WAITING",
            },
          },
        };
      });
      if (vehicle) {
        addAudit({
          actor: actorName,
          routeLabel: route.name,
          action: `${vehicle.plateNumber} cleared from maintenance and re-queued`,
        });
      }
    },
    [addAudit, routeQueues, vehicles]
  );

  // ── trip actions ──────────────────────────────────────────────────────────

  const assignVehicle: StoreActions["assignVehicle"] = useCallback(
    (tripId, vehicleId, fareEtb, actorName) => {
      const trip = trips.find((entry) => entry.tripId === tripId);
      const route = trip ? getRoute(trip.routeId) : undefined;
      const vehicle = vehicles.find((entry) => entry.vehicleId === vehicleId);
      if (!trip || !route || !vehicle) return "Trip, route, or vehicle not found";
      if (trip.vehicleId) return "This trip already has a vehicle assigned";
      if (vehicle.corridorId !== route.corridorId) {
        return "Choose a vehicle from this route's shared corridor fleet";
      }
      if (routeQueues[route.routeId]?.statusByVehicleId[vehicleId] !== "WAITING") {
        return "This vehicle is not waiting in this terminal's queue";
      }

      setTrips((prev) =>
        prev.map((entry) =>
          entry.tripId === tripId
            ? {
                ...entry,
                vehicleId,
                fareEtb,
                totalSeats: vehicle.seatCapacity,
                remainingSeats: vehicle.seatCapacity,
                status: "OPEN" as TripStatus,
              }
            : entry
        )
      );
      setRouteQueues((prev) => ({
        ...prev,
        [route.routeId]: {
          ...prev[route.routeId],
          statusByVehicleId: {
            ...prev[route.routeId].statusByVehicleId,
            [vehicleId]: "ASSIGNED",
          },
        },
      }));
      addAudit({
        actor: actorName,
        routeLabel: route.name,
        action: `Assigned ${vehicle.plateNumber} at ${formatTime(trip.launchHour, trip.launchMinute)}`,
      });
      return null;
    },
    [addAudit, routeQueues, trips, vehicles]
  );

  const addTripForRoute: StoreActions["addTripForRoute"] = useCallback(
    (routeId, travelDay, launchHour, launchMinute, periodLabel, actorName) => {
      const route = getRoute(routeId);
      const newTrip: AdminTrip = {
        tripId: nextTripId(),
        routeId,
        vehicleId: null,
        travelDay,
        launchHour,
        launchMinute,
        periodLabel,
        fareEtb: route?.defaultFareBus ?? 0,
        totalSeats: 0,
        remainingSeats: 0,
        status: "SCHEDULED",
        paidSeats: 0,
        lockedSeats: 0,
      };
      setTrips((prev) => [...prev, newTrip]);
      addAudit({ actor: actorName, routeLabel: route?.name ?? "—", action: `New trip slot added: ${route?.name} ${formatTime(launchHour, launchMinute)} (${travelDay})` });
    },
    [addAudit]
  );

  const removeTripSlot: StoreActions["removeTripSlot"] = useCallback(
    (tripId, actorName) => {
      const trip = trips.find((entry) => entry.tripId === tripId);
      if (!trip) return;
      const route = getRoute(trip.routeId);
      setTrips((prev) => prev.filter((entry) => entry.tripId !== tripId));
      const vehicleId = trip.vehicleId;
      if (vehicleId) {
        setRouteQueues((prev) => {
          const queue = prev[trip.routeId];
          if (!queue) return prev;
          return {
            ...prev,
            [trip.routeId]: {
              order: [...queue.order.filter((id) => id !== vehicleId), vehicleId],
              statusByVehicleId: {
                ...queue.statusByVehicleId,
                [vehicleId]: "WAITING",
              },
            },
          };
        });
      }
      addAudit({
        actor: actorName,
        routeLabel: route?.name ?? "—",
        action: `Trip slot removed: ${route?.name} ${formatTime(trip.launchHour, trip.launchMinute)}`,
      });
    },
    [addAudit, trips]
  );

  const swapVehicle: StoreActions["swapVehicle"] = useCallback(
    (tripId, newVehicleId, reason, actorName) => {
      const t = trips.find((x) => x.tripId === tripId);
      const route = t ? getRoute(t.routeId) : undefined;
      const newV = vehicles.find((x) => x.vehicleId === newVehicleId);
      if (!t || !route || !newV) return "Trip or vehicle not found";
      if (newV.corridorId !== route.corridorId) {
        return "Choose a replacement from this route's shared corridor fleet";
      }
      if (routeQueues[route.routeId]?.statusByVehicleId[newVehicleId] !== "WAITING") {
        return "The replacement vehicle is not waiting in this terminal's queue";
      }
      const occupied = t.paidSeats + t.lockedSeats;
      if (newV.seatCapacity < occupied) {
        return `${newV.plateNumber} only has ${newV.seatCapacity} seats but ${occupied} are paid/locked. Choose a larger vehicle.`;
      }
      const oldVehicleId = t.vehicleId;
      setTrips((prev) =>
        prev.map((x) =>
          x.tripId === tripId
            ? { ...x, vehicleId: newVehicleId, totalSeats: newV.seatCapacity, remainingSeats: newV.seatCapacity - occupied }
            : x
        )
      );
      setRouteQueues((prev) => {
        const queue = prev[route.routeId];
        if (!queue) return prev;
        const statusByVehicleId = {
          ...queue.statusByVehicleId,
          [newVehicleId]: "ASSIGNED" as QueueStatus,
        };
        if (oldVehicleId) {
          statusByVehicleId[oldVehicleId] =
            reason === "BREAKDOWN" ? "MAINTENANCE" : "WAITING";
        }
        return {
          ...prev,
          [route.routeId]: {
            order:
              oldVehicleId && reason !== "BREAKDOWN"
                ? [...queue.order.filter((id) => id !== oldVehicleId), oldVehicleId]
                : queue.order,
            statusByVehicleId,
          },
        };
      });
      const oldPlate = vehicles.find((x) => x.vehicleId === oldVehicleId)?.plateNumber ?? "—";
      addAudit({ actor: actorName, routeLabel: route.name, action: `Swap: ${oldPlate} → ${newV.plateNumber} (${reason}). SMS queued.` });
      return null;
    },
    [addAudit, routeQueues, trips, vehicles]
  );

  const setDelay: StoreActions["setDelay"] = useCallback(
    (tripId, minutes, actorName) => {
      setTrips((prev) =>
        prev.map((t) =>
          t.tripId === tripId ? { ...t, status: "DELAYED" as TripStatus, delayMinutes: minutes } : t
        )
      );
      const t = trips.find((x) => x.tripId === tripId);
      const route = t ? getRoute(t.routeId) : null;
      addAudit({ actor: actorName, routeLabel: route?.name ?? "—", action: `Delay +${minutes} min on ${route?.name} ${t ? formatTime(t.launchHour, t.launchMinute) : ""}. SMS sent.` });
    },
    [addAudit, trips]
  );

  const cancelTrip: StoreActions["cancelTrip"] = useCallback(
    (tripId, reason, actorName) => {
      const trip = trips.find((entry) => entry.tripId === tripId);
      if (!trip) return;
      const route = getRoute(trip.routeId);
      setTrips((prev) =>
        prev.map((entry) =>
          entry.tripId === tripId
            ? { ...entry, status: "CANCELLED" as TripStatus }
            : entry
        )
      );
      const vehicleId = trip.vehicleId;
      if (vehicleId) {
        setRouteQueues((prev) => {
          const queue = prev[trip.routeId];
          if (!queue) return prev;
          return {
            ...prev,
            [trip.routeId]: {
              order: [...queue.order.filter((id) => id !== vehicleId), vehicleId],
              statusByVehicleId: {
                ...queue.statusByVehicleId,
                [vehicleId]: "WAITING",
              },
            },
          };
        });
      }
      addAudit({
        actor: actorName,
        routeLabel: route?.name ?? "—",
        action: `Trip CANCELLED: ${route?.name} ${formatTime(trip.launchHour, trip.launchMinute)}. Reason: ${reason}. Auto-refund queued.`,
      });
    },
    [addAudit, trips]
  );

  const issueWalkinTicket: StoreActions["issueWalkinTicket"] = useCallback(
    (tripId, name, phone, qty, actorName) => {
      const t = trips.find((x) => x.tripId === tripId);
      if (!t) return "Trip not found";
      if (t.remainingSeats < qty) return `Only ${t.remainingSeats} seats available`;
      const route = getRoute(t.routeId);
      setTrips((prev) =>
        prev.map((x) =>
          x.tripId === tripId
            ? {
                ...x,
                remainingSeats: x.remainingSeats - qty,
                paidSeats: x.paidSeats + qty,
                status: x.remainingSeats - qty === 0 ? ("FULL" as TripStatus) : x.status,
              }
            : x
        )
      );
      addAudit({ actor: actorName, routeLabel: route?.name ?? "—", action: `Walk-in CASH ticket: ${name} (${phone}) × ${qty} → ${route?.name} ${formatTime(t.launchHour, t.launchMinute)}` });
      return null;
    },
    [addAudit, trips]
  );

  const createSupportThread: StoreActions["createSupportThread"] = useCallback(
    (input) => {
      if (!catalogHasTerminal(input.terminalId)) {
        return { error: "Choose a valid terminal." };
      }
      if (!input.requesterName.trim()) return { error: "Enter your name." };
      if (input.requesterRole === "PASSENGER" && !input.requesterContact.trim()) {
        return { error: "Enter a phone number so the terminal can contact you." };
      }
      if (!input.subject.trim() || input.subject.length > 120) {
        return { error: "Enter a subject (up to 120 characters)." };
      }
      if (!input.firstMessage.trim() || input.firstMessage.length > 2000) {
        return { error: "Enter a message (up to 2,000 characters)." };
      }

      const now = new Date().toISOString();
      const thread: SupportThread = {
        threadId: `SUP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        terminalId: input.terminalId,
        requesterRole: input.requesterRole,
        requesterName: input.requesterName.trim(),
        requesterContact: input.requesterContact.trim(),
        lookupCode: `DEMO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        subject: input.subject.trim(),
        status: "OPEN",
        messages: [
          {
            messageId: `MSG-${Date.now()}`,
            senderRole: input.requesterRole,
            senderName: input.requesterName.trim(),
            body: input.firstMessage.trim(),
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      setSupportThreads((prev) => [thread, ...prev]);
      return { thread };
    },
    []
  );

  return (
    <StoreCtx.Provider
      value={{
        vehicles,
        routeQueues,
        trips,
        audit,
        supportThreads,
        getRouteVehicles,
        addVehicle,
        addVehicleToQueue,
        moveVehicleUp,
        moveVehicleDown,
        setMaintenance,
        clearMaintenance,
        assignVehicle,
        addTripForRoute,
        removeTripSlot,
        swapVehicle,
        setDelay,
        cancelTrip,
        issueWalkinTicket,
        createSupportThread,
      }}
    >
      {persistenceError ? (
        <div
          role="alert"
          style={{
            position: "fixed",
            zIndex: 1000,
            bottom: 12,
            left: 12,
            right: 12,
            padding: "10px 14px",
            background: "#fff1f0",
            color: "#8f231d",
            border: "1px solid #e6aaa6",
            borderRadius: 8,
            fontSize: 13,
          }}
        >
          Local demo storage warning: {persistenceError}
        </div>
      ) : null}
      {children}
    </StoreCtx.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore must be used inside <StoreProvider>");
  return ctx;
}
