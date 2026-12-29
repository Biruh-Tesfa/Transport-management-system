"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type AdminTrip, type AdminVehicle } from "@/lib/store";
import { formatTime, type VehicleType } from "@/lib/data";
import { getDefaultDepartureHour, getEthiopiaTravelDate } from "@/lib/service-day";
import { catalogGetRoute, catalogGetRouteBetween, catalogTerminalName, useRouteCatalog } from "@/lib/route-catalog";
import type { TripStatus } from "@/lib/data";
import DemoLogoutButton from "@/app/components/demo-logout-button";
import { signOutStaff, useStaffSession } from "@/lib/use-staff-session";

type ApiTrip = AdminTrip & { travelDay: "today" | "tomorrow" };

type AdminApiResponse = {
  error?: string;
  trips?: Array<{
    trip_id: string; vehicle_id: string | null; departure_at: string;
    fare_etb: string; total_seats: number; remaining_seats: number;
    status: TripStatus; delay_minutes: number | null; auto_assigned: boolean;
    plate_number: string | null; vehicle_type: VehicleType | null;
    seat_capacity: number | null; mahberat_name: string | null;
  }>;
  queue?: Array<{
    vehicle_id: string; queue_position: number; status: string;
    plate_number: string; vehicle_type: VehicleType; seat_capacity: number;
    mahberat_name: string; driver_name: string | null; driver_phone: string | null;
  }>;
  audit?: Array<{ audit_id: string; actor_label: string; action: string; created_at: string }>;
};

async function readApiResponse(response: Response) {
  const text = await response.text();
  let data: AdminApiResponse = {};
  if (text) {
    try {
      data = JSON.parse(text) as AdminApiResponse;
    } catch {
      throw new Error(`Server returned an invalid response (${response.status}).`);
    }
  }
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  if (!text) throw new Error(`Server returned an empty response (${response.status}).`);
  return data;
}

function periodFor(h: number): string {
  if (h >= 1 && h <= 11)  return "ጠዋት";
  if (h >= 12 && h <= 17) return "ቀን";
  if (h >= 18 && h <= 21) return "ማታ";
  return "ሌሊት";
}

type AdminDashboardData = {
  trips: ApiTrip[];
  vehicles: AdminVehicle[];
  audit: NonNullable<AdminApiResponse["audit"]>;
};

async function loadAdminData(routeId: string, corridorId: string): Promise<AdminDashboardData> {
  const [todayRes, tomorrowRes, queueRes, auditRes] = await Promise.all([
    fetch(`/api/admin/trips?routeId=${encodeURIComponent(routeId)}&day=today`, { cache: "no-store" }),
    fetch(`/api/admin/trips?routeId=${encodeURIComponent(routeId)}&day=tomorrow`, { cache: "no-store" }),
    fetch(`/api/admin/queue/${encodeURIComponent(routeId)}`, { cache: "no-store" }),
    fetch(`/api/admin/audit/${encodeURIComponent(routeId)}`, { cache: "no-store" }),
  ]);
  const [todayJson, tomorrowJson, queueJson, auditJson] = await Promise.all([
    readApiResponse(todayRes), readApiResponse(tomorrowRes),
    readApiResponse(queueRes), readApiResponse(auditRes),
  ]);
  const mapTrip = (row: NonNullable<AdminApiResponse["trips"]>[number], travelDay: "today" | "tomorrow"): ApiTrip => {
    const date = new Date(row.departure_at);
    const hour = Number(new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Addis_Ababa", hour: "2-digit", hourCycle: "h23",
    }).format(date));
    const minute = Number(new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Addis_Ababa", minute: "2-digit",
    }).format(date));
    return {
      tripId: row.trip_id,
      routeId,
      vehicleId: row.vehicle_id,
      travelDay,
      launchHour: hour,
      launchMinute: minute,
      periodLabel: periodFor(hour),
      fareEtb: Number(row.fare_etb),
      totalSeats: row.total_seats,
      remainingSeats: row.remaining_seats,
      paidSeats: row.total_seats - row.remaining_seats,
      lockedSeats: 0,
      status: row.status,
      delayMinutes: row.delay_minutes ?? undefined,
      autoAssigned: row.auto_assigned,
    };
  };
  return {
    trips: [
      ...(todayJson.trips ?? []).map((row) => mapTrip(row, "today")),
      ...(tomorrowJson.trips ?? []).map((row) => mapTrip(row, "tomorrow")),
    ],
    vehicles: (queueJson.queue ?? []).map((row): AdminVehicle => ({
      vehicleId: row.vehicle_id,
      corridorId,
      plateNumber: row.plate_number,
      type: row.vehicle_type,
      seatCapacity: row.seat_capacity,
      mahberat: row.mahberat_name,
      queueStatus: row.status as AdminVehicle["queueStatus"],
      queuePosition: row.queue_position,
      driverName: row.driver_name ?? undefined,
      driverPhone: row.driver_phone ?? undefined,
    })),
    audit: auditJson.audit ?? [],
  };
}

function statusClass(s: TripStatus) {
  if (s === "OPEN")      return "status-pill green";
  if (s === "DELAYED")   return "status-pill amber";
  if (s === "FULL")      return "status-pill amber";
  if (s === "CANCELLED") return "status-pill red";
  return "status-pill";
}

type ModalKind =
  | { kind: "addVehicle" }
  | { kind: "assign"; tripId: string }
  | { kind: "swap";   tripId: string }
  | { kind: "delay";  tripId: string }
  | { kind: "cancel"; tripId: string }
  | { kind: "walkin" }
  | { kind: "addTrip"; travelDay: "today" | "tomorrow" }
  | null;

export default function RouteAdminClient({ routeId }: { routeId: string }) {
  const catalog = useRouteCatalog();
  const route = catalogGetRoute(routeId);
  const router = useRouter();

  const staff = useStaffSession();
  const ownRouteId = staff.status === "admin" ? catalogGetRouteBetween(staff.from, staff.to)?.routeId : undefined;
  // Admins open their own route. Super-admins open any route from their terminal.
  const adminAccess = ownRouteId === routeId;
  const superAdminAccess = staff.status === "super_admin" && route?.originTerminalId === staff.terminal;
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"today" | "tomorrow">("today");
  const [modal, setModal] = useState<ModalKind>(null);
  const [flash, setFlash] = useState("");
  const [flashError, setFlashError] = useState("");
  const [processingVehicleId, setProcessingVehicleId] = useState<string | null>(null);
  const [showAllQueue, setShowAllQueue] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [assignVehicleId, setAssignVehicleId] = useState("");
  const [assignFare, setAssignFare] = useState("");
  const [swapVehicleId, setSwapVehicleId] = useState("");
  const [swapReason, setSwapReason] = useState("BREAKDOWN");
  const [delayMin, setDelayMin] = useState("30");
  const [cancelReason, setCancelReason] = useState("");
  const [walkinName, setWalkinName] = useState("");
  const [walkinPhone, setWalkinPhone] = useState("");
  const [walkinQty, setWalkinQty] = useState(1);
  const [walkinTripId, setWalkinTripId] = useState("");
  const [newHour, setNewHour] = useState("6");
  const [newMinute, setNewMinute] = useState("0");
  const [newPlate, setNewPlate] = useState("");
  const [newType, setNewType] = useState<VehicleType>("BUS");
  const [newCapacity, setNewCapacity] = useState("45");
  const [newMahberat, setNewMahberat] = useState("");
  const [newDriverName, setNewDriverName] = useState("");
  const [newDriverPhone, setNewDriverPhone] = useState("");
  const [driverAgreed, setDriverAgreed] = useState(false);
  const [trips, setTrips] = useState<ApiTrip[]>([]);
  const [routeVehicles, setRouteVehicles] = useState<AdminVehicle[]>([]);
  const [apiAudit, setApiAudit] = useState<Array<{ audit_id: string; actor_label: string; action: string; created_at: string }>>([]);
  const [showAllAudit, setShowAllAudit] = useState(false);

  const reloadAdminData = async () => {
    const data = await loadAdminData(routeId, route?.corridorId ?? "");
    setTrips(data.trips);
    setRouteVehicles(data.vehicles);
    setApiAudit(data.audit);
  };

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let loadedOnce = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const data = await loadAdminData(routeId, route?.corridorId ?? "");
        if (!active) return;
        setTrips(data.trips);
        setRouteVehicles(data.vehicles);
        setApiAudit(data.audit);
        loadedOnce = true;
      } catch (error) {
        if (active && !loadedOnce) {
          setFlashError(error instanceof Error ? error.message : "Could not load admin data.");
        }
        console.error("Admin dashboard refresh failed:", error);
      } finally {
        inFlight = false;
      }
    };
    void load();

    // Keep the open dashboard in sync with the 6:00 AM EAT rollover (and with
    // other staff actions) so returned vehicles appear without a manual reload.
    const refreshOnVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const intervalId = window.setInterval(refreshOnVisible, 30_000);
    document.addEventListener("visibilitychange", refreshOnVisible);
    window.addEventListener("focus", refreshOnVisible);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshOnVisible);
      window.removeEventListener("focus", refreshOnVisible);
    };
  }, [routeId, route?.corridorId]);

  useEffect(() => {
    if (staff.status === "loading" || adminAccess || superAdminAccess) return;
    if (staff.status === "none") router.replace("/sign-in");
    // Wait for the database catalog before deciding a route is not allowed.
    else if (!catalog.loaded) return;
    else if (staff.status === "super_admin") router.replace("/super-admin");
    else if (ownRouteId) router.replace("/admin");
  }, [adminAccess, catalog.loaded, ownRouteId, router, staff.status, superAdminAccess]);

  if (!route) {
    return (
      <main className="portal">
        <div className="portal-layout">
          <h1>Route not found</h1>
          <Link href="/admin">Back to my terminal dashboard</Link>
        </div>
      </main>
    );
  }

  if (!adminAccess && !superAdminAccess) {
    return <main className="auth-screen"><p role="status">Loading terminal dashboard...</p></main>;
  }

  const actorName =
    staff.status === "admin" || staff.status === "super_admin" ? staff.name : "Terminal staff";
  const showOk  = (m: string) => { setFlash(m);      setTimeout(() => setFlash(""),      4000); };
  const showErr = (m: string) => { setFlashError(m); setTimeout(() => setFlashError(""), 6000); };

  const routeTrips     = trips.filter((t) => t.routeId === routeId);
  const todayTrips     = routeTrips.filter((t) => t.travelDay === "today");
  const tomorrowTrips  = routeTrips.filter((t) => t.travelDay === "tomorrow");
  const displayTrips   = activeTab === "today" ? todayTrips : tomorrowTrips;
  // Cancelled departures are still listed (greyed out) but must not inflate the
  // trip, vehicle, or seat totals the admin reads at a glance.
  const activeTrips = (list: ApiTrip[]) => list.filter((t) => t.status !== "CANCELLED");

  const queuedVehicles = routeVehicles
    .filter((v) => v.queueStatus === "WAITING" && !v.removedFromQueue)
    .sort((a, b) => a.queuePosition - b.queuePosition);
  const maintenanceVehicles = routeVehicles.filter((vehicle) => vehicle.queueStatus === "MAINTENANCE");
  const offQueueVehicles = routeVehicles.filter(
    (vehicle) => vehicle.queueStatus === "OFF_QUEUE" && !vehicle.removedFromQueue
  );


  // ── handlers ───────────────────────────────────────────────────────────────

  const apiRequest = async (url: string, method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await readApiResponse(response);
    console.log(`API ${method} ${url} response:`, result);
    return result;
  };

  const handleAddVehicle = async () => {
    const capacity = Number.parseInt(newCapacity, 10);
    if (!driverAgreed) {
      showErr("Call the driver outside the app and record a vehicle only after they agree.");
      return;
    }
    if (!newDriverName.trim() || !newDriverPhone.trim() || !newPlate.trim() || !newMahberat.trim() || !capacity || capacity < 1) {
      showErr("Enter the driver's name and phone, plate, Mahberat, and valid seat capacity.");
      return;
    }

    setIsProcessing(true);
    try {
      await apiRequest("/api/admin/vehicles", "POST", {
        plateNumber: newPlate.trim().toUpperCase(),
        type: newType,
        seatCapacity: capacity,
        mahberatName: newMahberat.trim(),
        driverName: newDriverName.trim(),
        driverPhone: newDriverPhone.trim(),
        routeId,
        terminalId: route?.originTerminalId,
        actorLabel: actorName,
      });
    } catch (error) {
      showErr(error instanceof Error ? error.message : "Could not add vehicle.");
      return;
    } finally {
      setIsProcessing(false);
    }

    showOk(`${newPlate.trim().toUpperCase()} added to the queue. Assign a departure when ready.`);
    setModal(null);
    setNewDriverName("");
    setNewDriverPhone("");
    setNewPlate("");
    setNewType("BUS");
    setNewCapacity("45");
    setNewMahberat("");
    setDriverAgreed(false);
    await reloadAdminData();
  };

  const handleQueueVehicle = async (vehicleId: string) => {
    setIsProcessing(true);
    try {
      await apiRequest(`/api/admin/vehicles/${encodeURIComponent(vehicleId)}/queue`, "POST", {
        routeId,
        terminalId: route?.originTerminalId,
        actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) {
      showErr(error instanceof Error ? error.message : "Could not add vehicle to queue.");
      return;
    } finally {
      setIsProcessing(false);
    }
    showOk("Driver added to the end of this terminal's queue. Assign a departure next.");
  };

  const handleAssign = async () => {
    if (modal?.kind !== "assign" || !assignVehicleId) return;
    const fare = parseFloat(assignFare);
    if (!fare || fare <= 0) { showErr("Enter a valid fare."); return; }
    setIsProcessing(true);
    try {
      await apiRequest(`/api/admin/trips/${encodeURIComponent(modal.tripId)}/assign`, "POST", {
        vehicleId: assignVehicleId, fareEtb: fare,
        terminalId: route?.originTerminalId, actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not assign vehicle."); return; } finally {
      setIsProcessing(false);
    }
    const v = routeVehicles.find((x) => x.vehicleId === assignVehicleId);
    showOk(`${v?.plateNumber} assigned. Trip is now OPEN for booking.`);
    setModal(null); setAssignVehicleId(""); setAssignFare("");
  };

  const handleAddTrip = async () => {
    if (modal?.kind !== "addTrip") return;
    const travelDay = modal.travelDay;
    const h = parseInt(newHour, 10);
    const m = parseInt(newMinute, 10);
    if (isNaN(h) || h < 0 || h > 23 || isNaN(m) || m < 0 || m > 59) { showErr("Enter a valid time."); return; }
    try {
      const now = new Date();
      const localDate = getEthiopiaTravelDate(travelDay, now);
      const departure = new Date(Date.UTC(
        localDate.getUTCFullYear(),
        localDate.getUTCMonth(),
        localDate.getUTCDate(),
        h - 3,
        m
      ));
      if (departure <= now) {
        showErr("That departure time has passed. Choose a future time or schedule it for tomorrow.");
        return;
      }
      setIsProcessing(true);
      await apiRequest("/api/admin/trips", "POST", {
        routeId, departureAt: departure.toISOString(), fareEtb: route.defaultFareBus,
        terminalId: route?.originTerminalId, actorLabel: actorName,
      });
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not add trip."); return; } finally {
      setIsProcessing(false);
    }
    showOk(`Trip slot added for ${formatTime(h, m)} (${travelDay}). Assign a vehicle to open it.`);
    setModal(null); setNewHour("6"); setNewMinute("0");
    try {
      await reloadAdminData();
    } catch (error) {
      showErr(`Departure created, but the list could not refresh: ${error instanceof Error ? error.message : "Unknown error."}`);
    }
  };

  const handleSwap = async () => {
    if (modal?.kind !== "swap" || !swapVehicleId) return;
    setIsProcessing(true);
    try {
      await apiRequest(`/api/admin/trips/${encodeURIComponent(modal.tripId)}/swap`, "POST", {
        newVehicleId: swapVehicleId, reason: swapReason,
        terminalId: route?.originTerminalId, actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not swap vehicle."); return; } finally {
      setIsProcessing(false);
    }
    showOk(`Swap done. SMS alerts queued.`);
    setModal(null); setSwapVehicleId(""); setSwapReason("BREAKDOWN");
  };

  const handleDelay = async () => {
    if (modal?.kind !== "delay") return;
    const mins = parseInt(delayMin, 10);
    if (!mins || mins < 1) { showErr("Enter a valid delay."); return; }
    setIsProcessing(true);
    try {
      await apiRequest(`/api/admin/trips/${encodeURIComponent(modal.tripId)}/delay`, "POST", {
        delayMinutes: mins, terminalId: route?.originTerminalId, actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not set delay."); return; } finally {
      setIsProcessing(false);
    }
    showOk(`Delay set. SMS dispatched.`);
    setModal(null);
  };

  const handleCancel = async () => {
    if (modal?.kind !== "cancel" || !cancelReason.trim()) return;
    setIsProcessing(true);
    try {
      await apiRequest(`/api/admin/trips/${encodeURIComponent(modal.tripId)}/cancel`, "POST", {
        reason: cancelReason, terminalId: route?.originTerminalId, actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not cancel trip."); return; } finally {
      setIsProcessing(false);
    }
    showOk(`Trip cancelled. Auto-refunds queued.`);
    setModal(null); setCancelReason("");
  };

  const handleWalkin = async () => {
    if (!walkinTripId || !walkinName.trim() || !walkinPhone.trim()) return;
    setIsProcessing(true);
    try {
      await apiRequest("/api/admin/walkin", "POST", {
        tripId: walkinTripId, buyerName: walkinName, buyerPhone: walkinPhone,
        passengerNames: [walkinName.trim()], quantity: walkinQty,
        terminalId: route?.originTerminalId, actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not issue ticket."); return; } finally {
      setIsProcessing(false);
    }
    showOk(`Walk-in ticket issued for ${walkinName}.`);
    setModal(null); setWalkinName(""); setWalkinPhone(""); setWalkinQty(1); setWalkinTripId("");
  };

  const handleRemoveTrip = async (tripId: string) => {
    setIsProcessing(true);
    try {
      await apiRequest(`/api/admin/trips/${encodeURIComponent(tripId)}`, "DELETE", {
        terminalId: route?.originTerminalId, actorLabel: actorName,
      });
      await reloadAdminData();
    } catch (error) { showErr(error instanceof Error ? error.message : "Could not remove trip."); return; } finally {
      setIsProcessing(false);
    }
    showOk("Trip slot removed and vehicle returned to queue.");
  };

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <main className="portal">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" href={superAdminAccess ? "/super-admin" : "/admin"} aria-label={`${route.name} admin dashboard`}>
            <span className="brand-mark"><span /></span>
            <span><strong>Menaheriya</strong><small>{route.name} {superAdminAccess ? "Super-admin" : "Admin"}</small></span>
          </Link>
          <nav id="staff-nav" className={menuOpen ? "primary-nav is-open" : "primary-nav"} aria-label="Main navigation">
            <Link className="nav-link" href={superAdminAccess ? "/" : "/passanger"}>Passenger view</Link>
            <Link className="nav-link active" href="/admin">My dashboard</Link>
          </nav>
          <div className="header-actions">
            {superAdminAccess ? (
              <button
                className="logout-button"
                type="button"
                onClick={async () => {
                  await signOutStaff();
                  router.replace("/sign-in");
                }}
              >
                Sign out
              </button>
            ) : <DemoLogoutButton />}
            <button
              type="button"
              className="nav-toggle"
              aria-label="Menu"
              aria-expanded={menuOpen}
              aria-controls="staff-nav"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>

      <div className="portal-layout">
        <div style={{ width: "80%", margin: "0 auto" }}>
        <div className="portal-heading">
          <div>
            <p className="eyebrow">{route.name} · {route.destinationAm} · {route.distanceKm} km</p>
            <h1>{actorName} — Terminal Operations</h1>
          </div>
        </div>

        {flash     && <div role="status" style={{ background:"var(--success-soft)",border:"1px solid color-mix(in oklch, var(--success) 24%, var(--border))",borderRadius:8,padding:"10px 16px",marginBottom:14,color:"var(--success-ink)",fontSize:13,fontWeight:700 }}>✓ {flash}</div>}
        {flashError && <div role="alert"  style={{ background:"var(--danger-soft)",border:"1px solid color-mix(in oklch, var(--danger) 24%, var(--border))",borderRadius:8,padding:"10px 16px",marginBottom:14,color:"var(--danger-ink)",fontSize:13,fontWeight:700 }}>⚠ {flashError}</div>}

        <div className="metric-grid">
          <div className="metric-card">
            <span>Today&apos;s vehicles</span>
            <strong>{activeTrips(todayTrips).filter((t) => t.vehicleId).length}</strong>
            <em>{activeTrips(todayTrips).reduce((s, t) => s + (t.vehicleId ? t.totalSeats : 0), 0)} total seats</em>
          </div>
          <div className="metric-card">
            <span>Tickets sold today</span>
            <strong>{activeTrips(todayTrips).reduce((s, t) => s + t.paidSeats, 0)}</strong>
            <em>{activeTrips(todayTrips).filter((t) => t.status === "DELAYED").length} delayed</em>
          </div>
          <div className="metric-card">
            <span>Tomorrow&apos;s vehicles</span>
            <strong>{activeTrips(tomorrowTrips).filter((t) => t.vehicleId).length}</strong>
            <em style={{ color: activeTrips(tomorrowTrips).filter((t) => !t.vehicleId).length > 0 ? "var(--danger-ink)" : "var(--success)" }}>
              {activeTrips(tomorrowTrips).filter((t) => !t.vehicleId).length} unassigned
            </em>
          </div>
          <div className="metric-card">
            <span>Default fares</span>
            <strong>{route.defaultFareBus} <small style={{ fontSize:13,fontWeight:700,color:"var(--muted-foreground)" }}>ETB · Bus</small></strong>
            <em style={{ color:"var(--muted-foreground)" }}>{route.defaultFareMinibus} ETB · Minibus</em>
          </div>
        </div>

        {/* day tabs */}
        <div style={{ display:"flex", gap:8, marginBottom:12 }}>
          {(["today","tomorrow"] as const).map((day) => {
            const count = (day === "today" ? todayTrips : tomorrowTrips).filter((t) => !t.vehicleId).length;
            return (
              <button key={day} onClick={() => setActiveTab(day)} style={{ position:"relative",height:38,border:"1px solid",borderRadius:7,padding:"0 18px",fontWeight:800,cursor:"pointer",background:activeTab===day?"var(--header-bg)":"var(--card)",color:activeTab===day?"var(--card)":"var(--muted-foreground)",borderColor:activeTab===day?"var(--header-bg)":"var(--border)" }}>
                {day === "today" ? "Today" : "Tomorrow"}
                {count > 0 && <span style={{ position:"absolute",top:-6,right:-6,background:"var(--danger)",color:"var(--card)",borderRadius:"50%",width:18,height:18,fontSize:10,display:"grid",placeItems:"center",fontWeight:900 }}>{count}</span>}
              </button>
            );
          })}
          <button className="primary-small" style={{ marginLeft:"auto" }} onClick={() => {
            const hour = getDefaultDepartureHour(activeTab);
            if (hour === null) {
              showErr("No future departure hour remains today. Choose Tomorrow instead.");
              return;
            }
            setNewHour(String(hour));
            setNewMinute("0");
            setModal({ kind:"addTrip", travelDay:activeTab });
          }}>
            + Add {activeTab === "today" ? "today's" : "tomorrow's"} departure
          </button>
        </div>

        <div className="portal-grid" style={{ gridTemplateColumns: "1fr" }}>
          {/* vehicles / departures — primary box */}
          <section className="panel" style={{ width: "100%" }}>
            <div className="panel-head-row">
              <h2>{route.name} · {activeTab === "today" ? "Today" : "Tomorrow"}</h2>
              <span className="status-pill">{activeTrips(displayTrips).length} trip{activeTrips(displayTrips).length !== 1 ? "s" : ""}</span>
            </div>

            {displayTrips.length === 0 ? (
              <div className="empty-state">
                <p>No trips scheduled yet for {activeTab}.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr><th>Time</th><th>Vehicle</th><th>Seats</th><th>Fare</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {displayTrips
                      .sort((a, b) => a.launchHour * 60 + a.launchMinute - (b.launchHour * 60 + b.launchMinute))
                      .map((t) => {
                        const v = routeVehicles.find((x) => x.vehicleId === t.vehicleId);
                        const unassigned = !t.vehicleId;
                        const occupied = t.paidSeats + t.lockedSeats;
                        return (
                          <tr key={t.tripId} style={{ opacity: t.status === "CANCELLED" ? 0.45 : 1 }}>
                            <td>
                              <strong>{formatTime(t.launchHour, t.launchMinute)}</strong>{" "}
                              <span style={{ color:"var(--muted-foreground)",fontSize:10 }}>{t.periodLabel}</span>
                              {t.autoAssigned && <span style={{ display:"block",fontSize:9,color:"var(--primary)",fontWeight:700 }}>AUTO</span>}
                            </td>
                            <td>
                              {unassigned
                                ? <span style={{ color:"var(--danger)",fontWeight:700,fontSize:11 }}>Not assigned</span>
                                : <><strong style={{ fontSize:12 }}>{v?.plateNumber}</strong><br/><span style={{ color:"var(--muted-foreground)",fontSize:10 }}>{v?.type==="BUS"?"Bus":"Minibus"} · {v?.seatCapacity} seats · {v?.mahberat}</span></>
                              }
                            </td>
                            <td>
                              {!unassigned
                                ? <><strong style={{ color:t.remainingSeats===0?"var(--warning-ink)":"var(--success)",fontSize:13 }}>{t.remainingSeats}</strong><span style={{ color:"var(--muted-foreground)",fontSize:10 }}> / {t.totalSeats}</span><div style={{ fontSize:9,color:"var(--muted-foreground)",marginTop:2 }}>{t.paidSeats} paid · {t.lockedSeats} locked</div></>
                                : <span style={{ color:"var(--muted-foreground)" }}>—</span>
                              }
                            </td>
                            <td><strong style={{ fontSize:12 }}>{unassigned?"—":`${t.fareEtb} ETB`}</strong></td>
                            <td>
                              {unassigned
                                ? <span className="status-pill red">UNASSIGNED</span>
                                : <span className={statusClass(t.status)}>{t.status}{t.status==="DELAYED"&&t.delayMinutes?` +${t.delayMinutes}m`:""}</span>
                              }
                            </td>
                            <td>
                              <div style={{ display:"flex",gap:4,flexWrap:"wrap" }}>
                                {unassigned && t.status !== "CANCELLED" && (
                                  <button className="primary-small" style={{ fontSize:10,height:28,padding:"0 8px" }} onClick={() => { setAssignVehicleId(""); setAssignFare(String(route.defaultFareBus)); setModal({ kind:"assign", tripId:t.tripId }); }}>Assign</button>
                                )}
                                {unassigned && occupied === 0 && t.status !== "CANCELLED" && (
                                  <button className="danger-small" style={{ fontSize:10,height:28,padding:"0 7px" }} disabled={isProcessing} onClick={() => handleRemoveTrip(t.tripId)}>{isProcessing ? "…" : "Remove"}</button>
                                )}
                                {!unassigned && t.status !== "CANCELLED" && t.status !== "DEPARTED" && (
                                  <>
                                    <button className="checkin-button" style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => { setSwapVehicleId(""); setModal({ kind:"swap", tripId:t.tripId }); }}>Swap</button>
                                    <button className="checkin-button" style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => { setDelayMin("30"); setModal({ kind:"delay", tripId:t.tripId }); }}>Delay</button>
                                    <button className="danger-small"   style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => { setCancelReason(""); setModal({ kind:"cancel", tripId:t.tripId }); }}>Cancel</button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Route audit log + vehicle queue — side by side below the departures box */}
          <div style={{ display:"flex", gap:16, marginTop:16, flexWrap:"wrap", alignItems:"flex-start" }}>
            <section className="panel" style={{ flex:"1 1 0" }}>
              <div className="panel-head-row">
                <h2>Route audit log</h2>
                {apiAudit.length > 10 && (
                  <button
                    className="primary-small"
                    type="button"
                    onClick={() => setShowAllAudit((v) => !v)}
                  >
                    {showAllAudit ? "Show less" : `View all (${apiAudit.length})`}
                  </button>
                )}
              </div>
              <div className="audit-list">
                {(showAllAudit ? apiAudit : apiAudit.slice(0, 10)).map((a) => (
                  <div className="audit-row" key={a.audit_id}>
                    <i />
                    <div>
                      <strong style={{ fontSize:11 }}>{a.action}</strong>
                      <span style={{ fontSize:10,color:"var(--muted-foreground)" }}>{a.actor_label} · {new Date(a.created_at).toLocaleString("en-ET")}</span>
                    </div>
                  </div>
                ))}
                {apiAudit.length === 0 && <p style={{ fontSize:12,color:"var(--muted-foreground)" }}>No actions recorded yet.</p>}
              </div>
            </section>

            <section className="panel" style={{ flex:"1 1 0" }}>
              <div className="panel-head-row">
                <h2>{catalogTerminalName(route.originTerminalId)} vehicle queue</h2>
                <button
                  className="primary-small"
                  type="button"
                  onClick={() => setModal({ kind: "addVehicle" })}
                >
                  + Add vehicle
                </button>
              </div>
              <p style={{ fontSize:11,color:"var(--muted-foreground)",marginTop:0 }}>
                Contact drivers outside the app and add only those who agree to join this queue.
              </p>
              {queuedVehicles.length === 0
                ? <p style={{ fontSize:12,color:"var(--danger-ink)" }}>No vehicles are waiting in this route queue.</p>
                : (showAllQueue ? queuedVehicles : queuedVehicles.slice(0, 6)).map((v, idx) => (
                    <div className="queue-item" key={v.vehicleId}>
                      <span className="queue-number">{idx + 1}</span>
                      <div>
                        <strong>{v.plateNumber}</strong>
                        <span>{v.type==="BUS"?"Bus":"Minibus"} · {v.seatCapacity} seats</span>
                        <span style={{ fontSize:9,color:"var(--muted-foreground)",display:"block" }}>{v.mahberat}</span>
                      </div>
                      <div className="queue-actions">
                        <button className="icon-small" aria-label={`Move ${v.plateNumber} up`} disabled={idx === 0 || processingVehicleId === v.vehicleId} onClick={async () => {
                          setProcessingVehicleId(v.vehicleId);
                          try {
                            await apiRequest(`/api/admin/queue/${encodeURIComponent(routeId)}`, "PATCH", { action:"MOVE_UP", vehicleId:v.vehicleId, terminalId:route.originTerminalId, actorLabel:actorName });
                            await reloadAdminData();
                          } catch (error) {
                            showErr(error instanceof Error ? error.message : "Could not move vehicle.");
                          } finally {
                            setProcessingVehicleId(null);
                          }
                        }}>{processingVehicleId === v.vehicleId ? "…" : "↑"}</button>
                        <button className="icon-small" aria-label={`Move ${v.plateNumber} down`} disabled={idx === queuedVehicles.length - 1 || processingVehicleId === v.vehicleId} onClick={async () => {
                          setProcessingVehicleId(v.vehicleId);
                          try {
                            await apiRequest(`/api/admin/queue/${encodeURIComponent(routeId)}`, "PATCH", { action:"MOVE_DOWN", vehicleId:v.vehicleId, terminalId:route.originTerminalId, actorLabel:actorName });
                            await reloadAdminData();
                          } catch (error) {
                            showErr(error instanceof Error ? error.message : "Could not move vehicle.");
                          } finally {
                            setProcessingVehicleId(null);
                          }
                        }}>{processingVehicleId === v.vehicleId ? "…" : "↓"}</button>
                        <button className="icon-small" title="Remove from queue" disabled={processingVehicleId === v.vehicleId} onClick={async () => {
                          setProcessingVehicleId(v.vehicleId);
                          try {
                            await apiRequest(`/api/admin/vehicles/${encodeURIComponent(v.vehicleId)}/queue/remove`, "POST", { routeId, terminalId: route.originTerminalId, actorLabel: actorName });
                            await reloadAdminData();
                          } catch (error) {
                            showErr(error instanceof Error ? error.message : "Could not remove vehicle.");
                          } finally {
                            setProcessingVehicleId(null);
                          }
                        }} style={{ color: "var(--danger-ink)" }}>{processingVehicleId === v.vehicleId ? "…" : "✕"}</button>
                      </div>
                    </div>
                  ))
              }
              {queuedVehicles.length > 6 && (
                <button className="primary-small" onClick={() => setShowAllQueue((v) => !v)}>
                  {showAllQueue ? "Show less" : `View all (${queuedVehicles.length})`}
                </button>
              )}
              {offQueueVehicles.length ? (
                <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                  <strong style={{ display: "block", fontSize: 12, marginBottom: 8 }}>Agreed drivers not in queue</strong>
                  {offQueueVehicles.map((vehicle) => (
                    <div className="queue-item" key={vehicle.vehicleId}>
                      <span className="queue-number">+</span>
                      <div>
                        <strong>{vehicle.driverName || vehicle.plateNumber}</strong>
                        <span>{vehicle.plateNumber} · {vehicle.type === "BUS" ? "Bus" : "Minibus"} · {vehicle.seatCapacity} seats</span>
                        <span style={{ fontSize: 10, color: "var(--muted-foreground)", display: "block" }}>{vehicle.mahberat}</span>
                        {vehicle.driverPhone ? (
                          <a href={`tel:${vehicle.driverPhone}`} style={{ fontSize: 10 }}>Call {vehicle.driverPhone}</a>
                        ) : null}
                      </div>
                      <button className="checkin-button" disabled={processingVehicleId === vehicle.vehicleId} onClick={async () => {
                        setProcessingVehicleId(vehicle.vehicleId);
                        try {
                          await handleQueueVehicle(vehicle.vehicleId);
                        } finally {
                          setProcessingVehicleId(null);
                        }
                      }}>{processingVehicleId === vehicle.vehicleId ? "…" : "Add to queue"}</button>
                    </div>
                  ))}
                </div>
              ) : null}
              {maintenanceVehicles.map((vehicle) => (
                <div className="queue-item" key={vehicle.vehicleId}>
                  <span className="queue-number">!</span>
                  <div>
                    <strong>{vehicle.plateNumber}</strong>
                    <span>Maintenance · {vehicle.type === "BUS" ? "Bus" : "Minibus"} · {vehicle.seatCapacity} seats</span>
                  </div>
                      <button className="checkin-button" disabled={processingVehicleId === vehicle.vehicleId} onClick={async () => {
                        setProcessingVehicleId(vehicle.vehicleId);
                        try {
                          await apiRequest(`/api/admin/queue/${encodeURIComponent(routeId)}`, "PATCH", { action:"CLEAR_MAINTENANCE", vehicleId:vehicle.vehicleId, terminalId:route.originTerminalId, actorLabel:actorName });
                          await reloadAdminData();
                        } catch (error) {
                          showErr(error instanceof Error ? error.message : "Could not clear maintenance.");
                        } finally {
                          setProcessingVehicleId(null);
                        }
                      }}>{processingVehicleId === vehicle.vehicleId ? "…" : "Return to queue"}</button>
                </div>
              ))}
            </section>
          </div>
        </div>
        </div>
      </div>

      {/* ── Modals ──────────────────────────────────────────────────────────── */}
      {modal && (
        <div className="booking-overlay" role="dialog" aria-modal="true">
          <button className="overlay-backdrop" onClick={() => setModal(null)} aria-label="Close" />
          <aside className="booking-panel" style={{ maxWidth:420 }}>
            <div className="panel-head" style={{ marginBottom:20 }}>
              <h2 style={{ margin:0,fontSize:18 }}>
                {modal.kind==="assign"  && "Assign vehicle"}
                {modal.kind==="addVehicle" && "Record agreed driver"}
                {modal.kind==="addTrip" && `Add departure — ${modal.travelDay}`}
                {modal.kind==="swap"    && "Swap vehicle"}
                {modal.kind==="delay"   && "Set delay"}
                {modal.kind==="cancel"  && "Cancel trip"}
                {modal.kind==="walkin"  && "Walk-in ticket"}
              </h2>
              <button className="close-button" onClick={() => setModal(null)} aria-label="Close">×</button>
            </div>

            {modal.kind === "addVehicle" && (
              <div className="form-fields">
                <p style={{ fontSize:12,color:"var(--muted-foreground)" }}>
                  Call the driver outside this app first. Add the vehicle only after the driver agrees to join this queue.
                </p>
                <label><span>Driver name</span><input required value={newDriverName} onChange={(event) => setNewDriverName(event.target.value)} /></label>
                <label><span>Driver phone</span><input required inputMode="tel" value={newDriverPhone} onChange={(event) => setNewDriverPhone(event.target.value)} /></label>
                {newDriverPhone.trim() ? (
                  <a className="checkin-button" href={`tel:${newDriverPhone.trim()}`}>
                    Call driver now
                  </a>
                ) : null}
                <label><span>Plate number</span><input value={newPlate} onChange={(event) => setNewPlate(event.target.value)} placeholder="AA-3-12345" /></label>
                <label>
                  <span>Vehicle type</span>
                  <select value={newType} onChange={(event) => setNewType(event.target.value as VehicleType)}>
                    <option value="BUS">Bus</option>
                    <option value="MINIBUS">Minibus</option>
                  </select>
                </label>
                <label><span>Seat capacity</span><input type="number" min={1} value={newCapacity} onChange={(event) => setNewCapacity(event.target.value)} /></label>
                <label><span>Mahberat</span><input value={newMahberat} onChange={(event) => setNewMahberat(event.target.value)} /></label>
                <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "nowrap" }}>
                  <input type="checkbox" checked={driverAgreed} onChange={(event) => setDriverAgreed(event.target.checked)} />
                  <span style={{ whiteSpace: "nowrap" }}>The driver agreed to join this terminal&apos;s queue.</span>
                </label>
                <button className="primary-button" onClick={handleAddVehicle} disabled={!driverAgreed || isProcessing}>{isProcessing ? "Adding…" : "Add agreed driver to queue"}</button>
              </div>
            )}

            {/* Assign */}
            {modal.kind === "assign" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              return (
                <div className="form-fields">
                  <div style={{ background:"var(--background)",borderRadius:8,padding:"10px 12px",marginBottom:8 }}>
                    <strong style={{ fontSize:13 }}>{route.name}</strong>
                    <span style={{ display:"block",color:"var(--muted-foreground)",fontSize:11,marginTop:3 }}>{t ? formatTime(t.launchHour,t.launchMinute) : "—"} {t?.periodLabel}</span>
                  </div>
                  <label>
                    <span>Vehicle from shared queue</span>
                    <select value={assignVehicleId} onChange={(e) => { setAssignVehicleId(e.target.value); const v=routeVehicles.find((x)=>x.vehicleId===e.target.value); setAssignFare(String(v?.type==="BUS"?route.defaultFareBus:route.defaultFareMinibus)); }} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 10px",width:"100%" }}>
                      <option value="">— choose vehicle —</option>
                      {queuedVehicles.map((v) => <option key={v.vehicleId} value={v.vehicleId}>#{v.queuePosition} · {v.plateNumber} ({v.type==="BUS"?"Bus":"Minibus"}, {v.seatCapacity} seats, {v.mahberat})</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Fare (ETB)</span>
                    <input type="number" value={assignFare} onChange={(e) => setAssignFare(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%" }} />
                  </label>
                  <button className="primary-button" style={{ marginTop:8 }} onClick={handleAssign} disabled={!assignVehicleId||!assignFare||isProcessing}>{isProcessing ? "Assigning…" : "Assign vehicle"}</button>
                </div>
              );
            })()}

            {/* Add trip */}
            {modal.kind === "addTrip" && (
              <div className="form-fields">
                <div style={{ background:"var(--secondary)",borderRadius:8,padding:"10px 12px",marginBottom:8,fontSize:12,color:"var(--primary)" }}>
                  New departure for {route.name} ({modal.travelDay}). Assign a vehicle after creating.
                </div>
                <label><span>Hour (0–23 EAT)</span><input type="number" min={0} max={23} value={newHour} onChange={(e) => setNewHour(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%",fontSize:20,fontWeight:700 }} /></label>
                <label><span>Minute (0–59)</span><input type="number" min={0} max={59} value={newMinute} onChange={(e) => setNewMinute(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%",fontSize:20,fontWeight:700 }} /></label>
                <div style={{ background:"var(--background)",borderRadius:8,padding:"8px 12px",fontSize:12,color:"var(--muted-foreground)" }}>
                  Preview: <strong>{formatTime(parseInt(newHour)||0,parseInt(newMinute)||0)}</strong> {periodFor(parseInt(newHour)||0)}
                </div>
                <button className="primary-button" style={{ marginTop:8 }} onClick={handleAddTrip} disabled={isProcessing}>{isProcessing ? "Adding…" : "Add departure slot"}</button>
              </div>
            )}

            {/* Swap */}
            {modal.kind === "swap" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              const curV = routeVehicles.find((x) => x.vehicleId === t?.vehicleId);
              const occupied = (t?.paidSeats??0) + (t?.lockedSeats??0);
              return (
                <div className="form-fields">
                  <div style={{ background:"var(--background)",borderRadius:8,padding:"10px 12px",marginBottom:8 }}>
                    <strong style={{ fontSize:13 }}>{route.destination} · {t ? formatTime(t.launchHour,t.launchMinute) : "—"}</strong>
                    <span style={{ display:"block",color:"var(--muted-foreground)",fontSize:11,marginTop:3 }}>Current: {curV?.plateNumber} · {occupied} paid/locked seats</span>
                  </div>
                  <label>
                    <span>Replacement vehicle</span>
                    <select value={swapVehicleId} onChange={(e) => setSwapVehicleId(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 10px",width:"100%" }}>
                      <option value="">— choose —</option>
                      {queuedVehicles.map((v) => <option key={v.vehicleId} value={v.vehicleId} disabled={v.seatCapacity<occupied}>#{v.queuePosition} · {v.plateNumber} ({v.seatCapacity} seats){v.seatCapacity<occupied?" ⚠ too small":""}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Reason</span>
                    <select value={swapReason} onChange={(e) => setSwapReason(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 10px",width:"100%" }}>
                      <option value="BREAKDOWN">Breakdown</option>
                      <option value="OPERATIONAL_SWAP">Operational swap</option>
                    </select>
                  </label>
                  <p style={{ fontSize:11,color:"var(--muted-foreground)" }}>Capacity guard: replacement must hold ≥ {occupied} seats.</p>
                  <button className="primary-button" onClick={handleSwap} disabled={!swapVehicleId||isProcessing}>{isProcessing ? "Swapping…" : "Validate & transfer"}</button>
                </div>
              );
            })()}

            {/* Delay */}
            {modal.kind === "delay" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              return (
                <div className="form-fields">
                  <div style={{ background:"var(--warning-soft)",borderRadius:8,padding:"10px 12px",marginBottom:8,fontSize:12,color:"var(--warning-ink)" }}>
                    <strong>{route.destination} · {t ? formatTime(t.launchHour,t.launchMinute) : "—"}</strong>
                    <span style={{ display:"block",marginTop:3 }}>SMS will be sent to all paid passengers.</span>
                  </div>
                  <label><span>Delay (minutes)</span><input type="number" min={1} value={delayMin} onChange={(e) => setDelayMin(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%",fontSize:20,fontWeight:700 }} /></label>
                  <button className="primary-button" onClick={handleDelay} disabled={isProcessing}>{isProcessing ? "Setting…" : "Set delay & notify"}</button>
                </div>
              );
            })()}

            {/* Cancel */}
            {modal.kind === "cancel" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              return (
                <div className="form-fields">
                  <div style={{ background:"var(--danger-soft)",borderRadius:8,padding:"10px 12px",marginBottom:8,color:"var(--danger-ink)",fontSize:12 }}>
                    <strong>⚠ This cancels the trip</strong>
                    <span style={{ display:"block",marginTop:3 }}>{route.destination} · {t ? formatTime(t.launchHour,t.launchMinute) : "—"} · {t?.paidSeats??0} paid passengers will be auto-refunded.</span>
                  </div>
                  <label><span>Mandatory reason</span><input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Vehicle breakdown" style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%" }} /></label>
                  <button className="primary-button" style={{ background:"var(--danger)" }} onClick={handleCancel} disabled={!cancelReason.trim()||isProcessing}>{isProcessing ? "Cancelling…" : "Confirm cancellation"}</button>
                </div>
              );
            })()}

            {/* Walk-in */}
            {modal.kind === "walkin" && (
              <div className="form-fields">
                <label>
                  <span>Select trip</span>
                  <select value={walkinTripId} onChange={(e) => setWalkinTripId(e.target.value)} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 10px",width:"100%" }}>
                    <option value="">— choose trip —</option>
                    {routeTrips.filter((t) => t.vehicleId && t.status!=="CANCELLED" && t.status!=="DEPARTED" && t.remainingSeats>0).map((t) => (
                      <option key={t.tripId} value={t.tripId}>{formatTime(t.launchHour,t.launchMinute)} {t.periodLabel} · {t.remainingSeats} seats · {t.fareEtb} ETB ({t.travelDay})</option>
                    ))}
                  </select>
                </label>
                <label><span>Passenger full name</span><input value={walkinName} onChange={(e) => setWalkinName(e.target.value)} placeholder="Full name" style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%" }} /></label>
                <label><span>Phone number</span><input value={walkinPhone} onChange={(e) => setWalkinPhone(e.target.value)} placeholder="+251 9…" inputMode="tel" style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%" }} /></label>
                <label><span>Number of tickets (max 4)</span><input type="number" min={1} max={4} value={walkinQty} onChange={(e) => setWalkinQty(Math.min(4,Math.max(1,parseInt(e.target.value,10)||1)))} style={{ height:44,border:"1px solid var(--border)",borderRadius:7,padding:"0 12px",width:"100%",fontWeight:700,fontSize:18 }} /></label>
                {walkinTripId && (
                  <div style={{ background:"var(--background)",borderRadius:8,padding:"10px 12px",fontSize:12 }}>
                    <strong>Payment: CASH</strong>
                    <span style={{ display:"block",color:"var(--muted-foreground)",marginTop:3 }}>Total: {(trips.find((t)=>t.tripId===walkinTripId)?.fareEtb??0)*walkinQty} ETB · Issued by {actorName}</span>
                  </div>
                )}
                <button className="primary-button" onClick={handleWalkin} disabled={!walkinTripId||!walkinName.trim()||!walkinPhone.trim()||isProcessing}>{isProcessing ? "Issuing…" : "Issue walk-in ticket"}</button>
              </div>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
